import type { ItemType } from "@ronneai/core";
import type { CatalogueRevision } from "../../../db/catalogue-revision";
import type { Logger } from "../../../log";
import { InvalidSearchError } from "../exceptions/errors";
import {
  type ContentSnippet,
  SEARCH_LIMIT,
  type SearchHit,
  type SearchIndex,
} from "../models/search";
import type { SearchSourceRepository } from "../repositories/search-source-repository";
import type { SearchViewRepository } from "../repositories/search-view-repository";
import { buildSearchIndex, updateSearchIndex } from "./search-index";
import {
  answersFromExternal,
  guardedExternal,
  keepSharedCurrent,
  SearchFallsBackToLike,
  type SharedSearchDeps,
} from "./shared-search";
import { snippetOf } from "./snippet";

/** The longest query, as the read API and the catalogue's field take it (`api-query.ts`). */
export const SEARCH_QUERY_MAX = 100;
/** After a failed build or update, the next try waits this long (142). */
export const SEARCH_RETRY_MS = 60_000;

/** This process's index (142): built once, then kept current with the catalogue revision. */
export type SearchState = {
  /** Null until the first build ends: searches use `LIKE` until then. */
  index: SearchIndex | null;
  /** The revision the index holds. */
  revision: CatalogueRevision | null;
  /** The build or update running now; one at a time. */
  running: Promise<void> | null;
  /** When the last build or update failed, for the retry. */
  failedAt: number | null;
  /** When the index last caught up with the database (Admin › System, the Search tab). */
  updatedAt: number | null;
};

export const newSearchState = (): SearchState => ({
  index: null,
  revision: null,
  running: null,
  failedAt: null,
  updatedAt: null,
});

export type SearchDeps = {
  state: SearchState;
  source: SearchSourceRepository;
  createIndex: () => SearchIndex;
  log: Logger;
  now: () => number;
  /** The external engine root may choose (205); without it, the built-in engine alone (142). */
  external?: SharedSearchDeps;
};

const sameRevision = (a: CatalogueRevision | null, b: CatalogueRevision | null) =>
  a !== null && b !== null && a.instance === b.instance && a.revision === b.revision;

/**
 * Builds the index, or updates it, until it holds the revision the database has; logs each step,
 * never a query. A failure keeps the index as it is (and a failed first build keeps none).
 */
const bringUpToDate = async (deps: SearchDeps): Promise<void> => {
  const { state, source, log } = deps;
  for (;;) {
    const started = deps.now();
    if (!state.index) {
      const index = deps.createIndex();
      const build = await buildSearchIndex(source, index);
      // One assignment: searches see no index, then the whole one.
      state.index = index;
      state.revision = build.revision;
      log.event("search.built", {
        revision: build.revision.revision,
        items: build.items,
        ms: deps.now() - started,
      });
    } else {
      const update = await updateSearchIndex(source, state.index);
      state.revision = update.revision;
      log.event("search.updated", {
        revision: update.revision.revision,
        changed: update.changed,
        removed: update.removed,
        ms: deps.now() - started,
      });
    }
    state.failedAt = null;
    state.updatedAt = deps.now();
    // A change that landed meanwhile raised the revision again: one more round.
    if (sameRevision(await source.revision(), state.revision)) return;
  }
};

/**
 * Starts a build or an update in the background when the index is missing or behind, unless one
 * is running or the last one failed less than a minute ago. Reads one row; never waits for the
 * build: the running one comes back inside an object, as a promise returned from an async function
 * would be waited for. Tests and the start wait on it.
 */
export const keepSearchCurrent = async (
  deps: SearchDeps,
): Promise<{ running: Promise<void> | null }> => {
  const { state } = deps;
  if (state.running) return { running: state.running };
  if (state.failedAt !== null) {
    const since = deps.now() - state.failedAt;
    // A clock set back counts as the minute passed, so a retry is never held off for longer.
    if (since >= 0 && since < SEARCH_RETRY_MS) return { running: null };
  }
  if (state.index && sameRevision(await deps.source.revision(), state.revision))
    return { running: null };
  // Read again: another search may have started one while the revision was read.
  if (state.running) return { running: state.running };
  state.running = bringUpToDate(deps)
    .catch((error: unknown) => {
      state.failedAt = deps.now();
      deps.log.event("search.update_failed", { err: error, built: state.index !== null });
    })
    .finally(() => {
      state.running = null;
    });
  return { running: state.running };
};

