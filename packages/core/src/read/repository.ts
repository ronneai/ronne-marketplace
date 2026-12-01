/**
 * What a git repository holds that imports can bring in (154, native-readers.md §15): the skills,
 * agents, commands, rules and MCP servers, found at the places the `skills` CLI looks and in the
 * plugins a marketplace file names. Pure, like every reader: the fetched files in, a list out. It
 * reads only the manifests' JSON, never runs anything (no hook, script or install), and never
 * follows a link. Each item is then read by its format's reader (038, 040, 043).
 */

/** A file of the fetched repository: its path from the root, with `/`; a link is never read. */
export type RepositoryFile = { path: string; bytes: Uint8Array; link?: boolean };

export type RepositoryItemType = "skill" | "agent" | "command" | "rule" | "mcp-server";

/**
 * Whose format an item is in, which says which reader reads it: Agent Skills (`SKILL.md`), Claude
 * Code's (a Claude Code plugin's agents and commands), Cursor's (a Cursor plugin's), or an MCP
 * configuration's.
 */
export type RepositoryFormat = "agent-skills" | "claude-code" | "cursor" | "mcp";

export type RepositoryItem = {
  type: RepositoryItemType;
  format: RepositoryFormat;
  /** A skill's folder; an agent's, command's or rule's file; an MCP server's configuration file. */
  path: string;
  /** An MCP server's name in its configuration. */
  key?: string;
  /** The plugin it belongs to, by its name, when a plugin holds it. */
  plugin?: string;
  /** Where it was found, for the person: `skills/`, `.claude-plugin/marketplace.json`… */
  foundBy: string;
};

export type RepositorySkipReason =
  /** Hooks run commands in the person's tool: never imported. */
  | "hooks"
  /** A plugin's `bin/` or `scripts/`: programs, not items. */
  | "programs"
  /** A plugin a marketplace names in another repository or package: import that one instead. */
  | "remote-plugin"
  /** A plugin a marketplace makes by running a command: never run. */
  | "command-plugin"
  /** A symbolic link: never followed. */
  | "link"
  /** A manifest that isn't the JSON its tool reads. */
  | "invalid-manifest"
  /** A path that leaves the repository or the plugin, or doesn't start with `./`. */
  | "outside"
  /** A component Ronne has no item type for (output styles, LSP servers, themes, apps…). */
  | "not-an-item"
  /** A plugin a marketplace names whose folder isn't in the repository. */
  | "missing"
  /** An Agent Plugins client's own folder (`com.example.client/`). */
  | "client-specific";

export type RepositorySkipped = { path: string; reason: RepositorySkipReason; detail?: string };

export type RepositoryListing = { items: RepositoryItem[]; skipped: RepositorySkipped[] };

/** Folders never looked into, as the `skills` CLI doesn't. */
const IGNORED = new Set(["node_modules", ".git", "dist", "build", "__pycache__"]);

/** How deep under a container folder a skill's folder may be (the CLI's 3). */
const CONTAINER_DEPTH = 3;

/** How deep the search of the whole repository goes, when nothing is at the usual places (the CLI's 5). */
const SEARCH_DEPTH = 5;

/**
 * The folders the `skills` CLI looks in for skills, besides the root (the `skills` package 1.9.1 on
 * npm, its `src/skills.ts` and `src/agents.ts` at that version, checked 2026-11-30): `skills/` and its three kinds, and
 * every tool's own skills folder, the legacy ones included.
 */
