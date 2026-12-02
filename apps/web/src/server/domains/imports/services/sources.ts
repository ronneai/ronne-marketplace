import { isId } from "../../../db/ids";
import {
  GitConnectionFailedError,
  GitRepositoryNotFoundError,
  GitTokenUnreadableError,
  GitUrlRefusedError,
} from "../../git/exceptions/errors";
import type { GitRepositoryRow } from "../../git/repositories/git-repository-repository";
import { can } from "../../identity/models/permissions";
import type { CurrentUser } from "../../identity/models/user";
import type { ImportPolicy } from "../../settings/models/import-policy";
import { importPolicy } from "../../settings/services/imports";
import {
  ImportFetchFailedError,
  ImportHostNotListedError,
  ImportNotAllowedError,
  ImportRateLimitedError,
  ImportRepositoryNotReadableError,
  ImportSourceNotFoundError,
  ImportsOffError,
} from "../exceptions/errors";
import { type LicenceVerdict, licenceVerdict, type SetAside } from "../licences/find-licence";
import type { ListedItem, ReadFor, SourceListing, SourceReadError } from "../models/source-listing";
import { itemWebUrl, repositoryWebUrl } from "../models/web-links";
import type {
  SourceImport,
  SourceListingRepository,
} from "../repositories/source-listing-repository";
import {
  type ImportActor,
  type ImportCandidate,
  type ImportDeps,
  type ImportPreview,
  mayImportSomewhere,
  readSourceItems,
} from "./imports";

/**
 * Import sources (201): root's git repositories with the Read use (152), what each holds as its
 * last read found it, and reading one again. Every call checks what `/import` checks (imports on,
 * the person allowed by *Who may import*); a repository that isn't a source answers "Not a source"
 * whether it never existed, was deleted or is for pushing only. Reading goes through 154's reader,
 * host list and limits, and counts as one of the person's 60 looks an hour. Whether an item can be
 * imported, and what became of it here, are worked out each time from root's licence list and
 * `item_imports`, never stored.
 */
export type SourceDeps = ImportDeps & { listings: SourceListingRepository };

/** 50 items a page (201). */
export const SOURCE_PAGE_SIZE = 50;

/**
 * Each item's state on a source's page. `changed` (*Update available*) is an imported item whose
 * files at the source differ from those imported: importing it again updates its draft.
 */
export const SOURCE_STATES = ["can", "cant", "imported", "changed"] as const;
export type SourceState = (typeof SOURCE_STATES)[number];

/** 154's verdict without the licence files themselves, which a listing doesn't keep. */
export type SourceVerdict =
  | { importable: true; license: string; setAside: SetAside }
  | Exclude<LicenceVerdict, { importable: true }>;

/** An import of the item, as far as this person may see it. */
export type ShownImport = {
  submissionId: string;
  status: string;
  workspace: string;
  scope: string;
  name: string;
  item: SourceImport["item"];
  /** The item's own files at the source differ from those imported. */
  changed: boolean;
};

export type SourceRow = {
  key: string;
  type: ListedItem["type"];
  format: ListedItem["format"];
  path: string;
  plugin: string | null;
  name: string;
  needsDescription: boolean;
  verdict: SourceVerdict;
  state: "can" | "cant" | "imported";
  changed: boolean;
  /** Root, with permission notes on, can bring in an item off the list with a note (154). */
  noteWouldAdmit: boolean;
  /** Whether this person can tick it for Import…. */
  selectable: boolean;
  imports: ShownImport[];
  /** Where a browser opens it on its host, at the source's branch; null on an unknown host. */
  webUrl: string | null;
};

export type SourceCounts = {
  total: number;
  byType: Record<string, number>;
  importable: number;
  imported: number;
};

export type SourceSummary = {
  id: string;
  name: string;
  host: string;
  /** The repository's path on its host, such as `/acme/skills.git`. */
  path: string;
  /**
   * Where a browser opens the repository on its host: its address without `.git`, a closing `/`,
   * a user name or token, a query or a fragment, such as `https://github.com/acme/skills`.
   */
  webUrl: string;
  branch: string;
  readAt: Date | null;
  commit: string | null;
  lastError: SourceReadError | null;
  lastErrorAt: Date | null;
  /** Null until a read has worked. */
  counts: SourceCounts | null;
};

export type SourcesView = { root: boolean; sources: SourceSummary[] };

export type SourceQuery = {
  type?: string | null;
  state?: string | null;
  q?: string | null;
  page?: number | null;
};

