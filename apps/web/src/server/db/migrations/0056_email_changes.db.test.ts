import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { seedUser } from "../../domains/shelves/repositories/test-seed";
import { toDbDate } from "../dates";
import { migrateToLatest } from "../migrate";
import { createTestDb, type TestDb } from "../testing/test-db";
import { emailChanges } from "./0056_email_changes";

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

const change = (id: string, userId: string) => {
  const at = toDbDate(new Date(), t.dialect);
  return t.db
    .insertInto("email_changes")
    .values({ id, user_id: userId, new_email: "new@example.com", created_at: at, expires_at: at })
    .execute();
};

const INDEX = "email_changes_expires_idx";

/** The table's index names, as each database lists them. */
const indexes = async (): Promise<string[]> => {
  const query =
    t.dialect === "sqlite"
      ? sql<{ name: string }>`select name from sqlite_master
          where type = 'index' and tbl_name = 'email_changes'`
      : t.dialect === "postgres"
        ? sql<{ name: string }>`select indexname as name from pg_indexes
            where tablename = 'email_changes'`
        : sql<{
            name: string;
          }>`select distinct index_name as name from information_schema.statistics
            where table_schema = database() and table_name = 'email_changes'`;
  return (await query.execute(t.db)).rows.map((r) => r.name);
};

describe("0056_email_changes", () => {
  it("holds one open change per account", async () => {
    const u = await seedUser(t);
    await change("c1", u);
    await expect(change("c2", u)).rejects.toThrow();
    expect(await t.db.selectFrom("email_changes").select("id").execute()).toEqual([{ id: "c1" }]);
  });

  it("goes with the account (cascade), and needs a real one", async () => {
    const u = await seedUser(t);
    await change("c1", u);
    await t.db.deleteFrom("user").where("id", "=", u).execute();
    expect(await t.db.selectFrom("email_changes").selectAll().execute()).toEqual([]);
    await expect(change("c2", "nobody")).rejects.toThrow();
  });

  it("has the purge's index, and runs again after a run that stopped before it", async () => {
    expect(await indexes()).toContain(INDEX);
    const migration = emailChanges(t.dialect);
    // A full run again changes nothing.
    await migration.up(t.db as never);
    // MySQL commits each DDL statement: a run that stopped after the table is run again.
    await sql`drop index ${sql.raw(INDEX)}${sql.raw(t.dialect === "mysql" ? " on email_changes" : "")}`.execute(
      t.db,
    );
    expect(await indexes()).not.toContain(INDEX);
    await migration.up(t.db as never);
    expect(await indexes()).toContain(INDEX);
  });

  it("keeps a 254-character address whole", async () => {
    const u = await seedUser(t);
    const email = `${"a".repeat(64)}@${"b".repeat(185)}.com`;
    const at = toDbDate(new Date(), t.dialect);
    await t.db
      .insertInto("email_changes")
      .values({ id: "c1", user_id: u, new_email: email, created_at: at, expires_at: at })
      .execute();
    const row = await t.db
      .selectFrom("email_changes")
      .select("new_email")
      .executeTakeFirstOrThrow();
    expect(row.new_email).toBe(email);
  });

  it("has nothing left to apply", async () => {
    expect(await migrateToLatest(t.db, t.dialect)).toEqual([]);
  });
});
