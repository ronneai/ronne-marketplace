import type { Kysely } from "kysely";
import { readCommittedTransaction, retryOnDeadlock } from "../../../db/locks";
import type { Database } from "../../../db/schema";
import type { DatabaseDialect } from "../../../db/url";
import { kyselyItemRepository } from "../../items/repositories/kysely-item-repository";
import { kyselySearchTextRepository } from "../../search/repositories/kysely-search-text-repository";
import { UNFILTERED } from "../../workspaces/models/viewer";
import { kyselySubmissionRepository } from "./kysely-submission-repository";
import type { ReleaseStore } from "./release-store";

export const kyselyReleaseStore = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
): ReleaseStore => ({
  // READ COMMITTED, as submissions' own transactions: checks after a lock see what just committed.
  // Run again when the database ends a deadlock with it (113): the artifacts are stored before it.
  transaction: (work) =>
    retryOnDeadlock(() =>
      readCommittedTransaction(db, dialect).execute((trx) =>
        work({
          submissions: kyselySubmissionRepository(trx, dialect, UNFILTERED),
          // A release is authorised by the release rules (015, 091): it reads every workspace.
          items: kyselyItemRepository(trx, dialect, UNFILTERED),
          searchTexts: kyselySearchTextRepository(trx, dialect),
        }),
      ),
    ),
});
