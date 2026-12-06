import { formatItemName, ITEM_TYPES, type ItemType, parseItemName } from "@ronneai/core";
import { rendererById } from "@ronneai/core/render";
import type { RateLimitStore } from "../../../rate-limit/rate-limiter";
import { requirePermission } from "../../identity/models/permissions";
import type { ContentSnippet, MatchField, SearchHit } from "../../search/models/search";
import { type ItemSearch, pageOfHits, type SearchAnswer } from "../../search/services/search";
import { SearchRateLimitedError } from "../exceptions/errors";
import {
  type CatalogueCursor,
  type CatalogueEntry,
  type CatalogueSort,
  type DependencyFacts,
  factsOf,
} from "../models/catalogue";
import { SEARCH_PERSON_LIMIT } from "../models/search-limit";
import type { CatalogueRepository } from "../repositories/catalogue-repository";
import type { ScopeActor } from "./scopes";

/**
 * The catalogue and the home page's lists (feature 018). Everyone signed in reads them; 019's API
 * reuses this service. Only items with a published version are listed.
 */
export type CatalogueDeps = {
  catalogue: CatalogueRepository;
  /**
   * The search index (142), as the viewer may search it: with it, a query is answered from the
   * index (the `LIKE` query until its first build ends); without it (the pickers), from `LIKE`.
   */
  search?: (query: ItemSearch) => Promise<SearchAnswer>;
  /** The snippets of one page's hits that matched in their files (144); given with `search`. */
  snippets?: (hits: readonly SearchHit[]) => Promise<Readonly<Record<string, ContentSnippet>>>;
  /** Each type's best matches, for the type counts (142); given with `search`. */
  matchedIdsByType?: (
    query: Omit<ItemSearch, "types">,
    types: readonly ItemType[],
  ) => Promise<{ status: "ready"; ids: string[] } | { status: "building" }>;
  /**
   * Where searches with words are counted (210): the catalogue page and the API give it; the
   * pickers, which only look in the database for an item to depend on, don't.
   */
  limits?: RateLimitStore;
  now?: () => number;
};

/** The catalogue's orders: Best match (`relevance`, 142) is only for a query. */
export type CatalogueOrder = CatalogueSort | "relevance";

export const CATALOGUE_PAGE_SIZE = 24;
export const HOME_LIST_SIZE = 6;
export const CATALOGUE_SEARCH_MAX_LENGTH = 100;
/** The most items one API page returns (019, MVP §11). */
export const API_PAGE_MAX = 100;

export type CatalogueQuery = {
  q?: string;
  /** One type, or several (owner, 2026-10-02): any of them. */
  type?: string | readonly string[];
  scope?: string;
  /** A workspace's name (090). */
  workspace?: string;
  /** A renderer id (026). */
  tool?: string;
  /** Only the reader's favorites (125): `1` or true; ignored for anyone not signed in. */
  favorites?: string | boolean;
  sort?: string;
  cursor?: string;
};

export type CataloguePage = {
  entries: CatalogueEntry[];
  nextCursor: string | null;
  /** Every type, with how many items match the search, scope and workspace. */
  typeCounts: { type: ItemType; count: number }[];
  /** The scopes that hold items, for the scope filter. */
  scopes: string[];
  /**
   * Every workspace the reader can see, their personal one first (114), then `global`, for the
   * workspace filter (090).
   */
  workspaces: string[];
  /** The reader's own personal workspace's name, labelled Personal in the filter (114). */
  personal: string | null;
  /** More than the best 1,000 matched the query: only those are listed (142). */
  capped: boolean;
  /** Too many searches in a minute (210): nothing is listed, and the page says to wait. */
  rateLimited: boolean;
  /** Where each listed item matched in its files (144), by id; empty without the index. */
  snippets: Readonly<Record<string, ContentSnippet>>;
  /** The query as it was understood: unknown types and sorts are dropped. */
  query: {
    q: string;
    /** The types asked for, in the order of ITEM_TYPES; none means every type. */
    types: ItemType[];
    scope: string | null;
    workspace: string | null;
    tool: string | null;
    /** Only the reader's favorites (125). */
    favorites: boolean;
    sort: CatalogueOrder;
  };
};

const encodeCursor = (cursor: CatalogueCursor) =>
  Buffer.from(JSON.stringify(cursor)).toString("base64url");

