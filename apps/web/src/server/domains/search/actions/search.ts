import type { ItemType } from "@ronneai/core";
import { logger } from "../../../log";
import { type AppAuth, getAppAuthIfConfigured } from "../../identity/repositories/auth-instance";
import type { Viewer } from "../../workspaces/models/viewer";
import type { SearchHit } from "../models/search";
import { kyselySearchSourceRepository } from "../repositories/kysely-search-source-repository";
import { kyselySearchViewRepository } from "../repositories/kysely-search-view-repository";
import { miniSearchIndex } from "../repositories/minisearch-index";
import * as service from "../services/search";
import { searchContentsSettings } from "./contents-settings";

export type { ItemSearch, SearchAnswer } from "../services/search";
export { pageOfHits, SEARCH_QUERY_MAX } from "../services/search";

// One index per database a process serves (142): one in production; tests open many, and an
// index must never answer for another database's items. Kept on globalThis so a module reloaded
// in development keeps it.
const store = globalThis as typeof globalThis & {
  __ronneSearch?: WeakMap<AppAuth["db"], service.SearchState>;
};
const state = (db: AppAuth["db"]): service.SearchState => {
  store.__ronneSearch ??= new WeakMap();
  let found = store.__ronneSearch.get(db);
  if (!found) {
    found = service.newSearchState();
    store.__ronneSearch.set(db, found);
  }
  return found;
};

const log = logger.child({ domain: "search" });

const deps = ({ db }: AppAuth): service.SearchDeps => ({
  state: state(db),
  source: kyselySearchSourceRepository(db, {
    contents: searchContentsSettings().indexed,
    maxBytes: searchContentsSettings().maxBytes,
  }),
  createIndex: miniSearchIndex,
  log,
  now: Date.now,
});

/** Brings `app`'s index up to date and waits for it: the start, and tests. */
export const searchIndexReady = async (app: AppAuth): Promise<void> => {
  await (await service.keepSearchCurrent(deps(app))).running;
};

/** At the server's start (instrumentation.ts): builds the index in the background, once set up. */
export const startSearchIndex = async (): Promise<void> => {
  const app = getAppAuthIfConfigured();
  if (app) await searchIndexReady(app);
};

/** Each type's best matches as `viewer` may search them, for the catalogue's type counts (142). */
export const matchedIdsByTypeAs = (
  app: AppAuth,
  viewer: Viewer,
  query: Omit<service.ItemSearch, "types">,
  types: readonly ItemType[],
) =>
  service.matchedIdsByType(
    deps(app),
    kyselySearchViewRepository(app.db, app.dialect, viewer),
    query,
    types,
  );

/** The snippets of one page's hits as `viewer` may read them (144). */
export const snippetsAs = (app: AppAuth, viewer: Viewer, hits: readonly SearchHit[]) =>
  service.snippetsOf(kyselySearchViewRepository(app.db, app.dialect, viewer), hits);

/** A search as `viewer` (142); the catalogue and the read API call it with their own viewer. */
export const searchItemsAs = (app: AppAuth, viewer: Viewer, query: service.ItemSearch) =>
  service.searchItems(deps(app), kyselySearchViewRepository(app.db, app.dialect, viewer), query);
