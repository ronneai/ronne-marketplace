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
import type { SourceListingRepository } from "./source-listing-repository";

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
