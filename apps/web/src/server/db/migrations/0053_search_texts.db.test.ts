import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { seedReleasedItem, seedUser } from "../../domains/shelves/repositories/test-seed";
import { toDbBoolean, toDbDate } from "../dates";
import { foreignKeys } from "../testing/foreign-keys";
import { createTestDb, type TestDb } from "../testing/test-db";
import { GLOBAL_WORKSPACE_ID } from "./0019_workspaces";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let versionId: string;
beforeEach(async () => {
  t = await createTestDb();
  const userId = await seedUser(t);
  await t.db
    .insertInto("scopes")
    .values({
      id: "01KSEARCHTEXTSSCOPE0000000",
      name: "team",
      description: "A team.",
      created_by: null,
      created_at: toDbDate(new Date(), t.dialect),
      workspace_id: GLOBAL_WORKSPACE_ID,
    })
    .execute();
  ({ versionId } = await seedReleasedItem(t, "team", "fmt", userId));
});
afterEach(() => t.cleanup());

// 512 KiB of text, the highest cap, with characters JSON escapes: past MySQL's 64 KB `text`.
const big = `${'é"\\\n'.repeat(32 * 1024)}${"a".repeat(512 * 1024 - 4 * 32 * 1024)}`;

const row = () => ({
  version_id: versionId,
  files: JSON.stringify([
    { path: "ronne.yaml", text: "name: fmt\n" },
    { path: "SKILL.md", text: big },
  ]),
  files_indexed: 2,
  files_skipped: 1,
  truncated: toDbBoolean(true, t.dialect),
  created_at: toDbDate(new Date("2026-12-03T12:00:00.000Z"), t.dialect),
});

describe("0053_search_texts", () => {
  it("keeps a version's text, a long one, read back as written", async () => {
    const written = row();
    await t.db.insertInto("search_texts").values(written).execute();
    const read = await t.db.selectFrom("search_texts").selectAll().executeTakeFirstOrThrow();
    expect(read.files).toBe(written.files);
    expect(JSON.parse(read.files)[1].text).toBe(big);
    expect({
      files_indexed: read.files_indexed,
      files_skipped: read.files_skipped,
      truncated: Boolean(read.truncated),
    }).toEqual({ files_indexed: 2, files_skipped: 1, truncated: true });
  });

  it("keeps the cap's worst case: 512 KiB that JSON escapes six times over (witness)", async () => {
    const control = "\u0001".repeat(512 * 1024);
    const files = JSON.stringify([{ path: "ctl.txt", text: control }]);
    expect(files.length).toBeGreaterThan(3 * 1024 * 1024);
    await t.db
      .insertInto("search_texts")
      .values({ ...row(), files })
      .execute();
    const read = await t.db.selectFrom("search_texts").select("files").executeTakeFirstOrThrow();
    expect(JSON.parse(read.files)[0].text).toBe(control);
  });

  it("allows one row per version, and none for a version that doesn't exist", async () => {
    await t.db.insertInto("search_texts").values(row()).execute();
    await expect(t.db.insertInto("search_texts").values(row()).execute()).rejects.toThrow();
    await expect(
      t.db
        .insertInto("search_texts")
        .values({ ...row(), version_id: "01KNOSUCHVERSION0000000000" })
        .execute(),
    ).rejects.toThrow();
  });

  it("refuses a row without its text or counts", async () => {
    const { files: _files, ...withoutFiles } = row();
    await expect(
      t.db
        .insertInto("search_texts")
        .values(withoutFiles as never)
        .execute(),
    ).rejects.toThrow();
  });

  it("goes with its version", async () => {
    expect(await foreignKeys(t.db, t.dialect, ["search_texts"])).toEqual([
      { table: "search_texts", references: "item_versions", onDelete: "CASCADE" },
    ]);
    await t.db.insertInto("search_texts").values(row()).execute();
    await t.db.deleteFrom("dist_tags").execute();
    await t.db.deleteFrom("item_versions").where("id", "=", versionId).execute();
    expect(await t.db.selectFrom("search_texts").select("version_id").execute()).toEqual([]);
  });
});
