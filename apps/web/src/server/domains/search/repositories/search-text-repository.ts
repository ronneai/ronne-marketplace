import type { SearchText } from "../models/search-text";

/** `search_texts` (feature 144): one row per version, the text the search index reads. */
export interface SearchTextRepository {
  /** Writes a version's row; a second write for the same version replaces it (the backfill). */
  put(versionId: string, text: SearchText, at: Date): Promise<void>;
}
