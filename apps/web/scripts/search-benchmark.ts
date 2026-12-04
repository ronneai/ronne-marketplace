// pnpm --filter @ronneai/web bench:search [--items 1000,5000,10000] [--db sqlite|postgres|mysql]
//   [--contents-kib 2,16,64] [--queries 50]
// Measures the search index with file contents (feature 144) against its targets (SPEC.md): the
// first build, an update after one release, the heap the index holds, and query times (median and
// 95th percentile) for one-word, three-word, prefix and typo queries, as a viewer allowed 1 and 50
// workspaces, and the snippets of one page. It seeds skills into a throwaway database (079's
// seeding) and gives each version a `search_texts` row of that many KiB, words drawn from a skewed
// vocabulary as real text is. Not part of CI: it takes minutes. Run it with --expose-gc (the script
// does) for the heap numbers.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { bumpCatalogueRevision } from "../src/server/db/catalogue-revision";
import { toDbBoolean, toDbDate } from "../src/server/db/dates";
import { GLOBAL_WORKSPACE_ID } from "../src/server/db/migrations/0019_workspaces";
import { createTestDb } from "../src/server/db/testing/test-db";
import { kyselyItemRepository } from "../src/server/domains/items/repositories/kysely-item-repository";
import type { SearchHit } from "../src/server/domains/search/models/search";
import { kyselySearchSourceRepository } from "../src/server/domains/search/repositories/kysely-search-source-repository";
import { kyselySearchViewRepository } from "../src/server/domains/search/repositories/kysely-search-view-repository";
import { miniSearchIndex } from "../src/server/domains/search/repositories/minisearch-index";
import type { SearchViewRepository } from "../src/server/domains/search/repositories/search-view-repository";
import {
  keepSearchCurrent,
  newSearchState,
  type SearchDeps,
  searchItems,
  snippetsOf,
} from "../src/server/domains/search/services/search";
import { UNFILTERED, visibleWorkspaces } from "../src/server/domains/workspaces/models/viewer";
import { createLogger } from "../src/server/log/logger";
import { SERVERS, seedSkills } from "./bench-seed";

