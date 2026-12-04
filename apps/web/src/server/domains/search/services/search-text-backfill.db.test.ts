import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packItem } from "@ronneai/core/pack";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { catalogueRevision } from "../../../db/catalogue-revision";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { Logger } from "../../../log";
import { localStorage } from "../../../storage/local-storage";
import type { StorageAdapter } from "../../../storage/storage-adapter";
import { kyselyItemRepository } from "../../items/repositories/kysely-item-repository";
import { artifactFiles } from "../../items/services/artifact-files";
import { seedUser } from "../../shelves/repositories/test-seed";
import { UNFILTERED } from "../../workspaces/models/viewer";
import { GLOBAL_WORKSPACE_ID } from "../../workspaces/models/workspace";
import { kyselySearchTextRepository } from "../repositories/kysely-search-text-repository";
import type { SearchTextRepository } from "../repositories/search-text-repository";
import { BACKFILL_BATCH, type BackfillDeps, backfillSearchTexts } from "./search-text-backfill";

let t: TestDb;
let storageRoot: string;
let storage: StorageAdapter;
let userId: string;
let scopeId: string;
let lines: { event: string; fields: Record<string, unknown> }[];

const log: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  event: (event, fields = {}) => {
    lines.push({ event, fields: fields as Record<string, unknown> });
  },
  child: () => log,
};

beforeEach(async () => {
  t = await createTestDb();
  storageRoot = await mkdtemp(join(tmpdir(), "ronne-backfill-"));
  storage = localStorage(storageRoot);
  lines = [];
  userId = await seedUser(t);
  scopeId = newId();
  await t.db
    .insertInto("scopes")
    .values({
      id: scopeId,
      name: "team",
      description: "A team.",
      created_by: null,
      created_at: toDbDate(new Date(), t.dialect),
      workspace_id: GLOBAL_WORKSPACE_ID,
    })
    .execute();
});
afterEach(async () => {
  await t.cleanup();
  await rm(storageRoot, { recursive: true, force: true });
});

const encode = (text: string) => new TextEncoder().encode(text);

