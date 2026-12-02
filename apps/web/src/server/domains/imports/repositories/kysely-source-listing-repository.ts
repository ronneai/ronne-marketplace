import type { Kysely, Selectable } from "kysely";
import { fromDbDate, toDbDate } from "../../../db/dates";
import { decodeJson, encodeJson } from "../../../db/json";
import { forUpdate, writeTransaction } from "../../../db/locks";
import type { Database, ImportSourceListingTable } from "../../../db/schema";
import { upsert } from "../../../db/upsert";
import type { DatabaseDialect } from "../../../db/url";
import {
  type ListedItem,
  type ReadFor,
  SOURCE_READ_ERRORS,
  type SourceListing,
  type SourceReadError,
} from "../models/source-listing";
import type { SourceImport, SourceListingRepository } from "./source-listing-repository";

const toListing = (r: Selectable<ImportSourceListingTable>): SourceListing => ({
  repositoryId: r.repository_id,
  commit: r.source_commit,
  readAt: fromDbDate(r.read_at),
  readBy: r.read_by,
  items: decodeJson<ListedItem[]>(r.items),
  // A code this version doesn't know (written by a later one) reads as none.
  lastError: SOURCE_READ_ERRORS.includes(r.last_error as SourceReadError)
    ? (r.last_error as SourceReadError)
    : null,
  lastErrorAt: fromDbDate(r.last_error_at),
});

/** Import sources' listings in the database (201). */
export const kyselySourceListingRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
): SourceListingRepository => {
  const at = (date: Date) => toDbDate(date, dialect);

  /**
   * Runs `write` only while the repository is still the one read, and still read from: the row
   * locked, so an edit or a delete waits for the write, or the write sees what they did.
   */
  const whileStill = (
    repositoryId: string,
    readFor: ReadFor,
    write: (trx: Kysely<Database>) => Promise<void>,
  ): Promise<boolean> =>
    writeTransaction(db, dialect, async (trx) => {
      const row = await forUpdate(
        trx
          .selectFrom("git_repositories")
          .select(["url", "host_kind", "branch", "use"])
          .where("id", "=", repositoryId),
        dialect,
      ).executeTakeFirst();
      // Compared here too: MySQL's collation would match a URL or branch that differs in case.
      if (
        !row ||
        row.url !== readFor.url ||
        row.host_kind !== readFor.hostKind ||
        row.branch !== readFor.branch ||
        // A repository no longer read from isn't a source: its listing went with the Read use.
        (row.use !== "read" && row.use !== "both")
      )
        return false;
      await write(trx);
      return true;
    });

  return {
    byRepository: async (repositoryId) => {
      const row = await db
        .selectFrom("import_source_listings")
        .selectAll()
        .where("repository_id", "=", repositoryId)
        .executeTakeFirst();
      return row ? toListing(row) : null;
    },

    all: async () =>
      (await db.selectFrom("import_source_listings").selectAll().execute()).map(toListing),

    importsFrom: async (urls) => {
      if (urls.length === 0) return [];
      const rows = await db
        .selectFrom("item_imports")
        .innerJoin("submissions", "submissions.id", "item_imports.submission_id")
        .innerJoin("scopes", "scopes.id", "submissions.scope_id")
        .innerJoin("workspaces", "workspaces.id", "scopes.workspace_id")
        .leftJoin("item_versions", "item_versions.submission_id", "submissions.id")
        .leftJoin("items", "items.id", "item_versions.item_id")
        .leftJoin("scopes as item_scopes", "item_scopes.id", "items.scope_id")
        .leftJoin("workspaces as item_workspaces", "item_workspaces.id", "item_scopes.workspace_id")
        .select([
          "item_imports.submission_id",
          "item_imports.source_url",
          "item_imports.source_path",
          "item_imports.ref",
          "item_imports.source_commit",
          "item_imports.source_fingerprint",
          "item_imports.imported_at",
          "submissions.author_id",
          "submissions.status",
          "submissions.name",
          "scopes.name as scope",
          "scopes.workspace_id",
          "workspaces.name as workspace",
          "items.name as item_name",
          "item_scopes.name as item_scope",
          "item_workspaces.name as item_workspace",
        ])
        .where("item_imports.source_url", "in", [...urls])
        .orderBy("item_imports.imported_at", "desc")
        .orderBy("item_imports.submission_id")
        .execute();
      const wanted = new Set(urls);
      const seen = new Set<string>();
      const imports: SourceImport[] = [];
      for (const row of rows) {
        // One per draft (a proposal's versions share it), and the URL exactly as asked.
        if (!wanted.has(row.source_url) || seen.has(row.submission_id)) continue;
        seen.add(row.submission_id);
        imports.push({
          submissionId: row.submission_id,
          authorId: row.author_id,
          status: row.status,
          workspaceId: row.workspace_id,
          workspace: row.workspace,
          scope: row.scope,
          name: row.name,
          sourceUrl: row.source_url,
          sourcePath: row.source_path,
          ref: row.ref,
          commit: row.source_commit,
          fingerprint: row.source_fingerprint,
          importedAt: fromDbDate(row.imported_at),
          item:
            row.item_name && row.item_scope && row.item_workspace
              ? { workspace: row.item_workspace, scope: row.item_scope, name: row.item_name }
              : null,
        });
      }
      return imports;
    },

    saveRead: (repositoryId, read, readFor) =>
      whileStill(repositoryId, readFor, async (trx) => {
        await upsert(
          trx,
          dialect,
          "import_source_listings",
          {
            repository_id: repositoryId,
            source_commit: read.commit,
            read_at: at(read.at),
            read_by: read.readBy,
            items: encodeJson(read.items),
            last_error: null,
            last_error_at: null,
          },
          ["repository_id"],
          ["source_commit", "read_at", "read_by", "items", "last_error", "last_error_at"],
        ).execute();
      }),

    saveError: (repositoryId, error, when, readFor) =>
      whileStill(repositoryId, readFor, async (trx) => {
        await upsert(
          trx,
          dialect,
          "import_source_listings",
          {
            repository_id: repositoryId,
            source_commit: null,
            read_at: null,
            read_by: null,
            items: null,
            last_error: error,
            last_error_at: at(when),
          },
          ["repository_id"],
          ["last_error", "last_error_at"],
        ).execute();
      }),
  };
};
