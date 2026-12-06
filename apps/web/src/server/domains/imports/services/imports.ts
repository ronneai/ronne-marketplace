import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseFrontmatter, scopeRefFrom } from "@ronneai/core";
import {
  filesUnder,
  givenDescription,
  listRepository,
  type ReadResult,
  type RepositoryFile,
  type RepositoryItem,
  readAgent,
  readCommand,
  readCursorAgent,
  readCursorCommand,
  readCursorRule,
  readMcpServer,
  readSkill,
  withDependencies,
  withDescription,
} from "@ronneai/core/read";
import { parseDocument } from "yaml";
import { newId } from "../../../db/ids";
import type { GitTarget } from "../../../git/git-http";
import { type GitRemote, GitRemoteError, type GitSnapshot } from "../../../git/git-remote";
import type { StorageAdapter } from "../../../storage/storage-adapter";
import { GitUrlRefusedError } from "../../git/exceptions/errors";
import {
  type GitDeps,
  type GitRepositoryView,
  gitRemoteFor,
} from "../../git/services/git-repositories";
import { can, canInSome, type Subject } from "../../identity/models/permissions";
import type { CurrentUser } from "../../identity/models/user";
import { mayImportInto } from "../../settings/models/import-policy";
import type { SettingsRepository } from "../../settings/repositories/settings-repository";
import { importPolicy } from "../../settings/services/imports";
import { DraftScopeNotFoundError } from "../../submissions/exceptions/errors";
import { noteApplies } from "../../submissions/repositories/submission-repository";
import {
  createDraftFromFiles,
  type DraftDeps,
  replaceDraftFromFiles,
  type UploadedDraft,
  type UploadFile,
} from "../../submissions/services/drafts";
import {
  ImportFetchFailedError,
  ImportHostNotListedError,
  ImportItemRefusedError,
  ImportNotAllowedError,
  ImportPathInvalidError,
  ImportPermissionRefusedError,
  ImportRateLimitedError,
  ImportRepositoryNotReadableError,
  ImportSourceChangedError,
  ImportsOffError,
  InvalidImportPermissionError,
} from "../exceptions/errors";
import {
  findLicence,
  type LicenceFile,
  type LicenceFinding,
  type LicenceVerdict,
  licenceVerdict,
  setAsideOf,
} from "../licences/find-licence";
import { cleanImportFolders } from "../models/import-folders";
import { type PermissionInput, parsePermission } from "../models/import-permission";
import {
  hostListed,
  hostOf,
  IMPORT_LIMITS,
  IMPORTS_FOLDER,
  importPath,
  isLfsPointer,
  parseImportSource,
} from "../models/import-source";
import type { ListedItem, ReadFor } from "../models/source-listing";

/**
 * Importing items from another marketplace's git repository (154). `previewImport` fetches the
 * source and lists what's there, each item with its licence and whether it can come in;
 * `importItems` fetches the same commit again and makes a draft of each item chosen, as the person,
 * with its files, its licence file, `license` and its provenance. Nothing from the repository runs:
 * the commit is read from git's objects, never written as files, and the git folder is deleted
 * after each run, whatever happens.
 */
export type ImportDeps = {
  settings: SettingsRepository;
  drafts: DraftDeps;
  git: GitDeps & { remote: (target: GitTarget) => GitRemote };
  /** The data directory: runs fetch under `<dataDir>/imports-tmp`. */
  dataDir: string;
  /** 20 imports per person an hour (154, as 037 limits uploads). */
  limiter: { consume: (userId: string) => Promise<{ allowed: boolean }> };
  /** Previews fetch too: 60 a person an hour, apart from the imports. */
  previewLimiter: { consume: (userId: string) => Promise<{ allowed: boolean }> };
  /** Where a permission note's proof is kept (154): the instance's storage. */
  storage?: StorageAdapter;
  /** One fetch's limits: 5,000 files and 50 MiB unless a test asks for less. */
  limits?: { maxFiles: number; maxBytes: number };
  now?: () => Date;
};

export type ImportActor = { user: CurrentUser | null; ip: string | null };