/** A skill released before 144: its package stored, and no `search_texts` row. */
const released = async (name: string, body = `# ${name}\n\nDeploys ${name}.\n`) => {
  const items = kyselyItemRepository(t.db, t.dialect, UNFILTERED);
  const itemId = await items.insertItem({
    scopeId,
    name,
    type: "skill",
    description: name,
    ownerId: null,
    createdAt: new Date(),
  });
  const pack = await packItem(
    [
      { path: "ronne.yaml", bytes: encode(`name: ${name}\ntype: skill\n`) },
      { path: "SKILL.md", bytes: encode(body) },
      { path: "logo.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]) },
    ],
    { version: "1.0.0" },
  );
  const artifactPath = `team/${name}/1.0.0.tgz`;
  await storage.put(artifactPath, pack.tgz);
  const versionId = await items.insertVersion({
    itemId,
    version: "1.0.0",
    manifest: { name: `@team/${name}`, type: "skill" },
    readme: null,
    files: [],
    notes: null,
    artifactPath,
    sha256: pack.sha256,
    size: pack.size,
    publishedBy: userId,
    publishedAt: new Date(),
    submissionId: null,
    dependencies: [],
    riskFlags: [],
  });
  await items.setTag(itemId, "latest", versionId);
  return versionId;
};

const deps = (overrides: Partial<BackfillDeps> = {}): BackfillDeps => ({
  texts: kyselySearchTextRepository(t.db, t.dialect),
  files: (version) => artifactFiles({ storage }, version),
  maxBytes: 64 * 1024,
  log,
  now: Date.now,
  pause: async () => {},
  ...overrides,
});

const rows = async () =>
  (await t.db.selectFrom("search_texts").selectAll().orderBy("version_id").execute()).map(
    (row) => ({
      versionId: row.version_id,
      paths: (JSON.parse(row.files) as { path: string }[]).map((file) => file.path),
      text: JSON.parse(row.files) as { path: string; text: string }[],
      indexed: row.files_indexed,
      skipped: row.files_skipped,
    }),
  );
const events = (name: string) => lines.filter((line) => line.event === name);

describe("the backfill of older versions' text (144)", () => {
  it("gives every version its row from its package, raising the revision, and says so", async () => {
    const a = await released("alpha");
    const b = await released("beta");
    const before = await catalogueRevision(t.db);

    expect(await backfillSearchTexts(deps())).toBe(2);
    const written = await rows();
    expect(written.map((row) => row.versionId)).toEqual([a, b].sort());
    for (const row of written) {
      // What the artifact holds: the manifest with its version, then the body file; no binary.
      expect(row.paths).toEqual(["ronne.yaml", "SKILL.md"]);
      expect(row.text[0]?.text).toContain("version: 1.0.0");
      expect({ indexed: row.indexed, skipped: row.skipped }).toEqual({ indexed: 2, skipped: 1 });
    }
    expect((await catalogueRevision(t.db)).revision).toBeGreaterThan(before.revision);
    expect(events("search.backfill_started")).toEqual([
      { event: "search.backfill_started", fields: { left: 2 } },
    ]);
    expect(events("search.backfill_finished")).toEqual([
      { event: "search.backfill_finished", fields: { done: 2, ms: expect.any(Number) } },
    ]);
    // Nothing left: the next start does nothing, and says nothing.
    lines = [];
    expect(await backfillSearchTexts(deps())).toBe(0);
    expect(lines).toEqual([]);
  });

  it("goes in batches, with a progress line every 20, and leaves rows already written", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) ids.push(await released(`item${i}`));
    // One already has its row, written at publish: left as it is.
    const texts = kyselySearchTextRepository(t.db, t.dialect);
    const own = {
      files: [{ path: "x", text: "own" }],
      filesIndexed: 1,
      filesSkipped: 0,
      truncated: false,
    };
    await texts.put(ids[0] ?? "", own, new Date());
    const batches: number[] = [];
    const counted: SearchTextRepository = {
      ...texts,
      versionsWithoutText: async (limit) => {
        const found = await texts.versionsWithoutText(1);
        if (found.length) batches.push(found.length);
        expect(limit).toBe(BACKFILL_BATCH);
        return found;
      },
    };
    expect(await backfillSearchTexts(deps({ texts: counted }))).toBe(2);
    expect(batches).toEqual([1, 1]);
    expect((await rows()).find((row) => row.versionId === ids[0])?.text).toEqual(own.files);
    expect(events("search.backfill_progress")).toEqual([]);

    // 20 batches make a progress line.
    for (let i = 3; i < 23; i += 1) await released(`item${i}`);
    lines = [];
    expect(await backfillSearchTexts(deps({ texts: counted }))).toBe(20);
    expect(events("search.backfill_progress")).toEqual([
      { event: "search.backfill_progress", fields: { done: 20, left: 0 } },
    ]);
  });

  it("goes on after a restart where it stopped", async () => {
    for (let i = 0; i < 3; i += 1) await released(`item${i}`);
    const texts = kyselySearchTextRepository(t.db, t.dialect);
    let batches = 0;
    // The process stops during its second batch.
    const stopping: SearchTextRepository = {
      ...texts,
      versionsWithoutText: () => texts.versionsWithoutText(2),
      putBatch: async (written, at) => {
        batches += 1;
        if (batches === 2) throw new Error("The process stopped.");
        return texts.putBatch(written, at);
      },
    };
    expect(await backfillSearchTexts(deps({ texts: stopping }))).toBe(2);
    expect(events("search.backfill_failed")).toEqual([
      { event: "search.backfill_failed", fields: { err: expect.any(Error), done: 2 } },
    ]);
    expect(await rows()).toHaveLength(2);

    lines = [];
    expect(await backfillSearchTexts(deps())).toBe(1);
    expect(events("search.backfill_started")[0]?.fields).toEqual({ left: 1 });
    expect(await rows()).toHaveLength(3);
  });

  it("runs on two processes at once with no duplicate and no error", async () => {
    for (let i = 0; i < 7; i += 1) await released(`item${i}`);
    const texts = kyselySearchTextRepository(t.db, t.dialect);
    // Small batches, so both work through the same versions.
    const small: SearchTextRepository = {
      ...texts,
      versionsWithoutText: () => texts.versionsWithoutText(2),
    };
    const pause = () => new Promise<void>((resolve) => setImmediate(resolve));
    const [one, two] = await Promise.all([
      backfillSearchTexts(deps({ texts: small, pause })),
      backfillSearchTexts(deps({ texts: small, pause })),
    ]);
    expect(one + two).toBeGreaterThanOrEqual(7);
    expect(events("search.backfill_failed")).toEqual([]);
    const written = await rows();
    expect(written).toHaveLength(7);
    expect(new Set(written.map((row) => row.versionId)).size).toBe(7);
    for (const row of written) expect(row.paths).toEqual(["ronne.yaml", "SKILL.md"]);
  });

  it("gives a missing or damaged package an empty row and a warning, and goes on", async () => {
    const gone = await released("gone");
    const damaged = await released("damaged");
    const fine = await released("fine");
    await rm(join(storageRoot, "team/gone/1.0.0.tgz"), { force: true });
    await writeFile(join(storageRoot, "team/damaged/1.0.0.tgz"), "not a package");

    expect(await backfillSearchTexts(deps())).toBe(3);
    const byId = new Map((await rows()).map((row) => [row.versionId, row]));
    for (const id of [gone, damaged])
      expect(byId.get(id)).toMatchObject({ paths: [], indexed: 0, skipped: 0 });
    expect(byId.get(fine)?.paths).toEqual(["ronne.yaml", "SKILL.md"]);
    expect(
      events("search.backfill_unreadable")
        .map((line) => line.fields.versionId)
        .sort(),
    ).toEqual([gone, damaged].sort());
    // The warning names the version, never the item.
    expect(JSON.stringify(lines)).not.toContain("damaged/");
  });

  it("keeps the operator's cap", async () => {
    await released("big", `# big\n\n${"word ".repeat(4000)}`);
    await backfillSearchTexts(deps({ maxBytes: 8 * 1024 }));
    const row = await t.db.selectFrom("search_texts").selectAll().executeTakeFirstOrThrow();
    const files = JSON.parse(row.files) as { path: string; text: string }[];
    expect(files.reduce((sum, file) => sum + new TextEncoder().encode(file.text).length, 0)).toBe(
      8 * 1024,
    );
    expect(Boolean(row.truncated)).toBe(true);
  });
});
