import type { Kysely } from "kysely";
import { columnTypes, tableDefaults } from "../column-types";
import type { DatabaseDialect } from "../url";
import type { AppMigration } from "./types";

/**
 * Git repositories (feature 152): the ones root links in Admin › Settings, for 153 to push the
 * plugin marketplaces to and 154 to import from. `url` is stored as checked (`server/net/endpoint`),
 * never as typed. `token_enc` is the write-only token, sealed and bound to the row's id and the
 * URL's origin (`domains/git/models/git-token.ts`); null for none. `visibility` is what the host
 * last said (`private`, `internal`, `public` or `unknown`), with when it was read. A user who is
 * deleted leaves the repositories they added (`created_by` set to null), as identity providers do.
 */
export const gitRepositories: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .createTable("git_repositories")
      .ifNotExists()
      .addColumn("id", t.id(), (c) => c.primaryKey())
      .addColumn("name", t.string(40), (c) => c.notNull().unique())
      .addColumn("url", t.string(2048), (c) => c.notNull())
      // `github`, `gitlab`, `bitbucket`, `azure-devops` or `other`.
      .addColumn("host_kind", t.string(16), (c) => c.notNull())
      .addColumn("branch", t.string(255), (c) => c.notNull())
      // `push`, `read` or `both`.
      .addColumn("use", t.string(8), (c) => c.notNull())
      .addColumn("username", t.string(255))
      .addColumn("token_enc", t.text())
      .addColumn("visibility", t.string(16), (c) => c.notNull().defaultTo("unknown"))
      .addColumn("visibility_read_at", t.timestamp())
      .addColumn("created_by", t.id())
      .addForeignKeyConstraint(
        "git_repositories_created_by_fk",
        ["created_by"],
        "user",
        ["id"],
        (fk) => fk.onDelete("set null"),
      )
      .addColumn("created_at", t.timestamp(), (c) => c.notNull())
      .addColumn("updated_at", t.timestamp(), (c) => c.notNull())
      .$call(tableDefaults(dialect))
      .execute();
  },
});
