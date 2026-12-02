import type { Kysely, Selectable } from "kysely";
import { fromDbDate, toDbDate } from "../../../db/dates";
import { forUpdate, readCommittedTransaction } from "../../../db/locks";
import type { Database, GitRepositoryTable } from "../../../db/schema";
import type { DatabaseDialect } from "../../../db/url";
import { recordAudit } from "../../audit/actions/audit";
import type { GitUse, HostKind, Visibility } from "../models/git-repository";
import type { GitRepositoryRepository, GitRepositoryRow } from "./git-repository-repository";

const toRow = (r: Selectable<GitRepositoryTable>): GitRepositoryRow => ({
  id: r.id,
  name: r.name,
  url: r.url,
  hostKind: r.host_kind as HostKind,
  branch: r.branch,
  use: r.use as GitUse,
  username: r.username,
  tokenEnc: r.token_enc,
  visibility: r.visibility as Visibility,
  visibilityReadAt: fromDbDate(r.visibility_read_at),
  createdBy: r.created_by,
  createdAt: fromDbDate(r.created_at),
  updatedAt: fromDbDate(r.updated_at),
});

/** Git repositories in the database (152). */
export const kyselyGitRepositoryRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
): GitRepositoryRepository => {
  const at = (date: Date) => toDbDate(date, dialect);

  return {
    transaction: (work) =>
      readCommittedTransaction(db, dialect).execute((trx) =>
        work(kyselyGitRepositoryRepository(trx, dialect)),
      ),

    list: async () =>
      (await db.selectFrom("git_repositories").selectAll().orderBy("name").execute()).map(toRow),

    byId: async (id, lock = false) => {
      const query = db.selectFrom("git_repositories").selectAll().where("id", "=", id);
      const row = await (lock ? forUpdate(query, dialect) : query).executeTakeFirst();
      return row ? toRow(row) : null;
    },

    idByName: async (name) =>
      (
        await db
          .selectFrom("git_repositories")
          .select("id")
          .where("name", "=", name)
          .executeTakeFirst()
      )?.id ?? null,

    insert: async (row) => {
      await db
        .insertInto("git_repositories")
        .values({
          id: row.id,
          name: row.name,
          url: row.url,
          host_kind: row.hostKind,
          branch: row.branch,
          use: row.use,
          username: row.username,
          token_enc: row.tokenEnc,
          created_by: row.createdBy,
          created_at: at(row.now),
          updated_at: at(row.now),
        })
        .execute();
    },

    update: async (id, fields, now, resetVisibility = false, forgetListing = false) => {
      if (forgetListing)
        await db.deleteFrom("import_source_listings").where("repository_id", "=", id).execute();
      await db
        .updateTable("git_repositories")
        .set({
          name: fields.name,
          url: fields.url,
          host_kind: fields.hostKind,
          branch: fields.branch,
          use: fields.use,
          username: fields.username,
          token_enc: fields.tokenEnc,
          updated_at: at(now),
          ...(resetVisibility ? { visibility: "unknown", visibility_read_at: null } : {}),
        })
        .where("id", "=", id)
        .execute();
    },

    remove: async (id) => {
      const result = await db
        .deleteFrom("git_repositories")
        .where("id", "=", id)
        .executeTakeFirst();
      return Number(result.numDeletedRows) > 0;
    },

    setVisibility: async (id, visibility, readAt, readFor) => {
      await db
        .updateTable("git_repositories")
        .set({ visibility, visibility_read_at: at(readAt) })
        .where("id", "=", id)
        .where("url", "=", readFor.url)
        .where("host_kind", "=", readFor.hostKind)
        .execute();
    },

    tokens: async () =>
      (
        await db
          .selectFrom("git_repositories")
          .select(["id", "url", "token_enc"])
          .where("token_enc", "is not", null)
          .execute()
      ).map((r) => ({ id: r.id, url: r.url, tokenEnc: r.token_enc as string })),

    replaceToken: async (id, from, to) => {
      const result = await db
        .updateTable("git_repositories")
        .set({ token_enc: to })
        .where("id", "=", id)
        .where("token_enc", "=", from)
        .executeTakeFirst();
      return Number(result.numUpdatedRows) > 0;
    },

    recordAudit: async (event, now) => {
      await recordAudit(db, dialect, event, now);
    },
  };
};
