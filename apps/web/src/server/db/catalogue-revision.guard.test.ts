import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The catalogue revision (079) tells the plugin feeds and the search index (142) that the catalogue
 * changed: every write that changes what they show must raise it, in the same transaction. This
 * reads every source file outside the migrations and tests, finds each write to a table they read,
 * and names the function it's in: that function calls `bumpCatalogueRevision`, or is listed below
 * with why it needn't. A new write fails here until one of the two is true.
 */
const appDir = new URL("../../../", import.meta.url).pathname;
const roots = ["src", "scripts"].map((d) => join(appDir, d));
const migrationsDir = join(appDir, "src/server/db/migrations");

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return path === migrationsDir ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

const TABLES = "items|item_versions|item_aliases|dist_tags|scopes|workspaces";
/** A write to one of TABLES: Kysely (an alias allowed), `upsert`, raw SQL, or `refreshListing`. */
const WRITES = [
  new RegExp(
    `\\.(updateTable|insertInto|deleteFrom|replaceInto|mergeInto)\\(\\s*["'\`](${TABLES})(\\s+as\\s+\\w+)?["'\`]`,
  ),
  new RegExp(`\\bupsert\\([^()]{0,200}["'\`](${TABLES})["'\`]`),
  new RegExp(
    `\\b(update|insert\\s+into|delete\\s+from|replace\\s+into)\\s+["'\`]?(${TABLES})\\b`,
    "i",
  ),
  /(?<!const\s)\brefreshListing\(/,
];
const isWrite = (line: string) => WRITES.some((pattern) => pattern.test(line));
/**
 * Where a function starts: `name: async`, `name: (`, `async name(`, `const name = async` or
 * `const name = (`, so a write is never counted as the function before it.
 */
const FUNCTION =
  /^\s*(?:(\w+):\s*(?:async\b|\()|async\s+(\w+)\s*\(|(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\b|\())/;
const BUMP = /\bbumpCatalogueRevision\(/;

/**
 * The source without comments, line for line, so a comment never counts as a write or a bump. A
 * loop, not a regular expression, so it stays linear on any text (docs/knowledge/codeql-regex.md).
 * `//` after `:` or a quote is kept, as in a URL.
 */
const withoutComments = (source: string): string => {
  // The next `/*` and the next `//` that starts a comment, searched again only once passed, so
  // every character is scanned a bounded number of times.
  const nextLine = (from: number): number => {
    let line = source.indexOf("//", from);
    while (line > 0 && ":\"'`".includes(source[line - 1] ?? ""))
      line = source.indexOf("//", line + 2);
    return line;
  };
  let out = "";
  let at = 0;
  let block = source.indexOf("/*");
  let line = nextLine(0);
  while (block !== -1 || line !== -1) {
    if (block !== -1 && (line === -1 || block < line)) {
      const end = source.indexOf("*/", block + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(at, block) + source.slice(block, stop).replace(/[^\n]/g, " ");
      at = stop;
    } else {
      const end = source.indexOf("\n", line);
      out += source.slice(at, line);
      at = end === -1 ? source.length : end;
    }
    if (block !== -1 && block < at) block = source.indexOf("/*", at);
    if (line !== -1 && line < at) line = nextLine(at);
  }
  return out + source.slice(at);
};

/** `file#function` → why its write needn't raise the revision. */
const ALLOWED: Record<string, string> = {
  "src/server/domains/items/repositories/kysely-item-repository.ts#refreshListing":
    "the listing of an item, called only from insertVersion, setTag, removeTag and setYanked, which raise it",
  "src/server/domains/items/repositories/kysely-item-repository.ts#insertItem":
    "an item with no version isn't listed; publish inserts its first version, which raises it, in the same transaction",
  "src/server/domains/items/repositories/kysely-item-repository.ts#countDownload":
    "the download count, which no feed or index holds (the catalogue sorts by it in the database)",
  "src/server/domains/items/repositories/kysely-scope-repository.ts#insert":
    "a new scope holds no items",
  "src/server/domains/items/repositories/kysely-scope-repository.ts#updateDescription":
    "a scope's description, which no feed or index holds",
  "src/server/domains/workspaces/repositories/kysely-workspace-repository.ts#insert":
    "a new workspace holds no items",
  "src/server/domains/workspaces/repositories/kysely-workspace-repository.ts#updateDescription":
    "a workspace's description, which no feed or index holds",
  "src/server/domains/workspaces/repositories/kysely-workspace-repository.ts#setAliases":
    "old names, set only with a workspace rename, a scope move or an item move, which raise it in the same transaction",
  "src/server/domains/workspaces/repositories/kysely-workspace-repository.ts#delete":
    "only an empty workspace is deleted (no scopes, so no items)",
  "src/server/domains/workspaces/repositories/kysely-scope-moves.ts#markReviewed":
    "the reviewed flag on versions, which no feed or index holds",
  "src/server/domains/identity/repositories/kysely-erase-repository.ts#deleteEmptyWorkspace":
    "an erased person's personal workspace holding no record, so no items",
  "src/server/domains/identity/repositories/kysely-approval-repository.ts#deleteWaiting":
    "the personal workspace of someone declined while waiting, who never signed in, so published nothing",
  "src/server/db/personal-workspaces.ts#createPersonalWorkspace":
    "a new personal workspace holds no items",
  "scripts/bench-seed.ts#seedSkills": "the benchmark's throwaway database, never a real one",
  "src/server/domains/shelves/repositories/test-seed.ts#seedItem":
    "rows for the shelves' database tests, never a real database",
};

type Write = { key: string; line: string; bumps: boolean };

const writesIn = (file: string): Write[] => {
  const lines = withoutComments(readFileSync(file, "utf8")).split("\n");
  const starts = lines.flatMap((line, index) => {
    const match = FUNCTION.exec(line);
    return match ? [{ index, name: match[1] ?? match[2] ?? match[3] ?? "" }] : [];
  });
  return lines.flatMap((line, index) => {
    if (!isWrite(line)) return [];
    const at = starts.findLastIndex((start) => start.index <= index);
    const start = starts[at];
    const end = starts[at + 1]?.index ?? lines.length;
    const body = start ? lines.slice(start.index, end).join("\n") : "";
    return [
      {
        key: `${relative(appDir, file)}#${start?.name ?? "(top level)"}`,
        line: line.trim(),
        bumps: BUMP.test(body),
      },
    ];
  });
};

describe("the catalogue revision is raised by every write the feeds and the search read", () => {
  const files = roots.flatMap((root) => {
    try {
      return sourceFiles(root);
    } catch {
      return [];
    }
  });
  const writes = files.flatMap(writesIn);

  it("finds the writes", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(writes.filter((write) => write.bumps).length).toBeGreaterThan(5);
  });

  it("has no write outside a function that raises it or is allowed", () => {
    const offenders = writes
      .filter((write) => !write.bumps && !(write.key in ALLOWED))
      .map((write) => `${write.key}: ${write.line}`);
    expect(offenders).toEqual([]);
  });

  it("lists no allowed function that no longer writes, or that raises it now", () => {
    const unbumped = new Set(writes.filter((write) => !write.bumps).map((write) => write.key));
    expect(Object.keys(ALLOWED).filter((key) => !unbumped.has(key))).toEqual([]);
  });

  it("sees every form of write, and no comment as a write or a bump", () => {
    for (const write of [
      'await db.updateTable("workspaces as w").set({ name }).execute();',
      'await db.deleteFrom("dist_tags").where("item_id", "=", id).execute();',
      'await upsert(db, dialect, "workspaces", row, ["id"], { name });',
      "await sql`update items set description = ${d} where id = ${id}`.execute(db);",
      "await refreshListing(db, dialect, itemId);",
    ])
      expect(isWrite(write), write).toBe(true);
    for (const other of [
      "const refreshListing = async (db, dialect, itemId) => {",
      'await db.updateTable("feedback").set({ status }).execute();',
    ])
      expect(isWrite(other), other).toBe(false);
    const source = [
      "/* bumpCatalogueRevision(db) */",
      "// await bumpCatalogueRevision(db);",
      'const url = "https://example.com"; // bumpCatalogueRevision(db)',
    ].join("\n");
    const stripped = withoutComments(source);
    expect(stripped.split("\n")).toHaveLength(3);
    expect(BUMP.test(stripped)).toBe(false);
    expect(stripped).toContain('"https://example.com"');
  });

  it("stays fast on long runs of comment starts and unclosed calls", () => {
    const start = performance.now();
    withoutComments("/*".repeat(100_000));
    withoutComments("://".repeat(100_000));
    isWrite("upsert(".repeat(100_000));
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("names the function a write is in", () => {
    const sample = [
      "const repo = {",
      "  setTag: async (itemId) => {",
      '    await db.updateTable("items").set({}).execute();',
      "    await bumpCatalogueRevision(db);",
      "  },",
      "  quiet: (id, name) =>",
      '    db.updateTable("workspaces").set({ name }).where("id", "=", id).execute(),',
      "  async drop(id) {",
      '    await db.deleteFrom("workspaces").where("id", "=", id).execute();',
      "  },",
      "};",
    ];
    const lines = sample.filter(isWrite);
    expect(lines).toHaveLength(3);
    expect(sample.flatMap((line) => FUNCTION.exec(line)?.slice(1).filter(Boolean) ?? [])).toEqual([
      "setTag",
      "quiet",
      "drop",
    ]);
  });
});