export type SourceView = {
  root: boolean;
  source: SourceSummary;
  /** The page asked for, after the filters. */
  rows: SourceRow[];
  page: number;
  pages: number;
  /** Items after the filters. */
  matching: number;
  filters: { type: string | null; state: SourceState | null; q: string };
  /** How many items of each type and in each state, before the filters. */
  facets: { types: Record<string, number>; states: Record<SourceState, number> };
  /** Imports of paths the listing no longer has: *No longer in the repository*, at the end. */
  gone: (ShownImport & { sourcePath: string })[];
};

export type RefreshOutcome = { kept: boolean; error: SourceReadError | null };

type Allowed = { user: CurrentUser; policy: ImportPolicy };

/** Imports on and the person allowed, as `/import` checks: else no repository is named. */
const allowed = async (deps: SourceDeps, actor: ImportActor): Promise<Allowed> => {
  if (!actor.user) throw new ImportNotAllowedError();
  const policy = await importPolicy(deps.settings);
  if (!policy.enabled) throw new ImportsOffError();
  if (!mayImportSomewhere(policy.who, actor.user)) throw new ImportNotAllowedError();
  return { user: actor.user, policy };
};

const isSource = (row: GitRepositoryRow | null): row is GitRepositoryRow =>
  row !== null && (row.use === "read" || row.use === "both");

/** The repository if it's a source, else "Not a source", the same for every reason. */
const sourceRow = async (deps: SourceDeps, id: string): Promise<GitRepositoryRow> => {
  const row = isId(id) ? await deps.git.repo.byId(id) : null;
  if (!isSource(row)) throw new ImportSourceNotFoundError();
  return row;
};

/** A URL as imports record it, and its spellings with and without `.git` and a closing `/`. */
const urlSpellings = (url: string): string[] => {
  let href: string;
  try {
    href = new URL(url).href;
  } catch {
    return [url];
  }
  const base = href.replace(/\/+$/, "").replace(/\.git$/, "");
  return [...new Set([href, base, `${base}.git`, `${base}/`, `${base}.git/`])];
};

/** The path 154 records for an item: its path, and `#name` for an MCP server. */
const sourcePathOf = (item: ListedItem): string =>
  item.path + item.key.slice(`${item.type}:${item.path}`.length);

