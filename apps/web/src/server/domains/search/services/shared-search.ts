import type { CatalogueRevision } from "../../../db/catalogue-revision";
import {
  type ExternalSearchIndex,
  failureKindOf,
  SearchEngineFailure,
  type SearchEngineInspection,
  type SearchFailureKind,
} from "../models/external-search";
import type { SearchHit, SearchIndex, SearchIndexStats, SearchQuery } from "../models/search";
import { SEARCH_LEASE_MS, type SearchEngine, type SharedIndexState } from "../models/search-state";
import type { SearchStateRepository } from "../repositories/search-state-repository";
import type { SearchDeps } from "./search";
import { updateSearchIndex } from "./search-index";

/** A search the external engine hasn't answered by then is answered by the fallback (205). */
export const SEARCH_TIMEOUT_MS = 2000;
/** The holder compares every fingerprint this often, so an index emptied from outside refills. */
export const SEARCH_RECHECK_MS = 10 * 60_000;
/** The fallback's warning and recorded error, at most this often per process. */
export const SEARCH_WARN_EVERY_MS = 60_000;
/** After a failed update, the next try waits this long (205: credentials refused, once a minute). */
export const SHARED_RETRY_MS = 60_000;
/** A process that found the lease held tries again after this long, not on every search. */
export const SHARED_BUSY_MS = SEARCH_LEASE_MS / 6;
/**
 * After the external engine fails, searches skip it for this long: a catalogue page asks for its
 * hits and then its type counts, and neither should wait the timeout again (witness, task 6).
 */
export const SEARCH_SKIP_AFTER_FAILURE_MS = 5000;
/** A connection is made again after this long, its address checked again (203's rule). */
export const SEARCH_RECONNECT_MS = 60_000;

type ExternalEngine = Exclude<SearchEngine, "builtin">;

/**
 * The engine root (or the environment) chose, as this process reads it (205). `key` names the
 * index and where it is (its name and a digest of the engine and address), so a moved address is
 * a new index to build; `connect` checks the address again and gives the connector's index, or
 * throws `SearchEngineFailure` (`not_allowed`, `no_connector`).
 */
export type ChosenEngine =
  | { engine: "builtin" }
  | { engine: ExternalEngine; key: string; connect: () => Promise<ExternalSearchIndex> };

/** What this process keeps about the external engine (205). */
export type SharedSearchState = {
  /** The update or switch running now; one at a time. */
  running: Promise<void> | null;
  failedAt: number | null;
  /** Until when another process holds the lease, as last seen. */
  busyUntil: number | null;
  /**
   * When this process last compared every fingerprint as the holder; null since it started, so
   * its first turn compares all (205: a restore leaves the revisions equal and the index old).
   */
  checkedAt: number | null;
  warnedAt: number | null;
  /** Searches the fallback answered since the process started (for Status). */
  fallbacks: number;
  /** When the external engine last failed a search: searches skip it for a moment after. */
  downAt: number | null;
  /** The items this process has written in the build or update running now (the tab's progress). */
  progress: number | null;
  connected: { key: string; index: ExternalSearchIndex; at: number } | null;
};

export const newSharedSearchState = (): SharedSearchState => ({
  running: null,
  failedAt: null,
  busyUntil: null,
  checkedAt: null,
  warnedAt: null,
  fallbacks: 0,
  downAt: null,
  progress: null,
  connected: null,
});

export type SharedSearchDeps = {
  shared: SharedSearchState;
  chosen: () => Promise<ChosenEngine>;
  stateRepo: SearchStateRepository;
  /** This process's lease holder id: short (`search_state.holder` holds 64 characters). */
  holder: string;
  /** False with `RONNE_SEARCH_BUILTIN_FALLBACK=off`: no built-in index beside an external one. */
  builtinFallback: boolean;
  timeoutMs?: number;
};

/** Stopped because root chose another engine meanwhile (205's Cancel): not a failure. */
class SearchBuildCancelled extends Error {}

/** No fallback index: the caller answers with `LIKE` (142's fallback). */
export class SearchFallsBackToLike extends Error {}

/** Whether `state` says the chosen external index is built and answering. */
export const answersFromExternal = (chosen: ChosenEngine, state: SharedIndexState): boolean =>
  chosen.engine !== "builtin" &&
  state.engine === chosen.engine &&
  state.indexName === chosen.key &&
  state.revision !== null;

/** The connector's index for `chosen`, connected again once a minute (its address re-checked). */
const connected = async (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  chosen: Extract<ChosenEngine, { key: string }>,
): Promise<ExternalSearchIndex> => {
  const now = deps.now();
  const kept = ext.shared.connected;
  if (kept && kept.key === chosen.key && now - kept.at >= 0 && now - kept.at < SEARCH_RECONNECT_MS)
    return kept.index;
  const index = await chosen.connect();
  ext.shared.connected = { key: chosen.key, index, at: now };
  return index;
};