/** Where to read from: a URL or `owner/repo`, or one of root's `read` repositories (152). */
export type ImportSourceInput = {
  source?: string | null;
  repository?: string | null;
  /** A branch, a tag or a commit at a branch's tip; the default branch when none. */
  ref?: string | null;
  /** A folder inside the repository to read from; the whole repository when none. */
  path?: string | null;
};

export type ImportCandidate = {
  /** The item's key in this listing: its type, path and MCP server name. */
  key: string;
  type: RepositoryItem["type"];
  format: RepositoryItem["format"];
  /** Its path from the repository's root. */
  path: string;
  plugin: string | null;
  foundBy: string;
  /** The name the source gives it, as an item name. */
  name: string;
  /** The source gives it no description: the person writes one before importing it (053). */
  needsDescription: boolean;
  licence: LicenceVerdict;
};

export type ImportPreview = {
  /** The repository's URL as checked: never a token. */
  url: string;
  ref: string;
  commit: string;
  path: string;
  items: ImportCandidate[];
  /** What the reader didn't list, with the reason (hooks, programs, links, remote plugins…). */
  skipped: { path: string; reason: string }[];
  /** Files left out of the fetch: submodules and Git LFS pointers. */
  leftOut: { path: string; reason: "submodule" | "lfs" }[];
};

const now = (deps: ImportDeps) => (deps.now ?? (() => new Date()))();

const requireUser = (actor: ImportActor): CurrentUser => {
  if (!actor.user) throw new ImportNotAllowedError();
  return actor.user;
};

/**
 * Whoever may import somewhere, as `who` reads: the page and the preview check this much, and so
 * do import sources (201).
 */
export const mayImportSomewhere = (
  who: "creators" | "moderators" | "root",
  user: Subject,
): boolean =>
  user.role === "root" ||
  (who !== "root" &&
    canInSome(user, who === "moderators" ? "submissions.review" : "submissions.create"));

/** The git client for the source, and its URL, after root's host list (decision 5). */
const remoteFor = async (
  deps: ImportDeps,
  hosts: readonly string[],
  input: ImportSourceInput,
): Promise<{
  url: URL;
  remote: GitRemote;
  branch: string | null;
  repository: GitRepositoryView | null;
}> => {
  if (input.repository) {
    const { repository, remote } = await gitRemoteFor(deps.git, input.repository);
    if (repository.use === "push") throw new ImportRepositoryNotReadableError();
    const url = new URL(repository.url);
    if (!hostListed(hosts, url)) throw new ImportHostNotListedError(hostOf(url));
    // Root's repository reads its own branch unless a ref is asked for.
    return { url, remote, branch: repository.branch, repository };
  }
  const parsed = parseImportSource(input.source ?? "", {
    httpHosts: deps.git.httpHosts ?? new Set<string>(),
  });
  if (!parsed.ok)
    throw new GitUrlRefusedError(parsed.problem === "empty" ? "not a url" : parsed.problem);
  if (!hostListed(hosts, parsed.url)) throw new ImportHostNotListedError(hostOf(parsed.url));
  return {
    url: parsed.url,
    remote: deps.git.remote({ url: parsed.url, addresses: null, credential: null }),
    branch: null,
    repository: null,
  };
};

/** The commit's files, fetched into a folder of their own that is deleted whatever happens. */
const fetchSnapshot = async (
  deps: ImportDeps,
  remote: GitRemote,
  ref: string | null,
): Promise<GitSnapshot> => {
  const root = join(deps.dataDir, IMPORTS_FOLDER);
  await mkdir(root, { recursive: true, mode: 0o700 });
  // What a crash left in any runtime, an hour on: the start script cleans too, where there is one.
  await cleanImportFolders(deps.dataDir, now(deps).getTime());
  const gitdir = await mkdtemp(join(root, "run-"));
  try {
    return await remote.snapshot(gitdir, ref, deps.limits ?? IMPORT_LIMITS);
  } catch (error) {
    if (error instanceof GitRemoteError) throw new ImportFetchFailedError(error.problem);
    throw error;
  } finally {
    await rm(gitdir, { recursive: true, force: true });
  }
};

