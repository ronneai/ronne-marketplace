import { type Kysely, sql } from "kysely";
import { columnTypes, tableDefaults } from "../column-types";
import { toDbDate } from "../dates";
import type { DatabaseDialect } from "../url";
import type { AppMigration } from "./types";

/**
 * The shared search index's state (feature 205): one row, `id` = 1. An external engine's index is
 * shared by every process, so one process updates it at a time: the one named in `holder` until
 * `lease_expires_at`, taken and renewed in a write transaction. `engine`, `index_name` and `revision`
 * say what the external index holds (the catalogue revision indexed last, null before the first
 * build); `last_error_kind` and `last_error_at` the last failure, its kind only, never a response.
 * The built-in engine keeps its index per process (142) and doesn't use this row's lease.
 */
export const searchState: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .createTable("search_state")
      .ifNotExists()
      .addColumn("id", "integer", (c) => c.primaryKey())
      .addColumn("engine", t.string(16), (c) => c.notNull())
      .addColumn("index_name", t.string(255))
      .addColumn("revision", "integer")
      .addColumn("holder", t.string(64))
      .addColumn("lease_expires_at", t.timestamp())
      .addColumn("last_error_kind", t.string(32))
      .addColumn("last_error_at", t.timestamp())
      .addColumn("updated_at", t.timestamp(), (c) => c.notNull())
      .$call(tableDefaults(dialect))
      .execute();
    // Skipped when the row is there: on MySQL the table outlives a failure before the migration is
    // recorded (its DDL commits at once), and the migration then runs again (witness, task 3).
    const existing = await db
      .selectFrom("search_state" as never)
      .select(sql`id`.as("id"))
      .where(sql`id`, "=", 1)
      .executeTakeFirst();
    if (existing) return;
    await db
      .insertInto("search_state" as never)
      .values({ id: 1, engine: "builtin", updated_at: toDbDate(new Date(), dialect) } as never)
      .execute();
  },
});