/** A ref as typed on `/import`, as the branch it names: `refs/heads/main` and `main` alike. */
const branchOf = (ref: string): string => ref.replace(/^refs\/heads\//, "");

/** Whether this person may see the import's draft: as the review page decides (014). */
const maySee = (user: CurrentUser, record: SourceImport): boolean =>
  record.authorId === user.id ||
  (record.status !== "draft" && can(user, "submissions.view_submitted", record.workspaceId));

/** The imports from this repository the person may see, by the path they were read from. */
const importsByPath = (
  user: CurrentUser,
  row: GitRepositoryRow,
  imports: readonly SourceImport[],
): Map<string, SourceImport[]> => {
  const spellings = new Set(urlSpellings(row.url));
  const byPath = new Map<string, SourceImport[]>();
  for (const record of imports) {
    if (!spellings.has(record.sourceUrl) || !maySee(user, record)) continue;
    // Read at another branch, by name: another source's (the same repository registered twice).
    if (record.ref !== null && branchOf(record.ref) !== row.branch) continue;
    const list = byPath.get(record.sourcePath) ?? [];
    list.push(record);
    byPath.set(record.sourcePath, list);
  }
  return byPath;
};

/** 154's verdict from the licence as kept, against root's list as it is now. */
const verdictOf = (item: ListedItem, licences: readonly string[]): SourceVerdict => {
  const verdict = licenceVerdict(
    {
      from: item.licence.from,
      expression: item.licence.expression,
      unknown: item.licence.unknown,
      files: [],
    },
    licences,
  );
  if (verdict.importable)
    return { importable: true, license: verdict.license, setAside: item.licence.setAside };
  if (verdict.reason === "not-listed") return { ...verdict, setAside: item.licence.setAside };
  return verdict;
};

const shown = (record: SourceImport, item: ListedItem | null): ShownImport => ({
  submissionId: record.submissionId,
  status: record.status,
  workspace: record.workspace,
  scope: record.scope,
  name: record.name,
  item: record.item,
  changed: item !== null && record.fingerprint !== null && record.fingerprint !== item.fingerprint,
});

const rowsOf = (
  user: CurrentUser,
  policy: ImportPolicy,
  listing: SourceListing,
  byPath: Map<string, SourceImport[]>,
  repository: GitRepositoryRow | null = null,
): SourceRow[] => {
  const noteWouldAdmit = user.role === "root" && policy.permissionNotes;
  return (listing.items ?? []).map((item) => {
    const verdict = verdictOf(item, policy.licences);
    const imports = (byPath.get(sourcePathOf(item)) ?? []).map((record) => shown(record, item));
    const state = imports.length > 0 ? "imported" : verdict.importable ? "can" : "cant";
    return {
      key: item.key,
      type: item.type,
      format: item.format,
      path: item.path,
      plugin: item.plugin,
      name: item.name,
      needsDescription: item.needsDescription,
      verdict,
      state,
      changed: imports.some((record) => record.changed),
      noteWouldAdmit: !verdict.importable && noteWouldAdmit,
      selectable: verdict.importable || noteWouldAdmit,
      imports,
      webUrl: repository
        ? itemWebUrl(repository.hostKind, repository.url, repository.branch, {
            path: item.path,
            folder: item.type === "skill",
          })
        : null,
    };
  });
};

const countsOf = (rows: readonly SourceRow[]): SourceCounts => {
  const byType: Record<string, number> = {};
  for (const row of rows) byType[row.type] = (byType[row.type] ?? 0) + 1;
  return {
    total: rows.length,
    byType,
    importable: rows.filter((row) => row.verdict.importable).length,
    imported: rows.filter((row) => row.state === "imported").length,
  };
};

const summaryOf = (
  row: GitRepositoryRow,
  listing: SourceListing | null,
  rows: readonly SourceRow[] | null,
): SourceSummary => {
  const url = new URL(row.url);
  return {
    id: row.id,
    name: row.name,
    host: url.host,
    path: url.pathname,
    webUrl: repositoryWebUrl(row.url),
    branch: row.branch,
    readAt: listing?.readAt ?? null,
    commit: listing?.commit ?? null,
    lastError: listing?.lastError ?? null,
    lastErrorAt: listing?.lastErrorAt ?? null,
    counts: listing?.items && rows ? countsOf(rows) : null,
  };
};

/**
 * Whether the sidebar shows Sources (201): imports on and the person allowed, as `/import` checks.
 * Never throws, and reads no repository.
 */
export const mayBrowseSources = async (deps: Pick<SourceDeps, "settings">, actor: ImportActor) => {
  if (!actor.user) return false;
  const policy = await importPolicy(deps.settings);
  return policy.enabled && mayImportSomewhere(policy.who, actor.user);
};

/** Sources (`/sources`): every `read` repository, by name, with its last read and counts. */
export const sourcesPage = async (deps: SourceDeps, actor: ImportActor): Promise<SourcesView> => {
  const { user, policy } = await allowed(deps, actor);
  const repositories = (await deps.git.repo.list())
    .filter(isSource)
    .sort((a, b) => a.name.localeCompare(b.name));
  const listings = new Map((await deps.listings.all()).map((l) => [l.repositoryId, l]));
  const imports = await deps.listings.importsFrom(
    repositories.flatMap((row) => urlSpellings(row.url)),
  );
  return {
    root: user.role === "root",
    sources: repositories.map((row) => {
      const listing = listings.get(row.id) ?? null;
      const rows = listing?.items
        ? rowsOf(user, policy, listing, importsByPath(user, row, imports), row)
        : null;
      return summaryOf(row, listing, rows);
    }),
  };
};

/** A failed read's code, for the errors a read of a source can meet; null for anything else. */
const readErrorOf = (error: unknown): SourceReadError | null => {
  if (error instanceof ImportFetchFailedError) return error.reason;
  if (error instanceof ImportHostNotListedError) return "hostNotListed";
  if (error instanceof GitTokenUnreadableError) return "token";
  // Its stored address no longer passes the address checks (as after root narrowed them).
  if (error instanceof GitUrlRefusedError) return "address";
  if (error instanceof GitConnectionFailedError)
    return error.reason === "notFound" || error.reason === "unreachable" ? error.reason : "refused";
  return null;
};

/**
 * Reads running now, by repository as it is (id, URL, host kind and branch): a second refresh of
 * the same repository waits for the first's (one process); one after root changed it reads again.
 */
const reading = new Map<string, Promise<RefreshOutcome>>();

const readNow = (deps: SourceDeps, allow: Allowed, row: GitRepositoryRow) => {
  const key = JSON.stringify([row.id, row.url, row.hostKind, row.branch]);
  const running = reading.get(key);
  if (running) return running;
  const now = deps.now ?? (() => new Date());
  const before: ReadFor = { url: row.url, hostKind: row.hostKind, branch: row.branch };
  const run = (async (): Promise<RefreshOutcome> => {
    try {
      const read = await readSourceItems(deps, row.id, allow.policy);
      const kept = await deps.listings.saveRead(
        row.id,
        { commit: read.commit, items: read.items, readBy: allow.user.id, at: now() },
        read.readFor,
      );
      return { kept, error: null };
    } catch (error) {
      if (error instanceof ImportRepositoryNotReadableError) throw new ImportSourceNotFoundError();
      if (error instanceof GitRepositoryNotFoundError) throw new ImportSourceNotFoundError();
      const code = readErrorOf(error);
      if (code === null) throw error;
      // The listing stays as it was; the error is kept beside it, while the repository still is.
      const kept = await deps.listings.saveError(row.id, code, now(), before);
      return { kept, error: code };
    }
  })();
  reading.set(key, run);
  const clear = () => {
    if (reading.get(key) === run) reading.delete(key);
  };
  run.then(clear, clear);
  return run;
};

/** One look, out of the person's 60 an hour (154's previews). */
const spendLook = async (deps: SourceDeps, user: CurrentUser) => {
  if (!(await deps.previewLimiter.consume(user.id)).allowed)
    throw new ImportRateLimitedError("previews");
};

/**
 * Refresh: reads the source again through 154's reader. A read that fails keeps the last listing
 * and records why; two at once read once, the second waiting for the first's listing.
 */
export const refreshSource = async (
  deps: SourceDeps,
  actor: ImportActor,
  repositoryId: string,
): Promise<RefreshOutcome> => {
  const allow = await allowed(deps, actor);
  const row = await sourceRow(deps, repositoryId);
  await spendLook(deps, allow.user);
  return readNow(deps, allow, row);
};

/** The source and its listing, read first when it never was (one of the person's looks). */
const openListing = async (
  deps: SourceDeps,
  allow: Allowed,
  repositoryId: string,
): Promise<{ row: GitRepositoryRow; listing: SourceListing | null }> => {
  const row = await sourceRow(deps, repositoryId);
  const listing = await deps.listings.byRepository(row.id);
  if (listing) return { row, listing };
  await spendLook(deps, allow.user);
  await readNow(deps, allow, row);
  const now = await sourceRow(deps, repositoryId);
  return { row: now, listing: await deps.listings.byRepository(now.id) };
};

const sourceStateOf = (value: string | null | undefined): SourceState | null =>
  SOURCE_STATES.includes(value as SourceState) ? (value as SourceState) : null;

const inState = (row: SourceRow, state: SourceState): boolean =>
  state === "changed" ? row.changed : row.state === state;

/**
 * A source (`/sources/<id>`): its items as last read, each with its licence and state, filtered,
 * searched and paged at 50; imports of paths it no longer has at the end. A source never read is
 * read when first opened (one of the person's looks); after that only Refresh reads.
 */
export const sourcePage = async (
  deps: SourceDeps,
  actor: ImportActor,
  repositoryId: string,
  query: SourceQuery = {},
): Promise<SourceView> => {
  const allow = await allowed(deps, actor);
  const { user, policy } = allow;
  const { row, listing } = await openListing(deps, allow, repositoryId);
  const imports = await deps.listings.importsFrom(urlSpellings(row.url));
  const byPath = importsByPath(user, row, imports);
  const all = listing ? rowsOf(user, policy, listing, byPath, row) : [];

  const types: Record<string, number> = {};
  const states: Record<SourceState, number> = { can: 0, cant: 0, imported: 0, changed: 0 };
  for (const item of all) {
    types[item.type] = (types[item.type] ?? 0) + 1;
    for (const state of SOURCE_STATES) if (inState(item, state)) states[state] += 1;
  }

  // Own keys only: `?type=constructor` is no type.
  const type = query.type && Object.hasOwn(types, query.type) ? query.type : null;
  const state = sourceStateOf(query.state);
  const q = (query.q ?? "").trim().slice(0, 200);
  const needle = q.toLowerCase();
  const matches = (name: string, path: string) =>
    needle === "" || name.toLowerCase().includes(needle) || path.toLowerCase().includes(needle);
  const filtered = all.filter(
    (item) =>
      (type === null || item.type === type) &&
      (state === null || inState(item, state)) &&
      matches(item.name, item.path),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / SOURCE_PAGE_SIZE));
  const asked = Math.trunc(Number(query.page ?? 1));
  const page = Number.isFinite(asked) ? Math.min(Math.max(asked, 1), pages) : 1;

  // What was imported from a path the listing no longer has (renamed, moved or removed there).
  const listed = new Set((listing?.items ?? []).map(sourcePathOf));
  const gone =
    listing?.items && type === null && (state === null || state === "imported")
      ? [...byPath.entries()]
          .filter(([path]) => !listed.has(path))
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .flatMap(([sourcePath, records]) =>
            records.map((record) => ({ ...shown(record, null), sourcePath })),
          )
          .filter((record) => matches(record.name, record.sourcePath))
      : [];

  return {
    root: user.role === "root",
    source: summaryOf(row, listing, listing?.items ? all : null),
    rows: filtered.slice((page - 1) * SOURCE_PAGE_SIZE, page * SOURCE_PAGE_SIZE),
    page,
    pages,
    matching: filtered.length,
    filters: { type, state, q },
    facets: { types, states },
    gone,
  };
};

