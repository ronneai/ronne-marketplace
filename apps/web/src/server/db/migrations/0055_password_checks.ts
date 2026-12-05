import { type Kysely, sql } from "kysely";
import { columnTypes, tableDefaults } from "../column-types";
import type { DatabaseDialect } from "../url";
import type { AppMigration } from "./types";

/** Whether the column exists yet (MySQL commits each DDL statement, so a failed run is rerun). */
const hasColumn = async (db: Kysely<unknown>, dialect: string, table: string, name: string) => {
  if (dialect === "sqlite") {
    const { rows } = await sql<{
      name: string;
    }>`select name from pragma_table_info(${table})`.execute(db);
    return rows.some((r) => r.name === name);
  }
  const { rows } = await sql`select 1 from information_schema.columns
    where table_name = ${table} and column_name = ${name}
    and table_schema = ${dialect === "postgres" ? sql`current_schema()` : sql`database()`}`.execute(
    db,
  );
  return rows.length > 0;
};

/**
 * The breached-password check (feature 196):
 * - `password_checks`: when Have I Been Pwned last cleared an account's password, so the range
 *   check runs at most once a day per account at sign-in. A deleted user takes its row (cascade);
 *   a password change and erasure delete it. No password, hash or prefix is kept.
 * - `user.password_change_reason`: why 128's hold asks for a new password, `root` (root asked) or
 *   `breached` (the blocklist found the password at sign-in); null on every hold made before.
 * The setting keeps its default in code (off), so no setting row is written here.
 */
export const passwordChecks: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .createTable("password_checks")
      .ifNotExists()
      .addColumn("user_id", t.id(), (c) => c.primaryKey())
      .addForeignKeyConstraint("password_checks_user_id_fk", ["user_id"], "user", ["id"], (fk) =>
        fk.onDelete("cascade"),
      )
      .addColumn("checked_at", t.timestamp(), (c) => c.notNull())
      .$call(tableDefaults(dialect))
      .execute();
    if (!(await hasColumn(db, dialect, "user", "password_change_reason")))
      await db.schema
        .alterTable("user")
        .addColumn("password_change_reason", t.string(16))
        .execute();
  },
});
