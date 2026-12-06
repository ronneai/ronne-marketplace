import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../dates";
import { migrateToLatest } from "../migrate";
import { createTestDb, type TestDb } from "../testing/test-db";
import { emailCodePauses } from "./0057_email_code_pauses";

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

const INDEX = "email_code_pauses_expires_idx";

const pause = (id: string) =>
  t.db
    .insertInto("email_code_pauses")
    .values({ id, wrong_times: "[]", expires_at: toDbDate(new Date(), t.dialect) })
    .execute();

/** The table's index names, as each database lists them. */
const indexes = async (): Promise<string[]> => {
  const query =
    t.dialect === "sqlite"
      ? sql<{ name: string }>`select name from sqlite_master
          where type = 'index' and tbl_name = 'email_code_pauses'`
      : t.dialect === "postgres"
        ? sql<{ name: string }>`select indexname as name from pg_indexes
            where tablename = 'email_code_pauses'`
        : sql<{
            name: string;
          }>`select distinct index_name as name from information_schema.statistics
            where table_schema = database() and table_name = 'email_code_pauses'`;
  return (await query.execute(t.db)).rows.map((r) => r.name);
};

describe("0057_email_code_pauses", () => {
  it("holds one row per address HMAC, 64 characters", async () => {
    const hmac = "f".repeat(64);
    await pause(hmac);
    await expect(pause(hmac)).rejects.toThrow();
    expect(await t.db.selectFrom("email_code_pauses").select("id").execute()).toEqual([
      { id: hmac },
    ]);
  });

  it("has the purge's index, and runs again after a run that stopped before it", async () => {
    expect(await indexes()).toContain(INDEX);
    const migration = emailCodePauses(t.dialect);
    await migration.up(t.db as never);
    await sql`drop index ${sql.raw(INDEX)}${sql.raw(t.dialect === "mysql" ? " on email_code_pauses" : "")}`.execute(
      t.db,
    );
    expect(await indexes()).not.toContain(INDEX);
    await migration.up(t.db as never);
    expect(await indexes()).toContain(INDEX);
  });

  it("has nothing left to apply", async () => {
    expect(await migrateToLatest(t.db, t.dialect)).toEqual([]);
  });
});