/** At most this many items handed to `/import` at once: the rest are left out with the notice. */
export const HANDOFF_MAX_ITEMS = 500;

/**
 * A key asked for and not handed over: not in the listing, not this person's to import, or the
 * source has no listing to check it against (never read, or every read failed).
 */
export type HandoffLeft = {
  key: string;
  reason: "missing" | "refused" | "unread" | "tooMany" | "tooLong";
};

/** A key longer than this, in characters, isn't one: left out, and shown cut short. */
const KEY_MAX_LENGTH = 1024;
const lengthOf = (key: string) => [...key].length;
const shownKey = (key: string) => {
  const characters = [...key];
  return characters.length > 80 ? `${characters.slice(0, 80).join("")}…` : key;
};

export type SourceHandoff = {
  repository: { id: string; name: string };
  /** `/import`'s found list with only the items handed over, at the listing's commit. */
  preview: ImportPreview | null;
  /** Keys asked for that aren't handed over, and why: not in the listing, or not this person's to import. */
  left: HandoffLeft[];
};

/** 154's verdict from a kept licence, for `/import`'s list: no licence files, which the import reads again. */
const candidateVerdict = (verdict: SourceVerdict): ImportCandidate["licence"] =>
  verdict.importable ? { ...verdict, files: [] } : verdict;

