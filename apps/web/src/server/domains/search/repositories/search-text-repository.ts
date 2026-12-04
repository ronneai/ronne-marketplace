import type { ItemType } from "@ronneai/core";
import type { SearchText } from "../models/search-text";

/** A version the backfill hasn't reached yet (144): where its package is, and what it is. */
export type VersionWithoutText = {
  id: string;
  type: ItemType;
  manifest: Readonly<Record<string, unknown>>;
  artifactPath: string;
  sha256: string;
};

/** `search_texts` (feature 144): one row per version, the text the search index reads. */
export interface SearchTextRepository {
  /** Writes a version's row; a second write for the same version replaces it. */
  put(versionId: string, text: SearchText, at: Date): Promise<void>;
  /** How many versions have no row yet. */
  countWithoutText(): Promise<number>;
  /** Up to `limit` versions without a row, oldest id first. */
  versionsWithoutText(limit: number): Promise<VersionWithoutText[]>;
  /**
   * Writes a batch's rows and raises the catalogue revision, in one transaction, so the index
   * picks those items' contents up at its next update.
   */
  putBatch(rows: readonly { versionId: string; text: SearchText }[], at: Date): Promise<void>;
}
