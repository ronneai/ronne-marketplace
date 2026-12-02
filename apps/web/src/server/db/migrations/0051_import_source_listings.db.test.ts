import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../dates";
import { newId } from "../ids";
import { foreignKeys } from "../testing/foreign-keys";
import { createTestDb, type TestDb } from "../testing/test-db";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let userId: string;
let repositoryId: string;
beforeEach(async () => {
  t = await createTestDb();
  userId = newId();
  await t.db
    .insertInto("user")
    .values({
      id: userId,
      name: "Root",
      email: `${userId.toLowerCase()}@acme.example`,
      email_verified: 1,
      image: null,
      created_at: now(),
      updated_at: now(),
      disabled_at: null,
    })
    .execute();
  repositoryId = newId();
  await t.db
    .insertInto("git_repositories")
    .values({
      id: repositoryId,
      name: "skills",
      url: "https://github.com/acme/skills.git",
      host_kind: "github",
      branch: "main",
      use: "read",
      username: null,
      token_enc: null,
      created_by: userId,
      created_at: now(),
      updated_at: now(),
    })
    .execute();
});
afterEach(() => t.cleanup());

const now = () => toDbDate(new Date("2026-12-02T12:00:00.000Z"), t.dialect);

const row = () => ({
  repository_id: repositoryId,
  source_commit: "3f2a9c1e0b6d4a7f8c9e1d2b3a4f5e6d7c8b9a0f",
  read_at: now(),
  read_by: userId,
  // Several thousand items: more than MySQL's 64 KB `text`.
  items: JSON.stringify(
    Array.from({ length: 3000 }, (_, i) => ({ key: `skill:skills/s${i}`, name: `s${i}` })),
  ),
  last_error: "refused",
  last_error_at: now(),
});

describe("0051_import_source_listings", () => {
  it("keeps a listing, a long one, every field read back as written", async () => {
    const written = row();
    await t.db.insertInto("import_source_listings").values(written).execute();
    const read = await t.db
      .selectFrom("import_source_listings")
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(read.items).toBe(written.items);
    expect({ ...read, read_at: null, last_error_at: null }).toEqual({
      ...written,
      read_at: null,
      last_error_at: null,
    });
  });

  it("allows one listing per repository", async () => {
    await t.db.insertInto("import_source_listings").values(row()).execute();
    await expect(
      t.db.insertInto("import_source_listings").values(row()).execute(),
    ).rejects.toThrow();
  });

  it("goes with its repository, and outlives the person who read it", async () => {
    const keys = await foreignKeys(t.db, t.dialect, ["import_source_listings"]);
    expect(keys.sort((a, b) => a.references.localeCompare(b.references))).toEqual([
      { table: "import_source_listings", references: "git_repositories", onDelete: "CASCADE" },
      { table: "import_source_listings", references: "user", onDelete: "SET NULL" },
    ]);
    await t.db.insertInto("import_source_listings").values(row()).execute();
    await t.db.updateTable("git_repositories").set({ created_by: null }).execute();
    await t.db.deleteFrom("user").where("id", "=", userId).execute();
    expect(await t.db.selectFrom("import_source_listings").select("read_by").execute()).toEqual([
      { read_by: null },
    ]);
    await t.db.deleteFrom("git_repositories").where("id", "=", repositoryId).execute();
    expect(await t.db.selectFrom("import_source_listings").select("read_by").execute()).toEqual([]);
  });
});