/**
 * Import… from a source (201): `/import` opens at the Into step with the items ticked on the
 * source's page. Nothing from the URL is trusted: each key is checked against the stored listing
 * (read first when there is none) and against what this person may import (a licence on the list,
 * or root with permission notes on); the rest are left out, each with why. The import itself reads
 * the repository again and refuses if it moved since the listing (154).
 */
export const sourceHandoff = async (
  deps: SourceDeps,
  actor: ImportActor,
  repositoryId: string,
  keys: readonly string[],
): Promise<SourceHandoff> => {
  const allow = await allowed(deps, actor);
  const { row, listing } = await openListing(deps, allow, repositoryId);
  const given = [...new Set(keys.filter((key) => typeof key === "string" && key !== ""))];
  const asked = given.filter((key) => lengthOf(key) <= KEY_MAX_LENGTH);
  const taken = asked.slice(0, HANDOFF_MAX_ITEMS);
  const left: HandoffLeft[] = [
    ...given
      .filter((key) => lengthOf(key) > KEY_MAX_LENGTH)
      .map((key) => ({ key: shownKey(key), reason: "tooLong" as const })),
    ...asked
      .slice(HANDOFF_MAX_ITEMS)
      .map((key) => ({ key: shownKey(key), reason: "tooMany" as const })),
  ];
  const repository = { id: row.id, name: row.name };
  if (!listing?.items || !listing.commit)
    return {
      repository,
      preview: null,
      left: [...taken.map((key) => ({ key: shownKey(key), reason: "unread" as const })), ...left],
    };
  const rows = new Map(
    rowsOf(allow.user, allow.policy, listing, new Map()).map((item) => [item.key, item]),
  );
  const byKey = new Map(listing.items.map((item) => [item.key, item]));
  const items: ImportCandidate[] = [];
  for (const key of taken) {
    const item = byKey.get(key);
    const shownRow = rows.get(key);
    if (!item || !shownRow) {
      left.push({ key: shownKey(key), reason: "missing" });
      continue;
    }
    if (!shownRow.selectable) {
      left.push({ key: shownKey(key), reason: "refused" });
      continue;
    }
    items.push({
      key: item.key,
      type: item.type,
      format: item.format,
      path: item.path,
      plugin: item.plugin,
      foundBy: item.foundBy ?? "",
      name: item.name,
      needsDescription: item.needsDescription,
      licence: candidateVerdict(shownRow.verdict),
    });
  }
  return {
    repository,
    preview: {
      url: new URL(row.url).href,
      ref: `refs/heads/${row.branch}`,
      commit: listing.commit,
      path: "",
      items,
      skipped: [],
      leftOut: [],
    },
    left,
  };
};