type Listed = {
  /** Root's repository read (152), as it was when the read began; null for a URL. */
  repository: GitRepositoryView | null;
  url: string;
  ref: string;
  commit: string;
  path: string;
  files: RepositoryFile[];
  rootFiles: LicenceFile[];
  items: ImportCandidate[];
  byKey: Map<string, RepositoryItem>;
  /** Each item's licence files, kept with the draft whatever the verdict (a permission note's too). */
  licenceFiles: Map<string, readonly LicenceFile[]>;
  /** Each item's licence as its files say it, before root's list judges it (201 keeps this). */
  findings: Map<string, LicenceFinding>;
  /** Each item's fingerprint: the sha256 of its own files (201). */
  fingerprints: Map<string, string>;
  skipped: ImportPreview["skipped"];
  leftOut: ImportPreview["leftOut"];
};

const decoder = new TextDecoder();
const text = (bytes: Uint8Array) => decoder.decode(bytes);
const keyOf = (item: RepositoryItem) =>
  `${item.type}:${item.path}${item.key ? `#${item.key}` : ""}`;
const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** An item name from the source's: lower case, `-` for anything else, as export makes them (038). */
const itemNameFrom = (value: string): string =>
  value
    .toLowerCase()
    .split("")
    .map((c) => ((c >= "a" && c <= "z") || (c >= "0" && c <= "9") ? c : "-"))
    .join("")
    .split("-")
    .filter((part) => part !== "")
    .join("-")
    .slice(0, 64);

/** The `license:` an item's own entry file states, if any. */
const statementOf = (entry: Uint8Array | undefined): string | null => {
  if (!entry) return null;
  const value = parseFrontmatter(text(entry)).data?.license;
  return typeof value === "string" ? value : null;
};

