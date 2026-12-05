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
 * Verified email changes (feature 197): `email_changes`, the one open change of an account
 * (`user_id` unique: a new request replaces it). Its code is one of 190's `email_codes`, purpose
 * `email_change`, subject the change's `id`. A change to an address that is already taken gets a
 * row too, but no working code, so the page looks the same either way. A deleted user takes the row
 * (cascade); erasure (103) deletes it, the purge (102) a day after it expires.
 */
export const emailChanges: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .createTable("email_changes")
      .ifNotExists()
      .addColumn("id", t.id(), (c) => c.primaryKey())
      .addColumn("user_id", t.id(), (c) => c.notNull().unique())
      .addForeignKeyConstraint("email_changes_user_id_fk", ["user_id"], "user", ["id"], (fk) =>
        fk.onDelete("cascade"),
      )
      .addColumn("new_email", t.string(254), (c) => c.notNull())
      .addColumn("created_at", t.timestamp(), (c) => c.notNull())
      .addColumn("expires_at", t.timestamp(), (c) => c.notNull())
      .$call(tableDefaults(dialect))
      .execute();
    // The purge (102).
    const name = "email_changes_expires_idx";
    if (dialect !== "mysql" || !(await mysqlHasIndex(db, "email_changes", name)))
      await db.schema
        .createIndex(name)
        .$call((index) => (dialect === "mysql" ? index : index.ifNotExists()))
        .on("email_changes")
        .columns(["expires_at"])
        .execute();
  },
});