const { values } = parseArgs({
  options: {
    items: { type: "string", default: "1000,5000,10000" },
    db: { type: "string", default: "sqlite" },
    "contents-kib": { type: "string", default: "2,16,64" },
    queries: { type: "string", default: "50" },
  },
});
const list = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((n) => Number(n.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
const counts = list(values.items);
const sizes = list(values["contents-kib"]);
const runs = Number(values.queries);
const db = values.db ?? "sqlite";
if (!counts.length || !sizes.length || !(db in SERVERS) || !(runs > 0)) {
  console.error(
    "Usage: bench:search [--items 1000,5000] [--db sqlite|postgres|mysql] [--contents-kib 2,16]",
  );
  process.exit(2);
}
if (SERVERS[db]) process.env.TEST_DATABASE_URL = SERVERS[db];
else delete process.env.TEST_DATABASE_URL;

// A seeded random, so every run reads the same text.
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// 30,000 made-up words, 3 to 10 letters; text draws from them skewed, a few common and most rare.
const VOCABULARY = (() => {
  const next = random(144);
  const words = new Set<string>();
  while (words.size < 30_000) {
    const length = 3 + Math.floor(next() * 8);
    let word = "";
    for (let i = 0; i < length; i++) word += String.fromCharCode(97 + Math.floor(next() * 26));
    words.add(word);
  }
  return [...words];
})();
const wordAt = (rank: number) => VOCABULARY[rank] ?? "word";

/** About `kib` KiB of text for item `i`: lines of skewed words, as a Markdown file reads. */
const textOf = (i: number, kib: number) => {
  const next = random(i + 1);
  const target = kib * 1024;
  const parts: string[] = [];
  let size = 0;
  while (size < target) {
    const word = wordAt(Math.floor(VOCABULARY.length * next() ** 3));
    parts.push(word);
    size += word.length + 1;
    if (next() < 0.08) {
      parts.push("\n");
      size += 1;
    }
  }
  return parts.join(" ").slice(0, target);
};

const ms = (value: number) => value.toFixed(1);
const percentile = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? 0;
const gc = () => (globalThis as { gc?: () => void }).gc?.();
const heapMiB = () => {
  gc();
  return process.memoryUsage().heapUsed / 1024 / 1024;
};

const log = createLogger({ level: "error", format: "json", write: () => {} });
// The queries: a common word, three words of a page's kind, the start of one, one with a typo.
const QUERIES: [string, string][] = [
  ["one word", wordAt(120)],
  ["three words", `${wordAt(40)} ${wordAt(90)} ${wordAt(300)}`],
  ["prefix", wordAt(200).slice(0, 3)],
  [
    "typo",
    (() => {
      const word = VOCABULARY.find((w, rank) => rank > 60 && w.length >= 6) ?? "kubernetes";
      // One letter changed: one edit, as the index allows from five letters.
      return `${word.slice(0, 3)}${word[3] === "z" ? "y" : "z"}${word.slice(4)}`;
    })(),
  ],
];

const header = [
  "Database",
  "Items",
  "KiB each",
  "Build (s)",
  "Update (ms)",
  "Heap (MiB)",
  ...QUERIES.map(([name]) => `${name} p50/p95 (ms)`),
  "50 workspaces p95 (ms)",
  "Snippets, a page (ms)",
];
const rows: string[] = [];

for (const count of counts) {
  // Its own database, which cleanup() drops (a shared one is only for test files, 112).
  const t = await createTestDb({ fresh: true });
  const root = mkdtempSync(join(tmpdir(), "ronne-bench-"));
  try {
    const seeded = performance.now();
    await seedSkills(t, root, count);
    const versions = (
      await t.db.selectFrom("item_versions").select("id").orderBy("id").execute()
    ).map((row) => row.id);
    console.error(`${db}: seeded ${count} items in ${ms((performance.now() - seeded) / 1000)} s`);

    for (const kib of sizes) {
      // Every version's row, this many KiB each, written in batches.
      await t.db.deleteFrom("search_texts").execute();
      const at = toDbDate(new Date(), t.dialect);
      for (let start = 0; start < versions.length; start += 100) {
        await t.db
          .insertInto("search_texts")
          .values(
            versions.slice(start, start + 100).map((id, offset) => ({
              version_id: id,
              files: JSON.stringify([{ path: "SKILL.md", text: textOf(start + offset, kib) }]),
              files_indexed: 1,
              files_skipped: 0,
              truncated: toDbBoolean(false, t.dialect),
              created_at: at,
            })),
          )
          .execute();
      }
      await bumpCatalogueRevision(t.db);

      // The first build, as at start, and the heap the index holds after it.
      const before = heapMiB();
      const deps: SearchDeps = {
        state: newSearchState(),
        source: kyselySearchSourceRepository(t.db, { contents: true, maxBytes: 512 * 1024 }),
        createIndex: miniSearchIndex,
        log,
        now: Date.now,
      };
      let started = performance.now();
      await (await keepSearchCurrent(deps)).running;
      const build = performance.now() - started;
      const heap = heapMiB() - before;

      // An update after one release: a new item with its text, the revision raised.
      const items = kyselyItemRepository(t.db, t.dialect, UNFILTERED);
      const publisher = await t.db.selectFrom("user").select("id").executeTakeFirstOrThrow();
      const releasedId = await items.transaction(async (repo) => {
        const itemId = await repo.insertItem({
          scopeId: "bench-scope",
          name: `released-${kib}`,
          type: "skill",
          description: "Released during the benchmark.",
          ownerId: null,
          createdAt: new Date(),
        });
        const versionId = await repo.insertVersion({
          itemId,
          version: "1.0.0",
          manifest: { name: `@bench/released-${kib}`, type: "skill", version: "1.0.0" },
          readme: null,
          files: [],
          notes: null,
          artifactPath: `bench/released-${kib}/1.0.0.tgz`,
          sha256: "0".repeat(64),
          size: 0,
          publishedBy: publisher.id,
          publishedAt: new Date(),
          submissionId: null,
          dependencies: [],
          riskFlags: [],
        });
        await repo.setTag(itemId, "latest", versionId);
        return versionId;
      });
      await t.db
        .insertInto("search_texts")
        .values({
          version_id: releasedId,
          files: JSON.stringify([{ path: "SKILL.md", text: textOf(count, kib) }]),
          files_indexed: 1,
          files_skipped: 0,
          truncated: toDbBoolean(false, t.dialect),
          created_at: toDbDate(new Date(), t.dialect),
        })
        .execute();
      started = performance.now();
      await (await keepSearchCurrent(deps)).running;
      const update = performance.now() - started;

      // Queries as a viewer allowed 1 workspace, then 50 (the engine's filter; every hit visible).
      const viewOf = (workspaces: number): SearchViewRepository => ({
        allowedWorkspaceIds: async () => [
          GLOBAL_WORKSPACE_ID,
          ...Array.from({ length: workspaces - 1 }, (_, i) => `ws-${i}`),
        ],
        visibleItemIds: async (ids) => new Set(ids),
        listedTexts: async () => new Map(),
      });
      const timeQuery = async (q: string, workspaces: number) => {
        const times: number[] = [];
        let hits: SearchHit[] = [];
        for (let i = 0; i < runs; i++) {
          const begun = performance.now();
          const answer = await searchItems(deps, viewOf(workspaces), { q });
          times.push(performance.now() - begun);
          if (answer.status === "ready") hits = answer.hits;
        }
        times.sort((a, b) => a - b);
        return { p50: percentile(times, 0.5), p95: percentile(times, 0.95), hits };
      };
      const cells: string[] = [];
      let wide = 0;
      let page: SearchHit[] = [];
      for (const [name, q] of QUERIES) {
        const one = await timeQuery(q, 1);
        const fifty = await timeQuery(q, 50);
        wide = Math.max(wide, fifty.p95);
        cells.push(`${ms(one.p50)}/${ms(one.p95)} (${one.hits.length} hits)`);
        if (name === "one word") page = one.hits.slice(0, 24);
      }

      // The snippets of one page of 24, read through root's view as the catalogue does.
      const workspaces = await t.db.selectFrom("workspaces").select(["id", "visibility"]).execute();
      const rootView = kyselySearchViewRepository(
        t.db,
        t.dialect,
        visibleWorkspaces(
          { id: "bench", role: "root", workspaces: {} },
          workspaces.map((row) => ({ id: row.id, visibility: row.visibility as "public" })),
        ),
      );
      const snippetTimes: number[] = [];
      for (let i = 0; i < 10; i++) {
        const begun = performance.now();
        await snippetsOf(rootView, page);
        snippetTimes.push(performance.now() - begun);
      }
      snippetTimes.sort((a, b) => a - b);

      rows.push(
        `| ${db} | ${count} | ${kib} | ${ms(build / 1000)} | ${ms(update)} | ${heap.toFixed(0)} | ${cells.join(" | ")} | ${ms(wide)} | ${ms(percentile(snippetTimes, 0.5))} |`,
      );
      console.error(rows.at(-1));
      deps.state.index = null;
      gc();
    }
  } finally {
    await t.cleanup();
    rmSync(root, { recursive: true, force: true });
  }
}

console.log(`| ${header.join(" | ")} |`);
console.log(`|${header.map(() => "---").join("|")}|`);
for (const row of rows) console.log(row);
