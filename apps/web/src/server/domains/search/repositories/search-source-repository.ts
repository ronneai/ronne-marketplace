import type { CatalogueRevision } from "../../../db/catalogue-revision";
import type { SearchDocument } from "../models/search";

/** Where the index is built from: the database's listed items (142). */
export type SearchSourceRepository = {
  revision(): Promise<CatalogueRevision>;
  /**
   * Up to `size` listed items with an id after `after`, in id order, as documents without their
   * `contents`: an update compares fingerprints without reading any text (144).
   */
  listedPage(after: string | null, size: number): Promise<SearchDocument[]>;
  /** The text of each of these versions that has a row (144), by version id; none when off. */
  contents(versionIds: readonly string[]): Promise<Map<string, string>>;
};