/** A JSON value with its keys sorted, so the same server reads the same however it was written. */
const canonical = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(canonical).join(",")}]`
    : value !== null && typeof value === "object"
      ? `{${Object.keys(value)
          .sort()
          .map(
            (key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
          )
          .join(",")}}`
      : JSON.stringify(value ?? null);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * An MCP server's entry, found where the reader found it (`packages/core/src/read/repository.ts`):
 * `mcpServers` when it's an object, else `servers`; or, in a plugin manifest, one of the objects of
 * an `mcpServers` list. Null when it isn't there.
 */
const mcpEntryOf = (config: unknown, key: string): unknown => {
  if (!isPlainObject(config)) return null;
  const map = isPlainObject(config.mcpServers)
    ? config.mcpServers
    : isPlainObject(config.servers)
      ? config.servers
      : undefined;
  if (map && Object.hasOwn(map, key)) return map[key];
  for (const value of [config.mcpServers].flat())
    if (isPlainObject(value) && Object.hasOwn(value, key)) return value[key];
  return null;
};

/**
 * An item's fingerprint (201): the sha256 of its own files, each with its path from the item's
 * folder, length and bytes, in path order; an MCP server's is its entry in the config, keys sorted.
 * The same item's files give the same fingerprint whatever else moved in the repository, so
 * *Update available* means this item changed.
 */
const fingerprintOf = (files: readonly RepositoryFile[], item: RepositoryItem): string => {
  const hash = createHash("sha256");
  if (item.type === "mcp-server") {
    const file = files.find((f) => f.path === item.path && !f.link);
    let entry: unknown = null;
    try {
      entry = mcpEntryOf(file ? JSON.parse(text(file.bytes)) : null, item.key ?? "");
    } catch {
      entry = null;
    }
    hash.update(`mcp\0${canonical(entry)}`);
    return hash.digest("hex");
  }
  const own =
    item.type === "skill"
      ? filesUnder(files, item.path)
      : files
          .filter((f) => f.path === item.path && !f.link)
          .map((f) => ({ path: baseName(f.path), bytes: f.bytes }));
  for (const file of [...own].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    hash.update(`${file.path}\0${file.bytes.byteLength}\0`);
    hash.update(file.bytes);
  }
  return hash.digest("hex");
};

/** What a listing of the source holds, with each item's licence as root's list reads it. */
const listSource = async (
  deps: ImportDeps,
  input: ImportSourceInput,
  licences: readonly string[],
  hosts: readonly string[],
): Promise<Listed> => {
  const path = importPath(input.path);
  if (path === null) throw new ImportPathInvalidError();
  const { url, remote, branch, repository } = await remoteFor(deps, hosts, input);
  const snapshot = await fetchSnapshot(deps, remote, input.ref?.trim() || branch);
  const prefix = path === "" ? "" : `${path}/`;
  const leftOut: ImportPreview["leftOut"] = [];
  const files: RepositoryFile[] = [];
  const rootFiles: LicenceFile[] = [];
  for (const entry of snapshot.entries) {
    if (entry.kind === "submodule") {
      leftOut.push({ path: entry.path, reason: "submodule" });
      continue;
    }
    if (entry.kind === "file" && isLfsPointer(entry.bytes)) {
      leftOut.push({ path: entry.path, reason: "lfs" });
      continue;
    }
    if (entry.kind === "file" && !entry.path.includes("/"))
      rootFiles.push({ path: entry.path, text: text(entry.bytes) });
    if (!entry.path.startsWith(prefix)) continue;
    const relative = entry.path.slice(prefix.length);
    if (entry.kind === "file") files.push({ path: relative, bytes: entry.bytes });
    else if (entry.kind === "link")
      files.push({ path: relative, bytes: new Uint8Array(), link: true });
  }
  const listing = listRepository(files);
  const byPath = new Map(files.map((file) => [file.path, file]));
  const items: ImportCandidate[] = [];
  const byKey = new Map<string, RepositoryItem>();
  const licenceFiles = new Map<string, readonly LicenceFile[]>();
  const findings = new Map<string, LicenceFinding>();
  const fingerprints = new Map<string, string>();
  for (const item of listing.items) {
    const folder = item.type === "skill" ? item.path : parentOf(item.path);
    const entryPath =
      item.type === "skill" ? (folder === "" ? "SKILL.md" : `${folder}/SKILL.md`) : item.path;
    const itemFiles: LicenceFile[] = files
      .filter((file) => !file.link && parentOf(file.path) === folder)
      .map((file) => ({ path: baseName(file.path), text: text(file.bytes) }));
    const finding = findLicence({
      statement: item.type === "mcp-server" ? null : statementOf(byPath.get(entryPath)?.bytes),
      itemFiles,
      repositoryFiles: rootFiles,
    });
    const key = keyOf(item);
    byKey.set(key, item);
    licenceFiles.set(key, finding.files);
    findings.set(key, finding);
    fingerprints.set(key, fingerprintOf(files, item));
    const source =
      item.key ?? (item.type === "skill" ? baseName(item.path) : baseName(item.path).split(".")[0]);
    items.push({
      key,
      type: item.type,
      format: item.format,
      path: prefix + item.path,
      plugin: item.plugin ?? null,
      foundBy: item.foundBy,
      name: itemNameFrom(source || baseName(url.pathname).replace(/\.git$/, "")),
      needsDescription: (() => {
        try {
          return readItem({ files }, item, "@scope/item").descriptionSource === "none";
        } catch {
          return false;
        }
      })(),
      licence: licenceVerdict(finding, licences),
    });
  }
  return {
    repository,
    url: url.href,
    ref: snapshot.ref,
    commit: snapshot.commit,
    path,
    files,
    rootFiles,
    items,
    byKey,
    licenceFiles,
    findings,
    fingerprints,
    skipped: listing.skipped.map((entry) => ({ path: entry.path, reason: entry.reason })),
    leftOut,
  };
};

/**
 * A `read` repository's items as an import source keeps them (201): the whole repository at its
 * own branch, through the same reader, host list and limits as a preview, each item with its
 * licence as its files say it and its fingerprint. `readFor` is the repository as the read found it
 * when it began, so a listing is kept only while it still is. The caller checks who may read and
 * counts the look.
 */
export const readSourceItems = async (
  deps: ImportDeps,
  repositoryId: string,
  policy: { licences: readonly string[]; hosts: readonly string[] },
): Promise<{ readFor: ReadFor; commit: string; items: ListedItem[] }> => {
  const listed = await listSource(
    deps,
    { repository: repositoryId },
    policy.licences,
    policy.hosts,
  );
  const repository = listed.repository;
  if (!repository) throw new Error("A source is one of root's repositories");
  const items = await Promise.all(
    listed.items.map(async (candidate): Promise<ListedItem> => {
      const finding = listed.findings.get(candidate.key);
      const kept = finding?.files[0];
      return {
        key: candidate.key,
        type: candidate.type,
        format: candidate.format,
        path: candidate.path,
        plugin: candidate.plugin,
        foundBy: candidate.foundBy,
        name: candidate.name,
        needsDescription: candidate.needsDescription,
        fingerprint: listed.fingerprints.get(candidate.key) ?? "",
        licence: {
          from: finding?.from ?? null,
          expression: finding?.expression ?? null,
          unknown: finding?.unknown ?? [],
          sha256: kept ? await sha256(kept.text) : null,
          setAside: setAsideOf(finding?.files ?? []),
        },
      };
    }),
  );
  return {
    readFor: { url: repository.url, hostKind: repository.hostKind, branch: repository.branch },
    commit: listed.commit,
    items,
  };
};

/** What the source holds and what of it can come in (154): the import page's second step. */
export const previewImport = async (
  deps: ImportDeps,
  actor: ImportActor,
  input: ImportSourceInput,
): Promise<ImportPreview> => {
  const user = requireUser(actor);
  const policy = await importPolicy(deps.settings);
  if (!policy.enabled) throw new ImportsOffError();
  if (!mayImportSomewhere(policy.who, user)) throw new ImportNotAllowedError();
  if (!(await deps.previewLimiter.consume(user.id)).allowed)
    throw new ImportRateLimitedError("previews");
  const listed = await listSource(deps, input, policy.licences, policy.hosts);
  return {
    url: listed.url,
    ref: listed.ref,
    commit: listed.commit,
    path: listed.path,
    items: listed.items,
    skipped: listed.skipped,
    leftOut: listed.leftOut,
  };
};

export type ImportItemsInput = ImportSourceInput & {
  /** The commit the preview read: the import refuses if the source moved since. */
  commit: string;
  /** Where the drafts go: `scope` or `workspace/scope`. */
  scope: string;
  items: readonly {
    key: string;
    name: string;
    description?: string | null;
    /** Root's note, for an item without a licence on the list (decision 3). */
    permission?: PermissionInput | null;
  }[];
};

export type ImportedItem = { key: string; draft: UploadedDraft; updated: boolean };

/** The item read by its format's reader, as `@scope/name`. */
const readItem = (
  listed: Pick<Listed, "files">,
  item: RepositoryItem,
  itemName: string,
): ReadResult => {
  const file = listed.files.find((f) => f.path === item.path && !f.link);
  const packageFile = file ? { path: baseName(file.path), bytes: file.bytes } : null;
  const options = { itemName };
  if (item.type === "skill") return readSkill(filesUnder(listed.files, item.path), options);
  if (item.type === "mcp-server") {
    const key = item.key ?? "";
    return readMcpServer(key, mcpEntryOf(file ? JSON.parse(text(file.bytes)) : null, key), options);
  }
  if (!packageFile) throw new Error("no file");
  if (item.type === "agent")
    return item.format === "cursor"
      ? readCursorAgent(packageFile, options)
      : readAgent(packageFile, options);
  if (item.type === "command")
    return item.format === "cursor"
      ? readCursorCommand(packageFile, options)
      : readCommand(packageFile, options);
  return readCursorRule(packageFile, options);
};

const isUtf8 = (bytes: Uint8Array): boolean => {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
};

/** A draft's files from what the reader read, with the licence files and `license` set. */
const draftFiles = (
  read: {
    files: readonly { path: string; bytes: Uint8Array; executable?: boolean }[];
    manifestText: string;
  },
  license: string,
  licenceFiles: readonly LicenceFile[],
): UploadFile[] => {
  const doc = parseDocument(read.manifestText);
  doc.set("license", license);
  const manifest = doc.toString({ lineWidth: 0 });
  const files: UploadFile[] = read.files
    .filter((file) => file.path !== "ronne.yaml")
    .map((file) =>
      isUtf8(file.bytes)
        ? {
            path: file.path,
            encoding: "utf8" as const,
            content: text(file.bytes),
            executable: file.executable ?? false,
          }
        : {
            path: file.path,
            encoding: "base64" as const,
            content: Buffer.from(file.bytes).toString("base64"),
            executable: file.executable ?? false,
          },
    );
  // The licence travels with every version (154): its file next to the item's own, once.
  for (const licence of licenceFiles)
    if (!files.some((file) => file.path === baseName(licence.path)))
      files.push({ path: baseName(licence.path), encoding: "utf8", content: licence.text });
  files.push({ path: "ronne.yaml", encoding: "utf8", content: manifest });
  return files;
};

const sha256 = async (value: string): Promise<string> =>
  createHash("sha256").update(value, "utf8").digest("hex");

/**
 * Makes a draft of each item chosen (154), as the person, in the scope they may import into: the
 * same commit the preview read, each item's licence on root's list (permission notes are task 6's),
 * the source's description unless the person gave one, `license` set and the licence file kept,
 * the provenance recorded with the draft, and `item.imported` audited. A draft of the same item
 * from the same source, still editable, is updated instead (051). 20 imports a person an hour.
 */
export const importItems = async (
  deps: ImportDeps,
  actor: ImportActor,
  input: ImportItemsInput,
): Promise<ImportedItem[]> => {
  const user = requireUser(actor);
  const policy = await importPolicy(deps.settings);
  if (!policy.enabled) throw new ImportsOffError();
  const ref = scopeRefFrom(input.scope.trim());
  const scope = ref ? await deps.drafts.repo.findScope(ref) : null;
  if (!scope) throw new DraftScopeNotFoundError(input.scope.trim().replace(/^@/, ""));
  if (!mayImportInto(policy, user, scope.workspace.id)) throw new ImportNotAllowedError();
  if (!(await deps.limiter.consume(user.id)).allowed) throw new ImportRateLimitedError();
  // The ref the person looked at, fetched again: a branch that moved, or a tag moved by hand, is
  // refused rather than imported unseen.
  const listed = await listSource(deps, input, policy.licences, policy.hosts);
  if (listed.commit !== input.commit) throw new ImportSourceChangedError();

  const chosen = input.items.map((choice) => {
    const candidate = listed.items.find((item) => item.key === choice.key);
    const item = listed.byKey.get(choice.key);
    if (!candidate || !item) throw new ImportItemRefusedError(choice.key, "missing");
    const files = listed.licenceFiles.get(choice.key) ?? [];
    const verdict = candidate.licence;
    if (verdict.importable)
      return {
        choice,
        candidate,
        item,
        licence: { license: verdict.license, files: verdict.files, setAside: verdict.setAside },
        permission: null,
      };
    // No licence on the list: only root, with a permission note, while notes are on (decision 3).
    if (!choice.permission) throw new ImportItemRefusedError(candidate.path, "licence");
    if (user.role !== "root") throw new ImportPermissionRefusedError("notRoot");
    if (!policy.permissionNotes) throw new ImportPermissionRefusedError("notesOff");
    const parsed = parsePermission(choice.permission);
    if (!parsed.ok) throw new InvalidImportPermissionError(parsed.field);
    return {
      choice,
      candidate,
      item,
      // The licence the files say, when there's one (off the list); else SPDX's "no assertion".
      licence: {
        license: verdict.reason === "not-listed" ? verdict.license : "NOASSERTION",
        files,
        setAside: verdict.reason === "not-listed" ? verdict.setAside : [],
      },
      permission: parsed.note,
    };
  });
  const scopeName = `${scope.workspace.name}/${scope.name}`;
  // The items imported together name each other as dependencies (041's rule): a skill an agent loads.
  const names = new Map(
    chosen.map(({ choice, item }) => [item.key ?? baseName(item.path), choice.name]),
  );

  // An item the source doesn't describe comes in only with the description the person wrote (053):
  // checked for all before any draft is made, so a refusal leaves nothing half done.
  for (const { choice, candidate } of chosen)
    if (candidate.needsDescription && !choice.description?.trim())
      throw new ImportItemRefusedError(candidate.path, "description");
  const imported: ImportedItem[] = [];
  for (const { choice, candidate, item, licence, permission } of chosen) {
    let read: ReadResult;
    try {
      read = readItem(listed, item, `@${scopeName}/${choice.name}`);
    } catch {
      throw new ImportItemRefusedError(candidate.path, "unreadable");
    }
    const given = choice.description?.trim() ? givenDescription(choice.description).text : null;
    const described = given ? { ...read, ...withDescription(read, given) } : read;
    const dependencies: Record<string, string> = {};
    for (const reference of read.references) {
      const other = names.get(reference.name);
      if (other && other !== choice.name) dependencies[`@${scopeName}/${other}`] = "*";
    }
    const manifestText = withDependencies(described.manifestText, dependencies);
    const files = draftFiles(
      { files: described.files, manifestText },
      licence.license,
      licence.files,
    );
    const at = now(deps);
    const licenceFile = licence.files[0];
    const provenance = {
      sourceUrl: listed.url,
      sourcePath: candidate.path + (item.key ? `#${item.key}` : ""),
      // From root's repository, its own branch unless a ref was asked for (201 tells two
      // registrations of one URL apart by it).
      ref: input.ref?.trim() || listed.repository?.branch || null,
      commit: listed.commit,
      fingerprint: listed.fingerprints.get(choice.key) ?? null,
      license: licence.license,
      licenseSha256: licenceFile ? await sha256(licenceFile.text) : null,
      licenseSetAside: licence.setAside.flatMap((file) => file.lines),
      importedBy: user.id,
      importedAt: at,
    };
    // The same item from the same source into the same scope and name: that draft is updated.
    const existing = await deps.drafts.repo.importedSubmission(
      user.id,
      provenance.sourceUrl,
      provenance.sourcePath,
      { scopeId: scope.id, name: choice.name },
    );
    const uploadActor = { user, ip: actor.ip, token: null };
    const upload = { scope: scopeName, name: choice.name, type: item.type, files };
    const within = async (repo: typeof deps.drafts.repo, draft: { id: string }) => {
      let fileKey: string | null = null;
      if (permission?.proof) {
        if (!deps.storage) throw new Error("A permission's proof needs storage");
        // Beside the draft; a key of its own each time, as storage never overwrites (037).
        fileKey = `imports/${draft.id}/proof-${at.getTime()}.${permission.proof.extension}`;
        await deps.storage.put(fileKey, permission.proof.bytes);
      }
      await repo.saveImport({
        id: newId(),
        submissionId: draft.id,
        ...provenance,
        permission: permission
          ? {
              from: permission.from,
              how: permission.how,
              text: permission.text,
              url: permission.url,
              fileKey,
              by: user.id,
              at,
            }
          : null,
      });
      if (permission)
        await repo.recordAudit(
          {
            actorId: user.id,
            action: "item.import_permission",
            target: { type: "submission", id: draft.id },
            metadata: {
              name: `@${scopeName}/${choice.name}`,
              from: permission.from,
              how: permission.how,
              link: permission.url ?? "",
              proof: fileKey !== null,
              commit: listed.commit,
            },
            ipAddress: actor.ip,
            workspaceId: scope.workspace.id,
          },
          at,
        );
      await repo.recordAudit(
        {
          actorId: user.id,
          action: "item.imported",
          target: { type: "submission", id: draft.id },
          metadata: {
            name: `@${scopeName}/${choice.name}`,
            type: item.type,
            host: new URL(listed.url).host,
            path: provenance.sourcePath,
            commit: listed.commit,
            license: licence.license,
            updated: existing !== null,
          },
          ipAddress: actor.ip,
          workspaceId: scope.workspace.id,
        },
        at,
      );
    };
    const draft = existing
      ? await replaceDraftFromFiles(deps.drafts, uploadActor, existing, upload, within)
      : await createDraftFromFiles(deps.drafts, uploadActor, upload, within);
    imported.push({ key: choice.key, draft, updated: existing !== null });
  }
  return imported;
};