/** A cursor from the URL, or undefined when it's missing, malformed, or for another sort. */
const decodeCursor = (value: string | undefined, sort: CatalogueSort) => {
  if (!value) return undefined;
  try {
    const cursor = JSON.parse(Buffer.from(value, "base64url").toString()) as CatalogueCursor;
    if (cursor.sort !== sort || typeof cursor.installable !== "boolean") return undefined;
    if (
      cursor.sort === "recent" &&
      (typeof cursor.id !== "string" || Number.isNaN(Date.parse(cursor.lastPublishedAt)))
    )
      return undefined;
    if (
      cursor.sort === "installs" &&
      (typeof cursor.id !== "string" || !Number.isFinite(cursor.installs))
    )
      return undefined;
    if (
      cursor.sort === "name" &&
      (typeof cursor.scope !== "string" ||
        typeof cursor.name !== "string" ||
        typeof cursor.id !== "string")
    )
      return undefined;
    return cursor;
  } catch {
    return undefined;
  }
};

const cursorOf = (entry: CatalogueEntry, sort: CatalogueSort): CatalogueCursor =>
  sort === "recent"
    ? {
        sort,
        installable: entry.installable,
        lastPublishedAt: entry.lastPublishedAt.toISOString(),
        id: entry.id,
      }
    : sort === "installs"
      ? { sort, installable: entry.installable, installs: entry.downloadCount, id: entry.id }
      : {
          sort,
          installable: entry.installable,
          scope: entry.scope,
          name: entry.name,
          id: entry.id,
        };

/** A page of published items, without the catalogue page's type counts and scopes: 019's API. */
export type CatalogueSearch = {
  entries: CatalogueEntry[];
  nextCursor: string | null;
  /** Where each item matched (142), by id; null when the search didn't use the index. */
  matches: Readonly<Record<string, readonly MatchField[]>> | null;
  /**
   * Where each item on the page matched in its files (144), by id: only for those that did, and
   * only when the search used the index.
   */
  snippets: Readonly<Record<string, ContentSnippet>> | null;
  /** More than the best `SEARCH_LIMIT` matched: only those are listed (142). */
  capped: boolean;
  /** The order the page is in: `relevance` only with a query. */
  sort: CatalogueOrder;
};

/** What `searchCatalogue` takes: one `CatalogueFilter` page, plus the cursor and the order. */
export type CatalogueSearchQuery = {
  q?: string;
  type?: ItemType | null;
  /** Any of these types: 031's picker and the catalogue's Filters (with `installable`, only those). */
  types?: readonly ItemType[];
  installable?: boolean;
  scope?: string | null;
  workspace?: string | null;
  tool?: string | null;
  /** Only items this user has favorited (125): set for the catalogue page, not the API. */
  favoriteOf?: string | null;
  /** Best match (`relevance`) by default with a query, Recent without one (142). */
  sort?: CatalogueOrder;
  cursor?: string;
  limit?: number;
  /** Only what an item in this workspace may depend on (093): set by the pickers, not the API. */
  dependableFrom?: string | null;
};

/** The order asked for, as it applies: `relevance` with a query only, the default then (142). */
const orderOf = (sort: CatalogueOrder | undefined, q: string): CatalogueOrder => {
  if (sort === "relevance" || sort === undefined) return q ? "relevance" : "recent";
  return sort;
};

/** The repository's filter for a search page, without the text: the index's matches stand for it. */
const filterOf = (query: CatalogueSearchQuery) => ({
  type: query.type ?? undefined,
  types: query.types,
  installable: query.installable,
  scope: query.scope ?? undefined,
  workspace: query.workspace ?? undefined,
  tool: query.tool ?? undefined,
  dependableFrom: query.dependableFrom,
  favoriteOf: query.favoriteOf ?? undefined,
});

/** The types the engine is asked about: `type` and `types` both apply, as in the repository. */
const engineTypes = (query: CatalogueSearchQuery): readonly ItemType[] | undefined => {
  const { type, types } = query;
  if (type && types) return types.includes(type) ? [type] : [];
  return type ? [type] : types;
};

/**
 * Counts a search with words against its person's minute (210), or throws
 * `SearchRateLimitedError` when they've used it: then nothing is asked of the index or the
 * database. Without words, or without `limits` (the pickers), nothing is counted.
 */
const countSearch = async (deps: CatalogueDeps, actor: ScopeActor, q: string): Promise<void> => {
  if (!q || !deps.limits || !actor.user) return;
  const decision = await deps.limits.consume(
    [{ limit: SEARCH_PERSON_LIMIT, key: actor.user.id }],
    (deps.now ?? Date.now)(),
  );
  if (!decision.allowed) throw new SearchRateLimitedError(decision.retryAfterSeconds);
};

