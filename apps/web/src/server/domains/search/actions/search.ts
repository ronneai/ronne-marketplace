import { createHash, randomUUID } from "node:crypto";
import type { ItemType } from "@ronneai/core";
import { loadConfig } from "../../../config";
import { logger } from "../../../log";
import { type AppAuth, getAppAuthIfConfigured } from "../../identity/repositories/auth-instance";
import { systemResolver } from "../../scans/services/system-resolver";
import { searchEngineNow } from "../../settings/actions/search-engine";
import type { SearchEngineSetup } from "../../settings/services/search-engine-setup";
import { checkSearchAddress } from "../../settings/services/search-engine-setup";
import type { Viewer } from "../../workspaces/models/viewer";
import { SearchEngineFailure } from "../models/external-search";
import type { SearchHit } from "../models/search";
import { kyselySearchSourceRepository } from "../repositories/kysely-search-source-repository";
import { kyselySearchStateRepository } from "../repositories/kysely-search-state-repository";
import { kyselySearchViewRepository } from "../repositories/kysely-search-view-repository";
import { miniSearchIndex } from "../repositories/minisearch-index";
import { SEARCH_CONNECTORS } from "../repositories/search-connectors";
import * as service from "../services/search";
import {
  type ChosenEngine,
  newSharedSearchState,
  type SharedSearchState,
} from "../services/shared-search";
import { searchContentsSettings } from "./contents-settings";

export type { ItemSearch, SearchAnswer } from "../services/search";
export { pageOfHits, SEARCH_QUERY_MAX } from "../services/search";

// One index per database a process serves (142): one in production; tests open many, and an
// index must never answer for another database's items. Kept on globalThis so a module reloaded
// in development keeps it.
const store = globalThis as typeof globalThis & {
  __ronneSearch?: WeakMap<AppAuth["db"], service.SearchState>;
  __ronneSharedSearch?: WeakMap<AppAuth["db"], SharedSearchState>;
  __ronneSearchChosen?: WeakMap<AppAuth["db"], { at: number; chosen: Promise<ChosenEngine> }>;
  /** This process's lease holder id (205): one per process, 36 characters. */
  __ronneSearchHolder?: string;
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

const sharedState = (db: AppAuth["db"]): SharedSearchState => {
  store.__ronneSharedSearch ??= new WeakMap();
  let found = store.__ronneSharedSearch.get(db);
  if (!found) {
    found = newSharedSearchState();
    store.__ronneSharedSearch.set(db, found);
  }
  return found;
};

/** How long this process keeps the engine it read from the settings before reading them again. */
const CHOSEN_TTL_MS = 5000;

/**
 * The engine chosen, as searches use it (205). The key holds the index name and a digest of the
 * engine and the address, so another address is another index to build, never one to trust.
 */
export const chosenOf = (setup: SearchEngineSetup): ChosenEngine => {
  if (setup.engine === "builtin") return { engine: "builtin" };
  const engine = setup.engine;
  const where = createHash("sha256")
    .update(`${engine} ${setup.url ?? ""}`)
    .digest("base64url")
    .slice(0, 12);
  return {
    engine,
    key: `${setup.indexName}@${where}`,
    connect: async () => {
      const connector = SEARCH_CONNECTORS[engine];
      if (!connector) throw new SearchEngineFailure("no_connector");
      if (!setup.url) throw new SearchEngineFailure("not_allowed");
      // Checked again before connecting (203's rule): DNS may have changed since root saved it.
      const checked = await checkSearchAddress(setup.url, {
        allowedHosts: setup.allowedHosts,
        resolve: systemResolver(),
      }).catch(() => {
        throw new SearchEngineFailure("not_allowed");
      });
      return connector({
        url: checked.url,
        addresses: checked.addresses,
        indexName: setup.indexName,
        credentials: setup.credentials,
      });
    },
  };
};

const chosenNow = (app: AppAuth): Promise<ChosenEngine> => {
  store.__ronneSearchChosen ??= new WeakMap();
  const kept = store.__ronneSearchChosen.get(app.db);
  const now = Date.now();
  if (kept && now - kept.at >= 0 && now - kept.at < CHOSEN_TTL_MS) return kept.chosen;
  const chosen = searchEngineNow(app).then(chosenOf);
  // A failed read isn't kept: the next search reads again.
  chosen.catch(() => store.__ronneSearchChosen?.delete(app.db));
  store.__ronneSearchChosen.set(app.db, { at: now, chosen });
  return chosen;
};

const holder = (): string => {
  store.__ronneSearchHolder ??= randomUUID();
  return store.__ronneSearchHolder;
};

const log = logger.child({ domain: "search" });

const deps = (app: AppAuth): service.SearchDeps => ({
  state: state(app.db),
  source: kyselySearchSourceRepository(app.db, {
    contents: searchContentsSettings().indexed,
    maxBytes: searchContentsSettings().maxBytes,
  }),
  createIndex: miniSearchIndex,
  log,
  now: Date.now,
  external: {
    shared: sharedState(app.db),
    chosen: () => chosenNow(app),
    stateRepo: kyselySearchStateRepository(app.db, app.dialect),
    holder: holder(),
    builtinFallback: loadConfig().search?.builtinFallback?.trim().toLowerCase() !== "off",
  },
});

/** Brings `app`'s index up to date and waits for it: the start, and tests. */
export const searchIndexReady = async (app: AppAuth): Promise<void> => {
  // As a search would: no built-in index with RONNE_SEARCH_BUILTIN_FALLBACK=off and an external
  // engine answering (witness, task 6).
  await service.keepEverythingCurrent(deps(app));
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