export type ItemSearch = {
  q: string;
  /** Only this workspace's items, when named (as the catalogue's `?workspace=`). */
  workspace?: string | null;
  types?: readonly ItemType[];
};

/** Brings the built-in index up to date in the background; a revision unreadable waits a minute. */
const keepBuiltin = async (deps: SearchDeps): Promise<void> => {
  try {
    await keepSearchCurrent(deps);
  } catch (error) {
    // The revision couldn't be read: answer from the index as it is, and wait a minute before
    // trying again, so a database that's down logs once a minute, not once a search.
    deps.state.failedAt = deps.now();
    deps.log.event("search.update_failed", { err: error, built: deps.state.index !== null });
  }
};

type Answering = {
  index: SearchIndex;
  revision: CatalogueRevision;
  /** The revision once searched: the built-in index's when it answered instead (205). */
  revisionAfter?: () => CatalogueRevision | null;
};

const builtinAnswering = (deps: SearchDeps): Answering | null => {
  const { index, revision } = deps.state;
  return index && revision ? { index, revision } : null;
};

/**
 * The index that answers now (205): the external one once it's built for the engine chosen, the
 * built-in one otherwise (kept beside it as the fallback unless `RONNE_SEARCH_BUILTIN_FALLBACK=off`),
 * null for `LIKE`. Starts what needs doing in the background, never waiting for it.
 */
const answeringIndex = async (deps: SearchDeps): Promise<Answering | null> => {
  const ext = deps.external;
  if (!ext) {
    await keepBuiltin(deps);
    return builtinAnswering(deps);
  }
  let read: Awaited<ReturnType<typeof readShared>>;
  try {
    read = await readShared(deps, ext);
  } catch (error) {
    deps.log.event("search.update_failed", { err: error, built: deps.state.index !== null });
    return builtinAnswering(deps);
  }
  const { chosen, state, current } = read;
  const external = answersFromExternal(chosen, state);
  if (!external || ext.builtinFallback) await keepBuiltin(deps);
  else if (!deps.state.running) {
    // No fallback kept: the built-in index is let go, for the memory.
    deps.state.index = null;
    deps.state.revision = null;
  }
  keepSharedCurrent(deps, ext, chosen, state, current);
  if (external && chosen.engine !== "builtin") {
    const index = guardedExternal(deps, ext, chosen);
    return {
      index,
      // Its own instance tag: a page cursor made on one engine's ranking is never taken by the
      // other's (witness, task 6).
      revision: {
        instance: `${current.instance}~${chosen.key.slice(-12)}`,
        revision: state.revision ?? current.revision,
      },
      revisionAfter: () => (index.fellBack() ? deps.state.revision : null),
    };
  }
  return builtinAnswering(deps);
};

const readShared = async (deps: SearchDeps, ext: SharedSearchDeps) => {
  const [chosen, state, current] = await Promise.all([
    ext.chosen(),
    ext.stateRepo.read(),
    deps.source.revision(),
  ]);
  return { chosen, state, current };
};

/**
 * Brings what answers searches up to date and waits for it (the start, and tests): the built-in
 * index unless an external one answers with no fallback kept, and the shared index's turn.
 */
export const keepEverythingCurrent = async (deps: SearchDeps): Promise<void> => {
  await answeringIndex(deps);
  await deps.state.running;
  await deps.external?.shared.running;
};

/** Hits, best first, that the viewer may see now; `building` until the first build ends. */
export type SearchAnswer =
  | {
      status: "ready";
      revision: CatalogueRevision;
      hits: SearchHit[];
      /** The engine had more than `SEARCH_LIMIT` matches: only the best were kept. */
      capped: boolean;
    }
  | { status: "building" };

/**
 * Searches the index (142): the engine is asked only about the workspaces the viewer may search,
 * then every hit is read again through the catalogue with the viewer, and the ones it doesn't
 * return are dropped. `building` tells the caller to use `LIKE` (142's fallback).
 */