/** Rejects with `timeout` past `ms`; a late answer or failure is dropped, never left unhandled. */
const within = <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SearchEngineFailure("timeout")), ms);
  });
  work.catch(() => {});
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** Warns and records a failure's kind at most once a minute (never the query). */
const noteFallback = (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  engine: ExternalEngine,
  kind: SearchFailureKind,
  to: "builtin" | "like",
) => {
  const now = deps.now();
  ext.shared.downAt = now;
  const last = ext.shared.warnedAt;
  if (last !== null && now - last >= 0 && now - last < SEARCH_WARN_EVERY_MS) return;
  ext.shared.warnedAt = now;
  deps.log.event("search.fallback", { engine, reason: kind, to });
  ext.stateRepo.recordError(kind, new Date(now)).catch(() => {});
};

/** Whether the engine failed a moment ago, so searches go straight to the fallback. */
const recentlyDown = (deps: SearchDeps, ext: SharedSearchDeps): boolean => {
  const at = ext.shared.downAt;
  if (at === null) return false;
  const since = deps.now() - at;
  return since >= 0 && since < SEARCH_SKIP_AFTER_FAILURE_MS;
};

/**
 * The external index as searches ask it (205): connecting and searching within the time allowed,
 * else the built-in index (if this process keeps one) or `SearchFallsBackToLike`. Once it fails,
 * searches skip it for a few seconds, so a page's hits and type counts don't each wait.
 * `fellBack` says whether the fallback answered, so the answer carries its revision.
 */
export const guardedExternal = (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  chosen: Extract<ChosenEngine, { key: string }>,
): SearchIndex & { fellBack: () => boolean } => {
  let failed = false;
  let fellBack = false;
  const fallback = (query: SearchQuery): Promise<SearchHit[]> => {
    fellBack = true;
    ext.shared.fallbacks += 1;
    const index = ext.builtinFallback ? deps.state.index : null;
    if (!index) throw new SearchFallsBackToLike();
    return index.search(query);
  };
  const unused = () => Promise.reject(new Error("searches only"));
  return {
    kind: "shared",
    supports: { snippets: false },
    put: unused,
    remove: unused,
    fingerprints: unused,
    stats: unused,
    fellBack: () => fellBack,
    search: async (query) => {
      if (failed || recentlyDown(deps, ext)) return fallback(query);
      try {
        // Connecting (the address checked again, a DNS lookup) is within the time allowed too.
        return await within(
          connected(deps, ext, chosen).then((index) => index.search(query)),
          ext.timeoutMs ?? SEARCH_TIMEOUT_MS,
        );
      } catch (error) {
        failed = true;
        const to = ext.builtinFallback && deps.state.index ? "builtin" : "like";
        noteFallback(deps, ext, chosen.engine, failureKindOf(error), to);
        return fallback(query);
      }
    },
  };
};

type Plan = "none" | "switch_builtin" | "update";

const planOf = (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  chosen: ChosenEngine,
  state: SharedIndexState,
  current: CatalogueRevision,
): Plan => {
  if (chosen.engine === "builtin") return state.engine === "builtin" ? "none" : "switch_builtin";
  const checkedAt = ext.shared.checkedAt;
  const since = checkedAt === null ? null : deps.now() - checkedAt;
  return !answersFromExternal(chosen, state) ||
    state.revision !== current.revision ||
    since === null ||
    since < 0 ||
    since >= SEARCH_RECHECK_MS
    ? "update"
    : "none";
};

/** An index whose writes first renew the lease and check the choice still stands. */
const leased = (
  index: ExternalSearchIndex,
  check: () => Promise<void>,
  written: (count: number) => void,
): SearchIndex => ({
  kind: index.kind,
  supports: index.supports,
  fingerprints: () => index.fingerprints(),
  search: (query) => index.search(query),
  stats: () => index.stats(),
  put: async (documents) => {
    await check();
    await index.put(documents);
    written(documents.length);
  },
  remove: async (ids) => {
    await check();
    await index.remove(ids);
  },
});

/**
 * The holder's turn (205): switches back to Built-in, or brings the chosen external index up to
 * the database (built from nothing the first time; 142's update, in batches, the lease renewed and
 * the choice checked before each), then records it, which is the switch when it's a new index.
 */
