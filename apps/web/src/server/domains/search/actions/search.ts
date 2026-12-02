import { logger } from "../../../log";
import { type AppAuth, getAppAuthIfConfigured } from "../../identity/repositories/auth-instance";
import type { Viewer } from "../../workspaces/models/viewer";
import { kyselySearchSourceRepository } from "../repositories/kysely-search-source-repository";
import { kyselySearchViewRepository } from "../repositories/kysely-search-view-repository";
import { miniSearchIndex } from "../repositories/minisearch-index";
import * as service from "../services/search";

export type { ItemSearch, SearchAnswer } from "../services/search";
export { pageOfHits, SEARCH_QUERY_MAX } from "../services/search";

// One index per process (142), kept on globalThis so a module reloaded in development keeps it.
const store = globalThis as typeof globalThis & { __ronneSearch?: service.SearchState };
const state = (): service.SearchState => {
  store.__ronneSearch ??= service.newSearchState();
  return store.__ronneSearch;
};

const log = logger.child({ domain: "search" });

const deps = ({ db }: AppAuth): service.SearchDeps => ({
  state: state(),
  source: kyselySearchSourceRepository(db),
  createIndex: miniSearchIndex,
  log,
  now: Date.now,
});

/** At the server's start (instrumentation.ts): builds the index in the background, once set up. */
export const startSearchIndex = async (): Promise<void> => {
  const app = getAppAuthIfConfigured();
  if (!app) return;
  await (await service.keepSearchCurrent(deps(app))).running;
};

/** A search as `viewer` (142); the catalogue and the read API call it with their own viewer. */
export const searchItemsAs = (app: AppAuth, viewer: Viewer, query: service.ItemSearch) =>
  service.searchItems(deps(app), kyselySearchViewRepository(app.db, app.dialect, viewer), query);
