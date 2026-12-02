import type { CatalogueRevision } from "../../../db/catalogue-revision";
import type { SearchDocument } from "../models/search";

/** Where the index is built from: the database's listed items (142). */
export type SearchSourceRepository = {
  revision(): Promise<CatalogueRevision>;
  /** Up to `size` listed items with an id after `after`, in id order, as documents. */
  listedPage(after: string | null, size: number): Promise<SearchDocument[]>;
};