const syncShared = async (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  chosen: ChosenEngine,
  plan: Exclude<Plan, "none">,
  state: SharedIndexState,
  current: CatalogueRevision,
  switching: boolean,
): Promise<void> => {
  const { stateRepo: repo, holder } = ext;
  const at = () => new Date(deps.now());
  if (!(await repo.takeLease(holder, at()))) {
    ext.shared.busyUntil = deps.now() + SHARED_BUSY_MS;
    return;
  }
  try {
    if (plan === "switch_builtin" || chosen.engine === "builtin") {
      if (
        await repo.recordIndexed(holder, at(), {
          engine: "builtin",
          indexName: null,
          revision: null,
        })
      )
        deps.log.event("search.switched", { engine: "builtin" });
      return;
    }
    const started = deps.now();
    const index = await connected(deps, ext, chosen);
    // Rebuild (root's, 205): the index recorded and chosen, its revision forgotten: dropped first,
    // so it's built again from the database, not compared.
    const rebuilding =
      state.engine === chosen.engine && state.indexName === chosen.key && state.revision === null;
    ext.shared.progress = 0;
    if (rebuilding) await index.drop(current.instance);
    await index.ensure(current.instance);
    const check = async () => {
      if (!(await repo.takeLease(holder, at()))) throw new SearchEngineFailure("lease_lost");
      const now = await ext.chosen();
      if (now.engine === "builtin" || now.key !== chosen.key) throw new SearchBuildCancelled();
    };
    const update = await updateSearchIndex(
      deps.source,
      leased(index, check, (count) => {
        ext.shared.progress = (ext.shared.progress ?? 0) + count;
      }),
    );
    await check();
    // Still Ronne's index (witness, 206 task 3): one deleted during the build, which the engine may
    // create again on the next write with its own mapping and no marker, is never recorded.
    if ((await index.inspect(current.instance)).index !== "ours")
      throw new SearchEngineFailure("foreign_index");
    const recorded = await repo.recordIndexed(holder, at(), {
      engine: chosen.engine,
      indexName: chosen.key,
      revision: update.revision.revision,
    });
    if (!recorded) throw new SearchEngineFailure("lease_lost");
    ext.shared.checkedAt = deps.now();
    deps.log.event("search.shared_updated", {
      engine: chosen.engine,
      revision: update.revision.revision,
      changed: update.changed,
      removed: update.removed,
      ms: deps.now() - started,
    });
    if (switching) deps.log.event("search.switched", { engine: chosen.engine });
  } catch (error) {
    if (error instanceof SearchBuildCancelled) {
      deps.log.event("search.build_cancelled", { engine: chosen.engine });
      return;
    }
    throw error;
  } finally {
    ext.shared.progress = null;
    await repo.releaseLease(holder).catch(() => {});
  }
};

/**
 * Starts the holder's turn in the background when there's something to do (205), unless one is
 * running, the last failed less than a minute ago, or another process held the lease a moment
 * ago. A failure keeps the engine answering as it is, and is recorded by kind for the Search tab.
 */
export const keepSharedCurrent = (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  chosen: ChosenEngine,
  state: SharedIndexState,
  current: CatalogueRevision,
): { running: Promise<void> | null } => {
  const shared = ext.shared;
  if (shared.running) return { running: shared.running };
  const now = deps.now();
  const waited = (since: number | null, ms: number) =>
    since === null || now - since < 0 || now - since >= ms;
  if (!waited(shared.failedAt, SHARED_RETRY_MS)) return { running: null };
  if (
    shared.busyUntil !== null &&
    now < shared.busyUntil &&
    now >= shared.busyUntil - SHARED_BUSY_MS
  )
    return { running: null };
  const plan = planOf(deps, ext, chosen, state, current);
  if (plan === "none") return { running: null };
  const switching = chosen.engine !== "builtin" && !answersFromExternal(chosen, state);
  shared.running = syncShared(deps, ext, chosen, plan, state, current, switching)
    .then(() => {
      shared.failedAt = null;
    })
    .catch((error: unknown) => {
      const kind = failureKindOf(error);
      shared.failedAt = deps.now();
      deps.log.event("search.shared_failed", { engine: chosen.engine, kind });
      return ext.stateRepo.recordError(kind, new Date(deps.now())).catch(() => {});
    })
    .finally(() => {
      shared.running = null;
    });
  return { running: shared.running };
};

/** How long the Search tab's calls to the engine may take (Test connection, the item count). */
export const SEARCH_ADMIN_TIMEOUT_MS = 10_000;

/** The Search tab's Status (205): never an address, a response or an exception's message. */
export type SearchEngineStatus = {
  chosen: SearchEngine;
  /** The engine answering searches now: Built-in while an external index is built. */
  answering: SearchEngine;
  /** The chosen external index being built (or rebuilt): Built-in answers meanwhile. */
  building: boolean;
  /** Items this process has written so far, when it's the one building. */
  progress: number | null;
  revision: number | null;
  /** Items in the index answering, null when it couldn't be counted (or isn't built yet). */
  documents: number | null;
  /** Its size: the text indexed for Built-in, the engine's store for an external one. */
  bytes: number | null;
  /** When the index answering last caught up with the catalogue; null before its first build. */
  updatedAt: string | null;
  lastError: { kind: string; at: string } | null;
  /** Searches the fallback answered in this process since it started. */
  fallbacks: number;
  builtinFallback: boolean;
};

