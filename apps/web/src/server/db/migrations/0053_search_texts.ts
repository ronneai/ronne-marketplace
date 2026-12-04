import type { Kysely } from "kysely";
import { columnTypes, tableDefaults } from "../column-types";
import type { DatabaseDialect } from "../url";
import type { AppMigration } from "./types";

/**
 * The text of each version's files for search (feature 144): one row per version, written at publish
 * in the release's transaction and backfilled from the artifacts for older versions, so the search
 * index is built from the database on every process, never from the artifacts. `files` is a JSON
 * list of `{ path, text }`, the valid UTF-8 files without NUL bytes in path order, `ronne.yaml` and
 * the body file first, at most the cap in all (JSON, not `path\0text` blocks: PostgreSQL's `text`
 * refuses NUL). `files_indexed` and `files_skipped` count what went in and what didn't (binaries,
 * past the cap); `truncated` says a file was cut at the cap. Deleting a version deletes its row.
 */
export const searchTexts: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .createTable("search_texts")
      .ifNotExists()
      .addColumn("version_id", t.id(), (c) => c.primaryKey())
      .addForeignKeyConstraint(
        "search_texts_version_fk",
        ["version_id"],
        "item_versions",
        ["id"],
        (fk) => fk.onDelete("cascade"),
      )
      // Up to 512 KiB of text, more once escaped as JSON: past MySQL's 64 KB `text`.
      .addColumn("files", t.longText(), (c) => c.notNull())
      .addColumn("files_indexed", "integer", (c) => c.notNull())
      .addColumn("files_skipped", "integer", (c) => c.notNull())
      .addColumn("truncated", t.boolean(), (c) => c.notNull())
      .addColumn("created_at", t.timestamp(), (c) => c.notNull())
      .$call(tableDefaults(dialect))
      .execute();
  },
});
