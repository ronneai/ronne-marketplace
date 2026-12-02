import type { ListedItem, ReadFor, SourceListing, SourceReadError } from "../models/source-listing";

/**
 * What import sources need from storage (201). Kysely: kysely-source-listing-repository.ts. A
 * listing goes when its repository does (a foreign key), and when 152's update moves the repository
 * to another URL, host kind or branch, or takes away its Read use (`kyselyGitRepositoryRepository.update`).
 */
export interface SourceListingRepository {
  /** The repository's listing, if it was ever read. */
  byRepository(repositoryId: string): Promise<SourceListing | null>;
  /** Every listing, for the counts on the sources page. */
  all(): Promise<SourceListing[]>;
  /**
   * Keeps a read that worked, replacing the last, and clears the last error; only while the
   * repository still has the URL, host kind and branch it was read for. Returns whether it wrote:
   * a read that finishes after an edit moved the repository or took its Read use away, or after it
   * was deleted, keeps nothing.
   */
  saveRead(
    repositoryId: string,
    read: { commit: string; items: readonly ListedItem[]; readBy: string; at: Date },
    readFor: ReadFor,
  ): Promise<boolean>;
  /** Keeps why a read failed, and when, beside the last listing; on the same condition. */
  saveError(
    repositoryId: string,
    error: SourceReadError,
    at: Date,
    readFor: ReadFor,
  ): Promise<boolean>;
}
