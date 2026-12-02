import type { CatalogueRevision } from "../../../db/catalogue-revision";
import type { SearchIndex } from "../models/search";
import type { SearchSourceRepository } from "../repositories/search-source-repository";

/** Listed items read per page, while building or updating (142). */
export const SEARCH_PAGE_SIZE = 500;

export type SearchBuild = { revision: CatalogueRevision; items: number };
export type SearchUpdate = { revision: CatalogueRevision; changed: number; removed: number };

/**
 * Every page of listed items, in id order. The revision is read first, so a change that lands
 * while the pages are read raises it again and the next update picks it up.
 */
const eachPage = async (
  source: SearchSourceRepository,
  visit: (page: Awaited<ReturnType<SearchSourceRepository["listedPage"]>>) => Promise<void>,
): Promise<CatalogueRevision> => {
  const revision = await source.revision();
  let after: string | null = null;
  for (;;) {
    const page = await source.listedPage(after, SEARCH_PAGE_SIZE);
    if (page.length > 0) await visit(page);
    if (page.length < SEARCH_PAGE_SIZE) return revision;
    after = page[page.length - 1]?.id ?? null;
  }
};

/** Fills an empty index with every listed item (142: once, when the process starts). */
export const buildSearchIndex = async (
  source: SearchSourceRepository,
  index: SearchIndex,
): Promise<SearchBuild> => {
  let items = 0;
  const revision = await eachPage(source, async (page) => {
    await index.put(page);
    items += page.length;
  });
  return { revision, items };
};

/**
 * Brings an index up to the database by changing only what differs (142, Decision 5): items whose
 * fingerprint changed or that are new are put again, and those no longer listed are removed.
 */
export const updateSearchIndex = async (
  source: SearchSourceRepository,
  index: SearchIndex,
): Promise<SearchUpdate> => {
  const known = await index.fingerprints();
  const seen = new Set<string>();
  let changed = 0;
  const revision = await eachPage(source, async (page) => {
    const fresh = page.filter((document) => known.get(document.id) !== document.fingerprint);
    for (const document of page) seen.add(document.id);
    if (fresh.length > 0) await index.put(fresh);
    changed += fresh.length;
  });
  const gone = [...known.keys()].filter((id) => !seen.has(id));
  if (gone.length > 0) await index.remove(gone);
  return { revision, changed, removed: gone.length };
};
