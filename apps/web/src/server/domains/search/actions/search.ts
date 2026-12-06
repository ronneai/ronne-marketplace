import { randomUUID } from "node:crypto";
import type { ItemType } from "@ronneai/core";
import { loadConfig } from "../../../config";
import { logger } from "../../../log";
import { recordAudit } from "../../audit/actions/audit";
import { getCurrentUser } from "../../identity/actions/session";
import { clientIp } from "../../identity/models/client-ip";
import { requirePermission } from "../../identity/models/permissions";
import {
  type AppAuth,
  getAppAuth,
  getAppAuthIfConfigured,
} from "../../identity/repositories/auth-instance";
import { systemResolver } from "../../scans/services/system-resolver";
import { searchEngineNow } from "../../settings/actions/search-engine";
import type { SearchEngineSetup } from "../../settings/services/search-engine-setup";
import type { Viewer } from "../../workspaces/models/viewer";
import type { SearchHit } from "../models/search";
import { kyselySearchSourceRepository } from "../repositories/kysely-search-source-repository";
import { kyselySearchStateRepository } from "../repositories/kysely-search-state-repository";
import { kyselySearchViewRepository } from "../repositories/kysely-search-view-repository";
import { miniSearchIndex } from "../repositories/minisearch-index";
import { SEARCH_CONNECTORS } from "../repositories/search-connectors";
import { chosenEngine } from "../services/chosen-engine";
import * as service from "../services/search";
import {
  type ChosenEngine,
  dropChosenIndex,
  newSharedSearchState,
  rebuildSearchIndex as rebuild,
  type SearchIndexAudit,
  type SharedSearchDeps,
  type SharedSearchState,
  searchEngineStatus as statusOf,
  testSearchConnection as testConnection,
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

/** The engine chosen, with Ronne's connectors and the system's DNS. */
export const chosenEngineOf = (setup: SearchEngineSetup): ChosenEngine =>
  chosenEngine(setup, { connectors: SEARCH_CONNECTORS, resolve: systemResolver() });

const chosenNow = (app: AppAuth): Promise<ChosenEngine> => {
  store.__ronneSearchChosen ??= new WeakMap();
  const kept = store.__ronneSearchChosen.get(app.db);
  const now = Date.now();
  if (kept && now - kept.at >= 0 && now - kept.at < CHOSEN_TTL_MS) return kept.chosen;
  const chosen = searchEngineNow(app).then(chosenEngineOf);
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

/** Root's deps for the Search tab (205): `settings.manage`, as the tab's page checks. */
const rootDeps = async (
  headers: Headers,
  app: AppAuth,
): Promise<service.SearchDeps & { external: SharedSearchDeps }> => {
  requirePermission(await getCurrentUser(headers, app), "settings.manage");
  const found = deps(app);
  if (!found.external) throw new Error("search deps without the external engine");
  return { ...found, external: found.external };
};

/** The Search tab's Status (205). */
export const searchEngineStatusFor = async (headers: Headers, app: AppAuth = getAppAuth()) => {
  const d = await rootDeps(headers, app);
  return statusOf(d, d.external);
};

/** Test connection, on the engine saved (205). */
export const testSearchConnectionFor = async (headers: Headers, app: AppAuth = getAppAuth()) => {
  const d = await rootDeps(headers, app);
  return testConnection(d, d.external);
};

/** Who changed the external index, for its audit event (210). */
const indexAudit = async (headers: Headers, app: AppAuth): Promise<SearchIndexAudit> => {
  const user = await getCurrentUser(headers, app);
  return async (action, metadata) => {
    await recordAudit(app.db, app.dialect, {
      actorId: user?.id ?? null,
      action,
      target: { type: "instance" },
      metadata,
      ipAddress: clientIp(headers, app.trustProxy),
    });
  };
};

/** Rebuild the external index (205), audited (210); false when Built-in answers. */
export const rebuildSearchIndexFor = async (headers: Headers, app: AppAuth = getAppAuth()) => {
  const d = await rootDeps(headers, app);
  return rebuild(d, d.external, await indexAudit(headers, app));
};

/** Delete the external index saved, as root switches back to Built-in (205), audited (210). */
export const dropSearchIndexFor = async (headers: Headers, app: AppAuth = getAppAuth()) => {
  const d = await rootDeps(headers, app);
  await dropChosenIndex(d, d.external, await indexAudit(headers, app));
};

/** After root saves: the next search reads the engine chosen at once, not 5 s later. */
export const forgetChosenEngine = (app: AppAuth = getAppAuth()): void => {
  store.__ronneSearchChosen?.delete(app.db);
};

/**
 * The search index's state for Admin › System's Services panel (205), whose page checks root:
 * the same as the Search tab's Status, an external engine given 3 seconds to count.
 */
export const searchSummaryNow = async (app: AppAuth = getAppAuth()) => {
  const d = deps(app);
  if (!d.external) return null;
  const status = await statusOf(d, d.external, 3000);
  return {
    chosen: status.chosen,
    details: {
      answering: status.answering,
      building: status.building,
      documents: status.documents,
      bytes: status.bytes,
      updatedAt: status.updatedAt,
    },
  };
};
