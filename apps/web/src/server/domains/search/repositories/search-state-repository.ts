import type { IndexedRevision, SharedIndexState } from "../models/search-state";

/**
 * The shared index's state and its lease (205): one process at a time updates an external index,
 * the one holding the lease. Every write that depends on holding it checks so in its own
 * transaction, so a process that lost the lease can't record anything.
 */
export type SearchStateRepository = {
  read(): Promise<SharedIndexState>;
  /**
   * Takes the lease for `holder`, or renews it, until `now` plus `SEARCH_LEASE_MS`: when no one
   * holds it, `holder` does, or the holder's lease has passed. False when another holds it still.
   */
  takeLease(holder: string, now: Date): Promise<boolean>;
  /** Gives the lease up, if `holder` has it, so another process needn't wait for it to pass. */
  releaseLease(holder: string): Promise<void>;
  /** Records what the index holds, only while `holder` holds the lease; false if it doesn't. */
  recordIndexed(holder: string, now: Date, indexed: IndexedRevision): Promise<boolean>;
  /**
   * Rebuild (205): forgets the revision the external index holds, so the next holder drops it and
   * builds it again, Built-in answering meanwhile. False when Built-in answers: nothing to rebuild.
   */
  requestRebuild(now: Date): Promise<boolean>;
  /** Records the last failure's kind (never a response body), for the Search tab's Status. */
  recordError(kind: string, now: Date): Promise<void>;
};
