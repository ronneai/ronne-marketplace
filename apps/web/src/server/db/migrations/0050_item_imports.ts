import { type Kysely, sql } from "kysely";
import { columnTypes, tableDefaults } from "../column-types";
import type { DatabaseDialect } from "../url";
import type { AppMigration } from "./types";

const mysqlHasIndex = async (db: Kysely<unknown>, name: string) => {
  const result = await sql<{ n: number }>`
    select count(*) as n from information_schema.statistics
    where table_schema = database() and table_name = 'item_imports' and index_name = ${name}
  `.execute(db);
  return Number(result.rows[0]?.n ?? 0) > 0;
};

/**
 * Where an imported draft came from (feature 154): one row per draft, kept on the version it is
 * released as (`version_id`). The source is the repository's URL as checked (never a token), the
 * path in it, the ref asked for and the commit read (`source_commit`). `license` is the SPDX expression the draft
 * records, with the licence file's sha256 and what its match set aside (`license_set_aside`, a JSON
 * list, decision 8); for an item without a licence on root's list, root's permission note
 * (`permission_*`, decision 3), its proof a stored file's key, and its withdrawal. `push_allowed_at`
 * is root's separate choice to push such an item to git repositories (153). A draft that is deleted
 * takes its row with it; a person who is deleted leaves the rows they made (set to null), as git
 * repositories do; a version that is deleted (never, once released) clears `version_id`.
 */
export const itemImports: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .createTable("item_imports")
      .ifNotExists()
      .addColumn("id", t.id(), (c) => c.primaryKey())
      .addColumn("submission_id", t.id(), (c) => c.notNull().unique())
      .addForeignKeyConstraint(
        "item_imports_submission_fk",
        ["submission_id"],
        "submissions",
        ["id"],
        (fk) => fk.onDelete("cascade"),
      )
      .addColumn("version_id", t.id())
      .addForeignKeyConstraint(
        "item_imports_version_fk",
        ["version_id"],
        "item_versions",
        ["id"],
        (fk) => fk.onDelete("set null"),
      )
      .addColumn("source_url", t.string(2048), (c) => c.notNull())
      .addColumn("source_path", t.string(1024), (c) => c.notNull())
      .addColumn("ref", t.string(255))
      // `commit` is a reserved word in MySQL.
      .addColumn("source_commit", t.string(64), (c) => c.notNull())
      .addColumn("license", t.string(500))
      .addColumn("license_sha256", t.string(64))
      .addColumn("license_set_aside", t.text())
      .addColumn("imported_by", t.id())
      .addForeignKeyConstraint(
        "item_imports_imported_by_fk",
        ["imported_by"],
        "user",
        ["id"],
        (fk) => fk.onDelete("set null"),
      )
      .addColumn("imported_at", t.timestamp(), (c) => c.notNull())
      .addColumn("permission_from", t.string(255))
      // `email`, `agreement` or `statement`.
      .addColumn("permission_how", t.string(16))
      .addColumn("permission_text", t.text())
      .addColumn("permission_url", t.string(2048))
      .addColumn("permission_file_key", t.string(255))
      .addColumn("permission_by", t.id())
      .addForeignKeyConstraint(
        "item_imports_permission_by_fk",
        ["permission_by"],
        "user",
        ["id"],
        (fk) => fk.onDelete("set null"),
      )
      .addColumn("permission_at", t.timestamp())
      .addColumn("permission_withdrawn_at", t.timestamp())
      .addColumn("push_allowed_at", t.timestamp())
      .$call(tableDefaults(dialect))
      .execute();
    // The provenance of a released version. (155 follows a repository's imports upstream: it adds
    // its own index then, as the URL and path together are too long for one in MySQL.)
    for (const [name, columns] of [["item_imports_version_idx", ["version_id"]]] as const)
      if (dialect !== "mysql" || !(await mysqlHasIndex(db, name)))
        await db.schema
          .createIndex(name)
          .$call((index) => (dialect === "mysql" ? index : index.ifNotExists()))
          .on("item_imports")
          .columns([...columns])
          .execute();
  },
});
