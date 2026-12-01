import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../dates";
import { newId } from "../ids";
import { createTestDb, type TestDb } from "../testing/test-db";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

const now = () => toDbDate(new Date("2026-11-30T12:00:00.000Z"), t.dialect);

const insertUser = async () => {
  const id = newId();
  await t.db
    .insertInto("user")
    .values({
      id,
      name: "Root",
      email: `${id.toLowerCase()}@acme.example`,
      email_verified: 1,
      image: null,
      created_at: now(),
      updated_at: now(),
      disabled_at: null,
    })
    .execute();
  return id;
};

const repository = (name: string, createdBy: string | null) => ({
  id: newId(),
  name,
  url: "https://github.com/acme/plugins.git",
  host_kind: "github",
  branch: "main",
  use: "push",
  username: null,
  token_enc: null,
  created_by: createdBy,
  created_at: now(),
  updated_at: now(),
});

describe("0049_git_repositories (152)", () => {
  it("keeps a repository, its visibility unknown until read", async () => {
    const row = repository("plugins", await insertUser());
    await t.db.insertInto("git_repositories").values(row).execute();
    const read = await t.db.selectFrom("git_repositories").selectAll().executeTakeFirstOrThrow();
    expect(read).toMatchObject({
      name: "plugins",
      use: "push",
      token_enc: null,
      visibility: "unknown",
      visibility_read_at: null,
    });
  });

  it("refuses two repositories with one name", async () => {
    await t.db.insertInto("git_repositories").values(repository("plugins", null)).execute();
    await expect(
      t.db.insertInto("git_repositories").values(repository("plugins", null)).execute(),
    ).rejects.toThrow();
  });

  it("keeps a repository when the root who added it is deleted", async () => {
    const userId = await insertUser();
    await t.db.insertInto("git_repositories").values(repository("plugins", userId)).execute();
    await t.db.deleteFrom("user").where("id", "=", userId).execute();
    const read = await t.db.selectFrom("git_repositories").selectAll().execute();
    expect(read).toHaveLength(1);
    expect(read[0]?.created_by).toBeNull();
  });

  it("refuses a creator who isn't a user", async () => {
    await expect(
      t.db.insertInto("git_repositories").values(repository("plugins", "no-such-user")).execute(),
    ).rejects.toThrow();
  });
});
