import { type Kysely, sql } from "kysely";
import { columnTypes, tableDefaults } from "../column-types";
import type { DatabaseDialect } from "../url";
import type { AppMigration } from "./types";

/** Whether the index exists yet (MySQL commits each DDL statement, so a failed run is rerun). */
const mysqlHasIndex = async (db: Kysely<unknown>, table: string, name: string) => {
  const result = await sql`select 1 from information_schema.statistics
    where table_schema = database() and table_name = ${table} and index_name = ${name}`.execute(db);
  return result.rows.length > 0;
};

/**
 * The wrong codes typed for one address at sign-up and email change (feature 209): one row per
 * address, its `id` the address's HMAC as `email_codes` keeps it (190), never the address. `wrong_times`
 * holds the times of its wrong codes in the past two days, as JSON; 20 within 24 hours pause codes
 * to the address for 24 hours. The row is what every guess for the address locks, so guesses at
 * once are counted one after another. `expires_at` is two days after the latest: the purge (102)
 * deletes the row a day after that.
 */
export const emailCodePauses: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .createTable("email_code_pauses")
      .ifNotExists()
      .addColumn("id", t.string(64), (c) => c.primaryKey())
      .addColumn("wrong_times", t.json(), (c) => c.notNull())
      .addColumn("expires_at", t.timestamp(), (c) => c.notNull())
      .$call(tableDefaults(dialect))
      .execute();
    // The purge (102).
    const name = "email_code_pauses_expires_idx";
    if (dialect !== "mysql" || !(await mysqlHasIndex(db, "email_code_pauses", name)))
      await db.schema
        .createIndex(name)
        .$call((index) => (dialect === "mysql" ? index : index.ifNotExists()))
        .on("email_code_pauses")
        .columns(["expires_at"])
        .execute();
  },
});