export const searchCatalogue = async (
  deps: CatalogueDeps,
  actor: ScopeActor,
  query: CatalogueSearchQuery,
): Promise<CatalogueSearch> => {
  requirePermission(actor.user, "account.manage_own");
  const q = (query.q ?? "").trim();
  await countSearch(deps, actor, q);
  const order = orderOf(query.sort, q);
  const limit = Math.min(Math.max(query.limit ?? CATALOGUE_PAGE_SIZE, 1), API_PAGE_MAX);
  const answer =
    q && deps.search
      ? await deps.search({
          q,
          workspace: query.workspace ?? null,
          types: engineTypes(query),
        })
      : null;

  if (answer?.status === "ready") {
    const ids = answer.hits.map((hit) => hit.id);
    const matches = Object.fromEntries(answer.hits.map((hit) => [hit.id, hit.matches]));
    const base = { matches, capped: answer.capped, sort: order };
    if (ids.length === 0) return { entries: [], nextCursor: null, snippets: {}, ...base };
    // Snippets for the page only (144), after the catalogue read its entries with the viewer.
    const hitOf = new Map(answer.hits.map((hit) => [hit.id, hit]));
    const snippetsFor = async (entries: readonly CatalogueEntry[]) =>
      deps.snippets ? deps.snippets(entries.flatMap((entry) => hitOf.get(entry.id) ?? [])) : {};
    if (order === "relevance") {
      // Best match: the engine's order, kept to the matches every other filter lets through, paged
      // by rank offset with the revision in the cursor.
      const rows = await deps.catalogue.list({
        ...filterOf(query),
        ids,
        sort: "recent",
        limit: ids.length,
      });
      const found = new Map(rows.map((row) => [row.id, row]));
      const page = pageOfHits(
        { revision: answer.revision, hits: answer.hits.filter((hit) => found.has(hit.id)) },
        query.cursor,
        limit,
      );
      const entries = page.hits.flatMap((hit) => found.get(hit.id) ?? []);
      return { entries, nextCursor: page.next, snippets: await snippetsFor(entries), ...base };
    }
    // Recent, Most installed and Name order the matches in the database, with their own cursors.
    const rows = await deps.catalogue.list({
      ...filterOf(query),
      ids,
      sort: order,
      after: decodeCursor(query.cursor, order),
      limit: limit + 1,
    });
    const entries = rows.slice(0, limit);
    const last = entries.at(-1);
    return {
      entries,
      nextCursor: rows.length > limit && last ? encodeCursor(cursorOf(last, order)) : null,
      snippets: await snippetsFor(entries),
      ...base,
    };
  }

  // No query, or the index isn't built yet (142's fallback): `LIKE`, Best match as Recent.
  const sort: CatalogueSort = order === "relevance" ? "recent" : order;
  const rows = await deps.catalogue.list({
    ...filterOf(query),
    search: q || undefined,
    sort,
    after: decodeCursor(query.cursor, sort),
    limit: limit + 1,
  });
  const entries = rows.slice(0, limit);
  const last = entries.at(-1);
  return {
    entries,
    nextCursor: rows.length > limit && last ? encodeCursor(cursorOf(last, sort)) : null,
    matches: null,
    snippets: null,
    capped: false,
    sort: order,
  };
};