/** The Status, read now (205). */
export const searchEngineStatus = async (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  /** How long an external engine may take to give its counts (Admin › System waits less). */
  timeoutMs = SEARCH_ADMIN_TIMEOUT_MS,
): Promise<SearchEngineStatus> => {
  const [chosen, state] = await Promise.all([ext.chosen(), ext.stateRepo.read()]);
  const external = answersFromExternal(chosen, state);
  let stats: SearchIndexStats | null = null;
  if (external && chosen.engine !== "builtin")
    stats = await within(
      connected(deps, ext, chosen).then((index) => index.stats()),
      timeoutMs,
    ).catch(() => null);
  else if (deps.state.index) stats = await deps.state.index.stats();
  const builtinAt = deps.state.updatedAt;
  return {
    chosen: chosen.engine,
    answering: external ? state.engine : "builtin",
    building: chosen.engine !== "builtin" && !external,
    progress: ext.shared.progress,
    revision: external ? state.revision : (deps.state.revision?.revision ?? null),
    documents: stats?.documents ?? null,
    bytes: stats?.bytes ?? null,
    updatedAt: external
      ? state.updatedAt.toISOString()
      : // Only a real time: a state kept on globalThis from before this field (a dev reload) has none.
        typeof builtinAt === "number" && Number.isFinite(builtinAt)
        ? new Date(builtinAt).toISOString()
        : null,
    lastError:
      state.lastErrorKind && state.lastErrorAt
        ? { kind: state.lastErrorKind, at: state.lastErrorAt.toISOString() }
        : null,
    fallbacks: ext.shared.fallbacks,
    builtinFallback: ext.builtinFallback,
  };
};

/** What Test connection answers (205): what the engine said, or why it couldn't be asked. */
export type SearchConnectionTest =
  | ({ ok: true } & SearchEngineInspection)
  | { ok: false; kind: SearchFailureKind | "builtin" };

/** Test connection (205): the chosen engine, connected and asked, within the time allowed. */
export const testSearchConnection = async (
  deps: SearchDeps,
  ext: SharedSearchDeps,
): Promise<SearchConnectionTest> => {
  const chosen = await ext.chosen();
  if (chosen.engine === "builtin") return { ok: false, kind: "builtin" };
  const instance = (await deps.source.revision()).instance;
  try {
    const found = await within(
      chosen.connect().then((index) => index.inspect(instance)),
      SEARCH_ADMIN_TIMEOUT_MS,
    );
    return { ok: true, ...found };
  } catch (error) {
    return { ok: false, kind: failureKindOf(error) };
  }
};

/**
 * Records what root did to the external index (210): `settings.search_index_rebuilt` or
 * `settings.search_index_deleted`, with the engine's name. Given by the action, which knows who.
 */
export type SearchIndexAudit = (
  action: "settings.search_index_rebuilt" | "settings.search_index_deleted",
  metadata: { engine: ExternalEngine },
) => Promise<void>;

/**
 * Rebuild (205): false when Built-in answers, which every process builds at its start. A rebuild
 * asked for is audited (210); one that asks nothing isn't.
 */
export const rebuildSearchIndex = async (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  audit?: SearchIndexAudit,
): Promise<boolean> => {
  const done = await ext.stateRepo.requestRebuild(new Date(deps.now()));
  // This process's next turn needn't wait out a failure or a busy lease seen a moment ago.
  ext.shared.failedAt = null;
  ext.shared.busyUntil = null;
  if (done && audit) {
    const chosen = await ext.chosen();
    if (chosen.engine !== "builtin")
      await audit("settings.search_index_rebuilt", { engine: chosen.engine });
  }
  return done;
};

/**
 * Delete the external index (205), as root switches back to Built-in: the chosen engine's index,
 * connected as it is now. Throws `SearchEngineFailure` by kind.
 */
export const dropChosenIndex = async (
  deps: SearchDeps,
  ext: SharedSearchDeps,
  audit?: SearchIndexAudit,
): Promise<void> => {
  const chosen = await ext.chosen();
  if (chosen.engine === "builtin") return;
  await within(
    // This instance's: a connector whose index or collection may hold another's refuses (207).
    deps.source
      .revision()
      .then(({ instance }) => chosen.connect().then((index) => index.drop(instance))),
    SEARCH_ADMIN_TIMEOUT_MS,
  );
  // Only once the engine said it's gone (210): a failed delete throws before.
  if (audit) await audit("settings.search_index_deleted", { engine: chosen.engine });
};