export const searchItems = async (
  deps: SearchDeps,
  view: SearchViewRepository,
  query: ItemSearch,
): Promise<SearchAnswer> => {
  const text = query.q.trim();
  if (text.length > SEARCH_QUERY_MAX) throw new InvalidSearchError(SEARCH_QUERY_MAX);
  const answering = await answeringIndex(deps);
  if (!answering) return { status: "building" };
  const { index } = answering;
  let revision = answering.revision;
  const workspaceIds = await view.allowedWorkspaceIds(query.workspace ?? null);
  if (workspaceIds.length === 0 || text === "")
    return { status: "ready", revision, hits: [], capped: false };
  let found: SearchHit[];
  try {
    // One more than the limit, to tell more than `SEARCH_LIMIT` matches from exactly that many.
    found = await index.search({
      text,
      workspaceIds,
      types: query.types?.length ? query.types : undefined,
      limit: SEARCH_LIMIT + 1,
    });
  } catch (error) {
    if (error instanceof SearchFallsBackToLike) return { status: "building" };
    throw error;
  }
  revision = answering.revisionAfter?.() ?? revision;
  const capped = found.length > SEARCH_LIMIT;
  const hits = found.slice(0, SEARCH_LIMIT);
  if (hits.length === 0) return { status: "ready", revision, hits, capped };
  const visible = await view.visibleItemIds(
    hits.map((hit) => hit.id),
    workspaceIds,
  );
  return { status: "ready", revision, hits: hits.filter((hit) => visible.has(hit.id)), capped };
};

/**
 * The ids a search of each type would start from (142): every type's best `SEARCH_LIMIT`, for the
 * catalogue's type counts, so a type's count is what choosing it lists. Not read again here: the
 * count query applies the viewer and the allowed workspaces itself.
 */
export const matchedIdsByType = async (
  deps: SearchDeps,
  view: SearchViewRepository,
  query: Omit<ItemSearch, "types">,
  types: readonly ItemType[],
): Promise<{ status: "ready"; ids: string[] } | { status: "building" }> => {
  const text = query.q.trim();
  if (text.length > SEARCH_QUERY_MAX) throw new InvalidSearchError(SEARCH_QUERY_MAX);
  const answering = deps.external ? await answeringIndex(deps) : builtinAnswering(deps);
  if (!answering) return { status: "building" };
  const { index } = answering;
  const workspaceIds = await view.allowedWorkspaceIds(query.workspace ?? null);
  if (workspaceIds.length === 0 || text === "") return { status: "ready", ids: [] };
  const ids = new Set<string>();
  try {
    for (const type of types)
      for (const hit of await index.search({
        text,
        workspaceIds,
        types: [type],
        limit: SEARCH_LIMIT,
      }))
        ids.add(hit.id);
  } catch (error) {
    if (error instanceof SearchFallsBackToLike) return { status: "building" };
    throw error;
  }
  return { status: "ready", ids: [...ids] };
};

/**
 * The snippets of the hits that matched in their files (144), by item id: called with one page's
 * hits, after the catalogue read them with the viewer, and read again through the viewer here.
 */
export const snippetsOf = async (
  view: SearchViewRepository,
  hits: readonly SearchHit[],
): Promise<Record<string, ContentSnippet>> => {
  const wanted = hits.filter((hit) => hit.contentsTerms?.length);
  if (wanted.length === 0) return {};
  const texts = await view.listedTexts(wanted.map((hit) => hit.id));
  const snippets: Record<string, ContentSnippet> = {};
  for (const hit of wanted) {
    const snippet = snippetOf(texts.get(hit.id) ?? [], hit.contentsTerms ?? []);
    if (snippet) snippets[hit.id] = snippet;
  }
  return snippets;
};

type HitCursor = { o: number; r: number; i: string };

/**
 * One page of ranked hits (142: Best match pages by rank offset). The cursor carries the revision
 * it was made under; one from another revision starts again at the top, as the ranks moved.
 */
export const pageOfHits = (
  answer: { revision: CatalogueRevision; hits: readonly SearchHit[] },
  cursor: string | undefined,
  size: number,
): { hits: SearchHit[]; next: string | null } => {
  let offset = 0;
  if (cursor && cursor.length <= 256) {
    try {
      const read = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as HitCursor;
      if (
        Number.isSafeInteger(read.o) &&
        read.o > 0 &&
        read.r === answer.revision.revision &&
        read.i === answer.revision.instance
      )
        offset = read.o;
    } catch {
      // Not a cursor: the top.
    }
  }
  const hits = answer.hits.slice(offset, offset + size);
  const end = offset + hits.length;
  const next =
    end < answer.hits.length
      ? Buffer.from(
          JSON.stringify({ o: end, r: answer.revision.revision, i: answer.revision.instance }),
          "utf8",
        ).toString("base64url")
      : null;
  return { hits, next };
};
