import type { Kysely } from "kysely";
import { columnTypes, tableDefaults } from "../column-types";
import type { DatabaseDialect } from "../url";
import type { AppMigration } from "./types";

/**
 * The last listing of each import source (feature 201): one row per git repository root linked with
 * the `read` use (152), so a source's page shows what it holds without fetching it again. `items` is
 * a JSON list of the items read (type, name, path, licence, its file's sha256, what its match set
 * aside); whether each can be imported is worked out when the page is shown, never stored.
 * `source_commit` and `read_at` are the last read that worked, null until one has; `last_error` and
 * `last_error_at` the last that failed, cleared by the next that works. Deleting the repository
 * deletes its listing; changing its URL, host kind or branch deletes it too (152's update). A person
 * who is deleted leaves the listings they read (`read_by` set to null), as git repositories do.
 */
export const importSourceListings: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .createTable("import_source_listings")
      .ifNotExists()
      .addColumn("repository_id", t.id(), (c) => c.primaryKey())
      .addForeignKeyConstraint(
        "import_source_listings_repository_fk",
        ["repository_id"],
        "git_repositories",
        ["id"],
        (fk) => fk.onDelete("cascade"),
      )
      // `commit` is a reserved word in MySQL.
      .addColumn("source_commit", t.string(64))
      .addColumn("read_at", t.timestamp())
      .addColumn("read_by", t.id())
      .addForeignKeyConstraint(
        "import_source_listings_read_by_fk",
        ["read_by"],
        "user",
        ["id"],
        (fk) => fk.onDelete("set null"),
      )
      // Thousands of items are more than MySQL's 64 KB `text`.
      .addColumn("items", t.longText())
      .addColumn("last_error", t.string(64))
      .addColumn("last_error_at", t.timestamp())
      .$call(tableDefaults(dialect))
      .execute();
  },
});