/** Root's alone: withdrawing a permission and allowing a push (154). */
const requireRoot = (actor: ImportActor): CurrentUser => {
  const user = requireUser(actor);
  if (user.role !== "root") throw new ImportPermissionRefusedError("notRoot");
  return user;
};

/** The submission's import with a permission note, as the viewer may see it. */
const permissionImport = async (deps: ImportDeps, submissionId: string) => {
  const record = await deps.drafts.repo.importOf(submissionId);
  if (!record?.permission) throw new ImportPermissionRefusedError("notImported");
  return record;
};

/** The note that applies to the import as it stands, for withdrawing it or allowing a push. */
const currentNote = async (deps: ImportDeps, submissionId: string) => {
  const record = await permissionImport(deps, submissionId);
  if (!noteApplies(record)) throw new ImportPermissionRefusedError("notImported");
  return record;
};

/**
 * The proof of a permission note (154): root's and the item's moderators' to read, nobody else's,
 * whoever else can see the draft. Null when the note has no file.
 */
export const importPermissionProof = async (
  deps: ImportDeps,
  actor: ImportActor,
  submissionId: string,
): Promise<{ bytes: Uint8Array; extension: string } | null> => {
  const user = requireUser(actor);
  const record = await permissionImport(deps, submissionId);
  if (user.role !== "root" && !can(user, "submissions.review", record.workspaceId))
    throw new ImportNotAllowedError();
  const key = record.permission?.fileKey;
  if (!key || !deps.storage) return null;
  const bytes = await deps.storage.get(key);
  return bytes ? { bytes, extension: key.slice(key.lastIndexOf(".") + 1) } : null;
};