export const SKILL_CONTAINERS: readonly string[] = [
  ...["skills", "skills/.curated", "skills/.experimental", "skills/.system"],
  ...[".adal", ".agents", ".aider-desk", ".augment", ".autohand", ".bob", ".claude", ".cline"],
  ...[".codeartsdoer", ".codebuddy", ".codemaker", ".codestudio", ".codex", ".commandcode"],
  ...[".continue", ".cortex", ".crush", ".devin", ".factory", ".forge", ".github", ".goose"],
  ...[".grok", ".hermes", ".iflow", ".inferencesh", ".jazz", ".junie", ".kilo", ".kilocode"],
  ...[".kimchi", ".kiro", ".kode", ".lingma", ".mcpjam", ".minimax", ".moxby", ".mux"],
  ...[".neovate", ".ona", ".opencode", ".openhands", ".pi", ".pochi", ".posit/assistant"],
  ...[".qoder", ".qwen", ".reasonix", ".roo", ".rovodev", ".tabnine/agent", ".terramind"],
  ...[".tinycloud", ".trae", ".vibe", ".windsurf", ".zcode", ".zencoder", "agent", "data"],
].map((folder) => (folder.startsWith("skills") ? folder : `${folder}/skills`));

const decoder = new TextDecoder();

/** The JSON a manifest holds, or undefined when it doesn't parse or isn't an object. */
const readJson = (file: RepositoryFile | undefined): Record<string, unknown> | undefined => {
  if (!file) return undefined;
  try {
    const value: unknown = JSON.parse(decoder.decode(file.bytes));
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const stringsOf = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === "string")
      : [];

/**
 * A manifest's `./path` joined to the folder it's relative to, or null when it doesn't start with
 * `./` (a bare name under a marketplace's `pluginRoot` is joined by the caller) or leaves `within`.
 */
const joinInside = (base: string, relative: string, within: string): string | null => {
  if (relative !== "." && !relative.startsWith("./")) return null;
  const parts = base === "" ? [] : base.split("/");
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  const joined = parts.join("/");
  if (within !== "" && joined !== within && !joined.startsWith(`${within}/`)) return null;
  return joined;
};

/** A path as a manifest's `./path`: `plugins` and `./plugins` are the same folder. */
const dotted = (path: string): string =>
  path === "." || path.startsWith("./") ? path : `./${path}`;

const parentOf = (path: string): string => {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
};

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

const extensionOf = (path: string): string => {
  const name = nameOf(path);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
};

/** The repository's files, by path, and its folders' children, built once. */
/**
 * Whether a path is under a symbolic link: such a path means nothing, as a fetcher that walked
 * through a link mustn't make it a folder.
 */
const underLinkOf = (files: readonly RepositoryFile[]) => {
  const links = new Set(files.filter((file) => file.link).map((file) => file.path));
  return (path: string): boolean => {
    for (let folder = parentOf(path); folder !== ""; folder = parentOf(folder))
      if (links.has(folder)) return true;
    return false;
  };
};

const indexFiles = (files: readonly RepositoryFile[]) => {
  const underLink = underLinkOf(files);
  const byPath = new Map<string, RepositoryFile>();
  const folders = new Set<string>([""]);
  const childFiles = new Map<string, RepositoryFile[]>();
  const childFolders = new Map<string, string[]>();
  const push = <T>(map: Map<string, T[]>, key: string, value: T) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  for (const file of files) {
    if (underLink(file.path)) continue;
    byPath.set(file.path, file);
    push(childFiles, parentOf(file.path), file);
    for (
      let folder = parentOf(file.path);
      folder !== "" && !folders.has(folder);
      folder = parentOf(folder)
    ) {
      folders.add(folder);
      push(childFolders, parentOf(folder), folder);
    }
  }
  for (const list of childFiles.values()) list.sort((a, b) => (a.path < b.path ? -1 : 1));
  for (const list of childFolders.values()) list.sort();
  return { byPath, folders, childFiles, childFolders };
};

type Index = ReturnType<typeof indexFiles>;

/** The files directly in a folder. */
const filesIn = (index: Index, folder: string): readonly RepositoryFile[] =>
  index.childFiles.get(folder) ?? [];

/** The folders directly in a folder. */
const foldersIn = (index: Index, folder: string): readonly string[] =>
  index.childFolders.get(folder) ?? [];

const isLink = (index: Index, path: string): boolean => index.byPath.get(path)?.link === true;

/** The files under a folder (a skill's), with paths relative to it; links left out. */
export const filesUnder = (
  files: readonly RepositoryFile[],
  folder: string,
): { path: string; bytes: Uint8Array }[] => {
  const prefix = folder === "" ? "" : `${folder}/`;
  const underLink = underLinkOf(files);
  return files
    .filter((file) => !file.link && file.path.startsWith(prefix) && !underLink(file.path))
    .filter(
      (file) =>
        !file.path
          .slice(prefix.length)
          .split("/")
          .some((part) => IGNORED.has(part)),
    )
    .map((file) => ({ path: file.path.slice(prefix.length), bytes: file.bytes }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
};

export const listRepository = (files: readonly RepositoryFile[]): RepositoryListing => {
  const index = indexFiles(files);
  const items = new Map<string, RepositoryItem>();
  const skipped = new Map<string, RepositorySkipped>();
  // Found twice, an item is listed once; a plugin's claim on it wins over a plain folder's.
  const add = (item: RepositoryItem) => {
    const key = `${item.type} ${item.path} ${item.key ?? ""}`;
    const before = items.get(key);
    if (!before || (before.plugin === undefined && item.plugin !== undefined)) items.set(key, item);
  };
  const skip = (entry: RepositorySkipped) => {
    const key = `${entry.reason} ${entry.path}`;
    if (!skipped.has(key)) skipped.set(key, entry);
  };

  for (const file of files) if (file.link) skip({ path: file.path, reason: "link" });

  /** A folder holding `SKILL.md` (not a link) is a skill. */
  const isSkill = (folder: string): boolean => {
    const entry = folder === "" ? "SKILL.md" : `${folder}/SKILL.md`;
    return index.byPath.has(entry) && !isLink(index, entry);
  };

  /** The skills under a folder, down to `depth` levels; a skill's folder isn't looked into. */
  const skillsUnder = (folder: string, depth: number, foundBy: string, plugin?: string) => {
    if (!index.folders.has(folder)) return;
    for (const child of foldersIn(index, folder)) {
      if (IGNORED.has(nameOf(child))) continue;
      if (isSkill(child))
        add({ type: "skill", format: "agent-skills", path: child, foundBy, plugin });
      else if (depth > 1) skillsUnder(child, depth - 1, foundBy, plugin);
    }
  };

  // A repository that is one skill is that skill alone, as the CLI reads it.
  if (isSkill("")) {
    add({ type: "skill", format: "agent-skills", path: "", foundBy: "SKILL.md" });
    return finish(items, skipped);
  }

  // The root's own folders, one level down, as the CLI looks there first.
  skillsUnder("", 1, "the repository's root");
  for (const container of SKILL_CONTAINERS)
    skillsUnder(container, CONTAINER_DEPTH, `${container}/`);

  // `skills.sh.json` names more folders (`paths`, each `./…` inside the repository).
  const skillsSh = index.byPath.get("skills.sh.json");
  if (skillsSh) {
    const manifest = readJson(skillsSh);
    if (!manifest) skip({ path: "skills.sh.json", reason: "invalid-manifest" });
    for (const path of stringsOf(manifest?.paths)) {
      const folder = joinInside("", path, "");
      if (folder === null) skip({ path: `skills.sh.json: ${path}`, reason: "outside" });
      else if (isSkill(folder))
        add({ type: "skill", format: "agent-skills", path: folder, foundBy: "skills.sh.json" });
      else skillsUnder(folder, CONTAINER_DEPTH, "skills.sh.json");
    }
  }

  readPlugins(index, add, skip, skillsUnder, isSkill);

  // Nothing at the usual places: every skill anywhere, as the CLI's full-depth search finds them.
  if (items.size === 0) {
    skillsUnder("", SEARCH_DEPTH, "search");
  }
  return finish(items, skipped);
};

const finish = (
  items: Map<string, RepositoryItem>,
  skipped: Map<string, RepositorySkipped>,
): RepositoryListing => ({
  items: [...items.values()].sort((a, b) =>
    a.path === b.path ? ((a.key ?? "") < (b.key ?? "") ? -1 : 1) : a.path < b.path ? -1 : 1,
  ),
  skipped: [...skipped.values()].sort((a, b) => (a.path < b.path ? -1 : 1)),
});

type Add = (item: RepositoryItem) => void;
type Skip = (entry: RepositorySkipped) => void;
type SkillsUnder = (folder: string, depth: number, foundBy: string, plugin?: string) => void;

/** Which tool's plugin a folder is, by its manifest; `agent-plugins` for a root `plugin.json`. */
type PluginKind = "claude-code" | "cursor" | "codex" | "agent-plugins";

const PLUGIN_MANIFESTS: readonly [PluginKind, string][] = [
  ["claude-code", ".claude-plugin/plugin.json"],
  ["cursor", ".cursor-plugin/plugin.json"],
  ["codex", ".codex-plugin/plugin.json"],
  ["agent-plugins", "plugin.json"],
];

/** The marketplace files, and the plugin kind their entries are. */
const MARKETPLACES: readonly [PluginKind, string][] = [
  ["claude-code", ".claude-plugin/marketplace.json"],
  ["cursor", ".cursor-plugin/marketplace.json"],
  ["codex", ".agents/plugins/marketplace.json"],
];

const readPlugins = (
  index: Index,
  add: Add,
  skip: Skip,
  skillsUnder: SkillsUnder,
  isSkill: (folder: string) => boolean,
) => {
  const seen = new Set<string>();
  const plugin = (
    folder: string,
    kind: PluginKind,
    foundBy: string,
    entry: Record<string, unknown> | undefined,
  ) => {
    const key = `${kind} ${folder}`;
    if (seen.has(key)) return;
    seen.add(key);
    readPlugin(index, folder, kind, foundBy, entry, add, skip, skillsUnder, isSkill);
  };

  for (const [kind, path] of MARKETPLACES) {
    const file = index.byPath.get(path);
    if (!file) continue;
    if (file.link) continue;
    const marketplace = readJson(file);
    if (!marketplace || !Array.isArray(marketplace.plugins)) {
      skip({ path, reason: "invalid-manifest" });
      continue;
    }
    const metadata = isObject(marketplace.metadata) ? marketplace.metadata : {};
    const pluginRoot = typeof metadata.pluginRoot === "string" ? metadata.pluginRoot : null;
    for (const raw of marketplace.plugins) {
      if (!isObject(raw)) continue;
      const name = typeof raw.name === "string" ? raw.name : "?";
      const where = `${path} › ${name}`;
      const source = raw.source;
      let relative: string | null = null;
      if (typeof source === "string") relative = source;
      else if (isObject(source) && source.source === "local" && typeof source.path === "string")
        relative = source.path;
      else if (isObject(source) && source.source === "command") {
        skip({ path: where, reason: "command-plugin" });
        continue;
      } else if (isObject(source)) {
        skip({ path: where, reason: "remote-plugin", detail: String(source.source ?? "") });
        continue;
      }
      if (relative === null) {
        skip({ path: where, reason: "invalid-manifest" });
        continue;
      }
      // A bare name sits under the marketplace's `pluginRoot`, or at the root when there's none.
      const bare = relative !== "." && !relative.startsWith("./");
      const root = bare && pluginRoot !== null ? joinInside("", dotted(pluginRoot), "") : "";
      const rooted =
        root === null ? null : joinInside(root, bare ? `./${relative}` : relative, root);
      if (rooted === null) {
        skip({ path: where, reason: "outside", detail: relative });
        continue;
      }
      if (!index.folders.has(rooted)) {
        skip({ path: where, reason: "missing", detail: relative });
        continue;
      }
      plugin(rooted, kind, where, raw);
    }
  }

  // The repository may itself be a plugin.
  for (const [kind, path] of PLUGIN_MANIFESTS)
    if (index.byPath.has(path) && !index.byPath.get(path)?.link) plugin("", kind, path, undefined);
};

const readPlugin = (
  index: Index,
  folder: string,
  kind: PluginKind,
  foundBy: string,
  entry: Record<string, unknown> | undefined,
  add: Add,
  skip: Skip,
  skillsUnder: SkillsUnder,
  isSkill: (folder: string) => boolean,
) => {
  const at = (path: string) => (folder === "" ? path : `${folder}/${path}`);
  const manifestPath = PLUGIN_MANIFESTS.find(([known]) => known === kind)?.[1] ?? "";
  const manifestFile = index.byPath.get(at(manifestPath));
  const own = manifestFile && !manifestFile.link ? readJson(manifestFile) : undefined;
  if (manifestFile && !manifestFile.link && !own)
    skip({ path: at(manifestPath), reason: "invalid-manifest" });
  // A marketplace entry adds to the plugin's manifest (Claude Code's `strict`; Cursor merges them).
  const manifest: Record<string, unknown> = { ...(entry ?? {}), ...(own ?? {}) };
  const name = typeof manifest.name === "string" ? manifest.name : nameOf(folder) || "plugin";
  const format: RepositoryFormat = kind === "cursor" ? "cursor" : "claude-code";

  const paths = (field: string): string[] | null => {
    const declared = [...stringsOf(own?.[field]), ...stringsOf(entry?.[field])];
    if (declared.length === 0) return null;
    const out: string[] = [];
    for (const relative of declared) {
      const joined = joinInside(folder, relative, folder);
      if (joined === null)
        skip({ path: `${at(manifestPath)}: ${field} ${relative}`, reason: "outside" });
      else out.push(joined);
    }
    return out;
  };

  // Skills: `skills/`, the folders the manifest names (added to it, but replacing it in Cursor's),
  // and a root `SKILL.md` when there's neither.
  const declaredSkills = paths("skills");
  // A Claude Code marketplace entry at the repository's root that lists skills loads only those.
  const rootEntry = folder === "" && stringsOf(entry?.skills).length > 0;
  const replaces = kind === "cursor" || (kind === "claude-code" && rootEntry);
  const skillFolders =
    replaces && declaredSkills !== null
      ? declaredSkills
      : [at("skills"), ...(declaredSkills ?? [])];
  for (const skills of skillFolders)
    if (isSkill(skills))
      add({ type: "skill", format: "agent-skills", path: skills, plugin: name, foundBy });
    else skillsUnder(skills, 1, foundBy, name);
  if (declaredSkills === null && !index.folders.has(at("skills")) && isSkill(folder))
    add({ type: "skill", format: "agent-skills", path: folder, plugin: name, foundBy });

  // Agents, commands and rules: their folders, or the files and folders the manifest names instead.
  const markdown = kind === "cursor" ? [".md", ".mdc", ".markdown"] : [".md"];
  const component = (field: string, type: RepositoryItemType, extensions: string[]) => {
    // Claude Code's `commands` may be a map of names to `{ source }` files or inline `content`.
    const map = [own?.[field], entry?.[field]].find(isObject);
    if (map) {
      for (const [command, value] of Object.entries(map)) {
        const source = isObject(value) && typeof value.source === "string" ? value.source : null;
        const joined = source === null ? null : joinInside(folder, source, folder);
        if (source === null)
          skip({
            path: `${at(manifestPath)}: ${field} ${command}`,
            reason: "not-an-item",
            detail: "inline",
          });
        else if (joined === null)
          skip({ path: `${at(manifestPath)}: ${field} ${source}`, reason: "outside" });
        else if (!index.byPath.has(joined) || index.byPath.get(joined)?.link)
          skip({ path: joined, reason: "missing", detail: field });
        else if (!extensions.includes(extensionOf(joined)))
          skip({ path: joined, reason: "not-an-item", detail: field });
        else add({ type, format, path: joined, plugin: name, foundBy });
      }
      return;
    }
    const declared = paths(field);
    for (const path of declared ?? [at(field)]) {
      const file = index.byPath.get(path);
      if (file) {
        if (!file.link && extensions.includes(extensionOf(path)))
          add({ type, format, path, plugin: name, foundBy });
        continue;
      }
      if (declared !== null && !index.folders.has(path)) {
        skip({ path, reason: "missing", detail: field });
        continue;
      }
      // Claude Code takes only files for `agents`, never a folder.
      if (declared !== null && kind === "claude-code" && field === "agents") {
        skip({ path, reason: "invalid-manifest", detail: "agents takes files, not folders" });
        continue;
      }
      for (const inside of filesIn(index, path))
        if (!inside.link && extensions.includes(extensionOf(inside.path)))
          add({ type, format, path: inside.path, plugin: name, foundBy });
    }
  };
  if (kind === "claude-code" || kind === "cursor") {
    component("agents", "agent", markdown);
    component("commands", "command", kind === "cursor" ? [...markdown, ".txt"] : markdown);
  }
  if (kind === "cursor") component("rules", "rule", markdown);

  // MCP servers: Claude Code's and Codex's `.mcp.json`, Cursor's and Agent Plugins' `mcp.json`,
  // and the manifest's own: a configuration file, or servers written in it.
  const configs = kind === "cursor" || kind === "agent-plugins" ? ["mcp.json"] : [".mcp.json"];
  const servers = (path: string, config: Record<string, unknown> | undefined) => {
    const map = isObject(config?.mcpServers)
      ? config.mcpServers
      : isObject(config?.servers)
        ? config.servers
        : undefined;
    if (!map) {
      skip({ path, reason: "invalid-manifest" });
      return;
    }
    for (const key of Object.keys(map).sort())
      add({ type: "mcp-server", format: "mcp", path, key, plugin: name, foundBy });
  };
  for (const config of configs) {
    const file = index.byPath.get(at(config));
    if (file && !file.link) servers(at(config), readJson(file));
  }
  for (const value of [manifest.mcpServers].flat()) {
    if (typeof value === "string") {
      const joined = joinInside(folder, value, folder);
      const file = joined === null ? undefined : index.byPath.get(joined);
      if (joined === null)
        skip({ path: `${at(manifestPath)}: mcpServers ${value}`, reason: "outside" });
      else if (file && !file.link && extensionOf(joined) === ".json")
        servers(joined, readJson(file));
      else skip({ path: joined, reason: "not-an-item", detail: "mcpServers" });
    } else if (isObject(value) && Object.keys(value).length > 0)
      for (const key of Object.keys(value).sort())
        add({
          type: "mcp-server",
          format: "mcp",
          path: at(manifestPath),
          key,
          plugin: name,
          foundBy,
        });
  }

  // What's never imported, said rather than left out.
  if (index.folders.has(at("hooks")) || index.byPath.has(at("hooks/hooks.json")) || manifest.hooks)
    skip({ path: at("hooks"), reason: "hooks" });
  for (const programs of ["bin", "scripts"])
    if (index.folders.has(at(programs))) skip({ path: at(programs), reason: "programs" });
  for (const other of [
    ".lsp.json",
    "output-styles",
    "workflows",
    "themes",
    "monitors",
    ".app.json",
    "assets",
  ])
    if (index.byPath.has(at(other)) || index.folders.has(at(other)))
      skip({ path: at(other), reason: "not-an-item" });
  for (const field of ["lspServers", "outputStyles", "workflows", "apps", "channels"])
    if (manifest[field] !== undefined)
      skip({ path: `${at(manifestPath)}: ${field}`, reason: "not-an-item" });
  if (kind === "agent-plugins")
    for (const child of foldersIn(index, folder))
      if (nameOf(child).includes(".") && !nameOf(child).startsWith("."))
        skip({ path: child, reason: "client-specific" });
};