export const browseCatalogue = async (
  deps: CatalogueDeps,
  actor: ScopeActor,
  query: CatalogueQuery,
): Promise<CataloguePage> => {
  const q = (query.q ?? "").trim().slice(0, CATALOGUE_SEARCH_MAX_LENGTH);
  // Several `?type=` values mean any of them; unknown ones are dropped, the order is ITEM_TYPES'.
  const asked = new Set([query.type ?? []].flat());
  const types = ITEM_TYPES.filter((t) => asked.has(t));
  const scope = query.scope?.trim() || null;
  const workspace = query.workspace?.trim() || null;
  const tool = query.tool && rendererById(query.tool) ? query.tool : null;
  const sort: CatalogueOrder | undefined =
    query.sort === "name" ||
    query.sort === "installs" ||
    query.sort === "recent" ||
    query.sort === "relevance"
      ? query.sort
      : undefined;
  // The reader's own favorites (125); a favorite of an item with no installable version is hidden.
  const favorites = (query.favorites === true || query.favorites === "1") && Boolean(actor.user);
  const favoriteOf = favorites ? (actor.user?.id ?? null) : null;
  const search = {
    q,
    types: types.length > 0 ? types : undefined,
    scope,
    workspace,
    tool,
    favoriteOf,
    installable: favorites ? true : undefined,
    sort,
    cursor: query.cursor,
  };
  const lists = async () => {
    const workspaces = await deps.catalogue.workspaces();
    return {
      scopes: await deps.catalogue.scopes(workspace ?? undefined),
      workspaces: workspaces.map((w) => w.name),
      personal: workspaces.find((w) => w.personal)?.name ?? null,
    };
  };
  const understood = { q, types, scope, workspace, tool, favorites };
  let found: CatalogueSearch;
  try {
    found = await searchCatalogue(deps, actor, search);
  } catch (error) {
    if (!(error instanceof SearchRateLimitedError)) throw error;
    // Too many searches (210): nothing listed or counted, the filters still there to change.
    return {
      entries: [],
      nextCursor: null,
      typeCounts: ITEM_TYPES.map((t) => ({ type: t, count: 0 })),
      ...(await lists()),
      capped: false,
      rateLimited: true,
      snippets: {},
      query: { ...understood, sort: orderOf(sort, q) },
    };
  }
  const { entries, nextCursor } = found;
  // With the index, each type counts its own best matches (142): what choosing it would list, as
  // the list asks the engine for the chosen types' best 1,000, not the best 1,000 of all.
  const counted =
    found.matches && deps.matchedIdsByType && q
      ? await deps.matchedIdsByType({ q, workspace }, ITEM_TYPES)
      : null;
  const counts = new Map(
    (
      await deps.catalogue.typeCounts({
        ...(counted?.status === "ready" ? { ids: counted.ids } : { search: q || undefined }),
        scope: scope ?? undefined,
        workspace: workspace ?? undefined,
        tool: tool ?? undefined,
        favoriteOf: favoriteOf ?? undefined,
        installable: favorites ? true : undefined,
      })
    ).map((row) => [row.type, row.count]),
  );
  return {
    entries,
    nextCursor,
    typeCounts: ITEM_TYPES.map((t) => ({ type: t, count: counts.get(t) ?? 0 })),
    ...(await lists()),
    capped: found.capped,
    rateLimited: false,
    snippets: found.snippets ?? {},
    query: { ...understood, sort: found.sort },
  };
};

/**
 * The catalogue's cards for these items (125's shelves), in the order given: the ones the reader
 * sees and that are installable. An id they can't see, or that doesn't exist, is simply missing.
 */
export const entriesOf = async (
  deps: CatalogueDeps,
  actor: ScopeActor,
  ids: readonly string[],
): Promise<CatalogueEntry[]> => {
  requirePermission(actor.user, "account.manage_own");
  const found = new Map(
    (await deps.catalogue.byIds(ids))
      .filter((entry) => entry.installable)
      .map((entry) => [entry.id, entry]),
  );
  return ids.flatMap((id) => {
    const entry = found.get(id);
    return entry ? [entry] : [];
  });
};

export type HomeLists = {
  recent: CatalogueEntry[];
  mostUsed: CatalogueEntry[];
  /** The types with something released, for the links that open the catalogue on one (124). */
  types: ItemType[];
};

/** The home page's lists: recently published and most used, installable items only. */
export const homeLists = async (deps: CatalogueDeps, actor: ScopeActor): Promise<HomeLists> => {
  requirePermission(actor.user, "account.manage_own");
  const recent = await deps.catalogue.list({ sort: "recent", limit: HOME_LIST_SIZE });
  const typeCounts = await deps.catalogue.typeCounts({});
  return {
    recent: recent.filter((entry) => entry.installable),
    mostUsed: await deps.catalogue.mostUsed(HOME_LIST_SIZE),
    // The types that have something released, in the catalogue's order, for Home's links (124).
    types: ITEM_TYPES.filter((type) =>
      typeCounts.some((row) => row.type === type && row.count > 0),
    ),
  };
};

/**
 * The catalogue's facts about each of `names` (`@scope/name`), for an item page's read-only canvas
 * (044). A name that isn't listed, or isn't a name, is left out.
 */
export const dependencyFacts = async (
  deps: CatalogueDeps,
  actor: ScopeActor,
  names: readonly string[],
): Promise<Record<string, DependencyFacts>> => {
  requirePermission(actor.user, "account.manage_own");
  const parsed = names.flatMap((name) => {
    const ref = parseItemName(name);
    return ref ? [ref] : [];
  });
  if (parsed.length === 0) return {};
  return Object.fromEntries(
    (await deps.catalogue.byNames(parsed)).map((entry) => [formatItemName(entry), factsOf(entry)]),
  );
};
