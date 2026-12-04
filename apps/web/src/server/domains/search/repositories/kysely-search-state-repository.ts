import type { Kysely } from "kysely";
import { fromDbDate, toDbDate } from "../../../db/dates";
import { forUpdate, retryOnDeadlock, writeTransaction } from "../../../db/locks";
import type { Database } from "../../../db/schema";
import type { DatabaseDialect } from "../../../db/url";
import {
  SEARCH_ENGINES,
  SEARCH_LEASE_MS,
  type SearchEngine,
  type SharedIndexState,
} from "../models/search-state";
import type { SearchStateRepository } from "./search-state-repository";

const engineOf = (value: string): SearchEngine =>
  (SEARCH_ENGINES as readonly string[]).includes(value) ? (value as SearchEngine) : "builtin";

/** Whether `holder` holds the lease at `now`, by the row as locked. */
const holds = (
  row: { holder: string | null; lease_until: Date | string | null },
  holder: string,
  now: Date,
) => row.holder === holder && (fromDbDate(row.lease_until)?.getTime() ?? 0) > now.getTime();

export const kyselySearchStateRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
): SearchStateRepository => {
  /** The row, locked until the transaction ends (SQLite: the write lock taken at BEGIN). */
  const locked = (trx: Kysely<Database>) =>
    forUpdate(
      trx.selectFrom("search_state").select(["holder", "lease_until"]).where("id", "=", 1),
      dialect,
    ).executeTakeFirstOrThrow();

  return {
    read: async () => {
      const row = await db
        .selectFrom("search_state")
        .selectAll()
        .where("id", "=", 1)
        .executeTakeFirstOrThrow();
      return {
        engine: engineOf(row.engine),
        indexName: row.index_name,
        revision: row.revision === null ? null : Number(row.revision),
        holder: row.holder,
        leaseUntil: fromDbDate(row.lease_until),
        lastErrorKind: row.last_error_kind,
        lastErrorAt: fromDbDate(row.last_error_at),
        updatedAt: fromDbDate(row.updated_at) ?? new Date(0),
      } satisfies SharedIndexState;
    },

    takeLease: (holder, now) =>
      retryOnDeadlock(() =>
        writeTransaction(db, dialect, async (trx) => {
          const row = await locked(trx);
          const until = fromDbDate(row.lease_until)?.getTime() ?? 0;
          const free = row.holder === null || row.holder === holder || until <= now.getTime();
          if (!free) return false;
          await trx
            .updateTable("search_state")
            .set({
              holder,
              lease_until: toDbDate(new Date(now.getTime() + SEARCH_LEASE_MS), dialect),
            })
            .where("id", "=", 1)
            .execute();
          return true;
        }),
      ),

    releaseLease: async (holder) => {
      await db
        .updateTable("search_state")
        .set({ holder: null, lease_until: null })
        .where("id", "=", 1)
        .where("holder", "=", holder)
        .execute();
    },

    recordIndexed: (holder, now, indexed) =>
      retryOnDeadlock(() =>
        writeTransaction(db, dialect, async (trx) => {
          if (!holds(await locked(trx), holder, now)) return false;
          await trx
            .updateTable("search_state")
            .set({
              engine: indexed.engine,
              index_name: indexed.indexName,
              revision: indexed.revision,
              updated_at: toDbDate(now, dialect),
            })
            .where("id", "=", 1)
            .execute();
          return true;
        }),
      ),

    recordError: async (kind, now) => {
      await db
        .updateTable("search_state")
        .set({ last_error_kind: kind.slice(0, 32), last_error_at: toDbDate(now, dialect) })
        .where("id", "=", 1)
        .execute();
    },
  };
};