/**
 * Root withdraws a permission note (154: the author asked): the item's flag says so, and 153 no
 * longer pushes it. Deprecating or yanking its versions is root's next step (016). Audited.
 */
export const withdrawImportPermission = async (
  deps: ImportDeps,
  actor: ImportActor,
  submissionId: string,
): Promise<void> => {
  const user = requireRoot(actor);
  const record = await currentNote(deps, submissionId);
  if (record.withdrawnAt) return;
  const at = now(deps);
  await deps.drafts.repo.transaction(async (repo) => {
    await repo.withdrawImportPermission(submissionId, at);
    await repo.recordAudit(
      {
        actorId: user.id,
        action: "item.import_permission_withdrawn",
        target: { type: "submission", id: submissionId },
        metadata: { from: record.permission?.from ?? "", path: record.sourcePath },
        ipAddress: actor.ip,
        workspaceId: record.workspaceId,
      },
      at,
    );
  });
};

/**
 * Root allows an item imported with a permission note to be pushed to git repositories (153), a
 * choice apart from the import (decision 3: a permission to use isn't always one to publish).
 * Audited; never after the permission is withdrawn.
 */
export const allowImportPush = async (
  deps: ImportDeps,
  actor: ImportActor,
  submissionId: string,
): Promise<void> => {
  const user = requireRoot(actor);
  const record = await currentNote(deps, submissionId);
  if (record.withdrawnAt) throw new ImportPermissionRefusedError("notImported");
  if (record.pushAllowedAt) return;
  const at = now(deps);
  await deps.drafts.repo.transaction(async (repo) => {
    await repo.allowImportPush(submissionId, at);
    await repo.recordAudit(
      {
        actorId: user.id,
        action: "item.import_push_allowed",
        target: { type: "submission", id: submissionId },
        metadata: { from: record.permission?.from ?? "", path: record.sourcePath },
        ipAddress: actor.ip,
        workspaceId: record.workspaceId,
      },
      at,
    );
  });
};

export type ImportPageView = {
  enabled: boolean;
  mayImport: boolean;
  root: boolean;
  permissionNotes: boolean;
  repositories: { id: string; name: string }[];
};

/** The import page's start (154): the policy as it concerns this person, and root's read repositories. */
export const importPage = async (deps: ImportDeps, actor: ImportActor): Promise<ImportPageView> => {
  const user = requireUser(actor);
  const policy = await importPolicy(deps.settings);
  const mayImport = policy.enabled && mayImportSomewhere(policy.who, user);
  const repositories = mayImport
    ? (await deps.git.repo.list())
        .filter((row) => row.use !== "push")
        .map((row) => ({ id: row.id, name: row.name }))
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  return {
    enabled: policy.enabled,
    mayImport,
    root: user.role === "root",
    permissionNotes: policy.permissionNotes,
    repositories,
  };
};
