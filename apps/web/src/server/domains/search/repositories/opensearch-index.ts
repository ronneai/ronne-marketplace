import {
  type ExternalSearchIndex,
  SearchEngineFailure,
  type SearchEngineInspection,
} from "../models/external-search";
import {
  foldTerm,
  MATCH_FIELDS,
  type MatchField,
  type SearchDocument,
  type SearchHit,
  type SearchQuery,
  WORD_SEPARATOR,
} from "../models/search";
import { type EngineSend, failureOfStatus } from "./engine-request";

/**
 * OpenSearch's and Elasticsearch's connector (206): one adapter on their REST API, the flavour the
 * engine 205 chose and checked against what the cluster says it is. No client library: the handful
 * of calls Ronne makes are the same in both, and each client would be pinned to its own engine.
 */
export type OpenSearchFlavour = "opensearch" | "elasticsearch";

/**
 * The mapping's version, in the index's `_meta` and in 205's index key: a change here makes 205
 * build the index again (Built-in answering meanwhile), which `ensure` creates afresh.
 */
export const OPENSEARCH_MAPPING_VERSION = 1;

/** One typo from five letters, as the built-in engine (142): `AUTO:low,high`. */
const FUZZINESS = "AUTO:5,1000";

/** The fields searched, their boosts as the built-in engine's (142), and what each match is. */
const FIELDS: readonly { field: string; boost: number; match: MatchField }[] = [
  { field: "name", boost: 8, match: "name" },
  { field: "aliases", boost: 8, match: "alias" },
  { field: "keywords", boost: 4, match: "keywords" },
  { field: "description", boost: 1, match: "description" },
  { field: "contents", boost: 0.5, match: "contents" },
];

/**
 * At least this many hits are read, ranked here by the best field matched, then the score; more
 * when the caller asks for more (205 asks one over `SEARCH_LIMIT`, to know a search was capped:
 * witness, task 3), up to the engines' default window.
 */
const MIN_HITS = 1000;
/** The write alias's suffix: an index name is at most 100 characters (205), so it always fits. */
export const WRITE_ALIAS_SUFFIX = ".ronne-write";
const MAX_HITS = 10_000;
/** A batch's writes may take longer than a read. */
const WRITE_TIMEOUT_MS = 60_000;
/**
 * Highlight marks from Unicode's private use area: an item's text could hold them, but then only
 * its own snippet's marks would be wrong. Control characters are trimmed by the engine at a
 * fragment's end.
 */
const MARK_START = "\uE000";
const MARK_END = "\uE001";

/**
 * Splits words as the built-in engine and 144's snippets do (`WORD_SEPARATOR`), and folds accents
 * and case: the Java pattern is the same classes, white space and Unicode separators and
 * punctuation.
 */
const slowlogOff = { warn: "-1", info: "-1", debug: "-1", trace: "-1" };

export const OPENSEARCH_SETTINGS = {
  // No ingest pipeline, whatever an index template says: the create request's settings win, and
  // a pipeline could send the documents elsewhere (witness, task 3).
  // One shard, whatever a template says (witness, task 3): scores are counted per shard, so more
  // would rank Ronne's hits by the other documents beside them. No slow log: it would copy the
  // documents, file text included, and readers' words into the engine's own log.
  index: {
    default_pipeline: "_none",
    final_pipeline: "_none",
    number_of_shards: 1,
    indexing: { slowlog: { source: false, threshold: { index: slowlogOff } } },
    search: { slowlog: { threshold: { query: slowlogOff, fetch: slowlogOff } } },
  },
  analysis: {
    tokenizer: {
      ronne_words: {
        type: "pattern",
        pattern: "[\\s\\p{Z}\\p{P}]+",
        flags: "UNICODE_CHARACTER_CLASS",
      },
    },
    analyzer: {
      ronne_text: {
        type: "custom",
        tokenizer: "ronne_words",
        filter: ["lowercase", "asciifolding"],
      },
    },
  },
};

const text = { type: "text", analyzer: "ronne_text" } as const;

export const openSearchMapping = (instanceId: string) => ({
  _meta: { ronne: { instance: instanceId, mapping: OPENSEARCH_MAPPING_VERSION } },
  dynamic: "strict",
  // The files' text is stored for highlighting only, never kept in `_source` (144's cap applies).
  _source: { excludes: ["contents"] },
  properties: {
    id: { type: "keyword" },
    name: text,
    aliases: text,
    keywords: text,
    description: text,
    contents: { ...text, store: true },
    workspace: { type: "keyword" },
    type: { type: "keyword" },
    fingerprint: { type: "keyword", index: false },
  },
});

/**
 * The same settings or mapping, as the engine answers them: key order ignored, and values compared
 * as text (settings come back as strings). Anything added, missing or changed is a difference.
 */
export const sameShape = (found: unknown, sent: unknown): boolean => {
  if (Array.isArray(sent))
    return (
      Array.isArray(found) &&
      found.length === sent.length &&
      sent.every((value, i) => sameShape(found[i], value))
    );
  if (sent !== null && typeof sent === "object") {
    if (found === null || typeof found !== "object" || Array.isArray(found)) return false;
    const keys = Object.keys(sent);
    const foundKeys = Object.keys(found);
    return (
      foundKeys.length === keys.length &&
      keys.every(
        (key) =>
          Object.hasOwn(found, key) &&
          sameShape(
            (found as Record<string, unknown>)[key],
            (sent as Record<string, unknown>)[key],
          ),
      )
    );
  }
  return found !== null && typeof found !== "object" && String(found) === String(sent);
};

type Version = { flavour: OpenSearchFlavour; number: string; major: number; minor: number };

/** The flavour and version `GET /` reports, or null for an answer neither engine gives. */
export const versionOf = (body: unknown): Version | null => {
  const version = (body as { version?: { number?: unknown; distribution?: unknown } } | null)
    ?.version;
  if (!version || typeof version.number !== "string") return null;
  const [major, minor] = version.number.split(".").map((part) => Number.parseInt(part, 10));
  if (!Number.isInteger(major) || !Number.isInteger(minor)) return null;
  return {
    flavour: version.distribution === "opensearch" ? "opensearch" : "elasticsearch",
    number: version.number,
    major: major as number,
    minor: minor as number,
  };
};

/** The versions 206 supports (SPEC): OpenSearch 3 and 2.19+, Elasticsearch 9 and 8.19+. */
export const isSupported = (version: Version, flavour: OpenSearchFlavour): boolean => {
  if (version.flavour !== flavour) return false;
  const [current, previous] = flavour === "opensearch" ? [3, 2] : [9, 8];
  return version.major === current || (version.major === previous && version.minor >= 19);
};

/**
 * The index's settings: OPENSEARCH_SETTINGS, and on OpenSearch no search pipeline either (Elasticsearch has
 * none, and refuses the setting), whatever an index template says.
 */
const settingsOf = (flavour: OpenSearchFlavour) =>
  flavour === "opensearch"
    ? {
        ...OPENSEARCH_SETTINGS,
        index: {
          ...OPENSEARCH_SETTINGS.index,
          search: { ...OPENSEARCH_SETTINGS.index.search, default_pipeline: "_none" },
        },
      }
    : OPENSEARCH_SETTINGS;

type Marker = { instance?: unknown; mapping?: unknown };

const markerOf = (mappings: unknown, index: string): Marker | null => {
  const found = (
    mappings as Record<string, { mappings?: { _meta?: { ronne?: Marker } } }> | null
  )?.[index];
  return found?.mappings?._meta?.ronne ?? null;
};

const stringsOf = (value: readonly string[]) => [...value];

const bodyOf = (document: SearchDocument) => ({
  id: document.id,
  name: document.name,
  aliases: stringsOf(document.aliases),
  keywords: stringsOf(document.keywords),
  description: document.description,
  ...(document.contents === undefined ? {} : { contents: document.contents }),
  workspace: document.workspaceId,
  type: document.type,
  fingerprint: document.fingerprint,
});

/** One word's clause: in any field, as written with one typo from five letters, or by its start. */
const wordClause = (word: string, last: boolean) => ({
  bool: {
    should: FIELDS.flatMap(({ field, boost }) => [
      {
        match: {
          [field]: { query: word, fuzziness: FUZZINESS, fuzzy_transpositions: false, boost },
        },
      },
      ...(last ? [{ match_bool_prefix: { [field]: { query: word, boost } } }] : []),
    ]),
    minimum_should_match: 1,
  },
});

/** The query (206): every word in some field, the last also by its start, in the workspaces given. */
export const searchBody = (query: SearchQuery) => {
  const { text: words, workspaceIds, types } = query;
  const list = words.split(WORD_SEPARATOR).filter((word) => word !== "");
  return {
    size: Math.min(Math.max(query.limit, MIN_HITS), MAX_HITS),
    track_total_hits: false,
    _source: ["name"],
    query: {
      bool: {
        must: list.map((word, i) => wordClause(word, i === list.length - 1)),
        // Always sent (206's rule): an engine never answers for a workspace the reader can't see.
        filter: [
          { terms: { workspace: [...workspaceIds] } },
          ...(types?.length ? [{ terms: { type: [...types] } }] : []),
        ],
      },
    },
    highlight: {
      pre_tags: [MARK_START],
      post_tags: [MARK_END],
      require_field_match: true,
      fields: {
        name: { number_of_fragments: 0 },
        aliases: { number_of_fragments: 0 },
        keywords: { number_of_fragments: 0 },
        description: { number_of_fragments: 1, fragment_size: 1 },
        // Every matched word in the files, for 144's snippets: Ronne cuts the snippet itself.
        contents: { number_of_fragments: 20, fragment_size: 80 },
      },
    },
  };
};

export type RawHit = {
  _id: string;
  _score: number | null;
  _source?: { name?: string };
  highlight?: Record<string, string[]>;
};

const MARKED = new RegExp(`${MARK_START}([^${MARK_END}]*)${MARK_END}`, "g");

/** The hits as the built-in engine ranks them (142): best field matched, the score, then the name. */
export const hitsOf = (raw: readonly RawHit[], limit: number): SearchHit[] => {
  const ranked = raw.map((hit) => {
    const highlighted = hit.highlight ?? {};
    const matches = MATCH_FIELDS.filter((match) =>
      FIELDS.some((f) => f.match === match && (highlighted[f.field]?.length ?? 0) > 0),
    );
    const contentsTerms = [
      ...new Set(
        (highlighted.contents ?? []).flatMap((fragment) =>
          [...fragment.matchAll(MARKED)]
            .map((found) => foldTerm(found[1] ?? ""))
            .filter((term) => term !== ""),
        ),
      ),
    ];
    return {
      id: hit._id,
      name: hit._source?.name ?? "",
      score: hit._score ?? 0,
      matches,
      contentsTerms,
      tier: MATCH_FIELDS.indexOf(matches[0] ?? "contents"),
    };
  });
  ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      b.score - a.score ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  return ranked.slice(0, limit).map(({ id, matches, contentsTerms }) => ({
    id,
    matches,
    ...(contentsTerms.length > 0 ? { contentsTerms } : {}),
  }));
};

/** A read that must answer: anything but a 2xx is a failure by kind. */
const expectOk = (answer: { status: number; body: unknown }) => {
  const failure = failureOfStatus(answer.status);
  if (failure) throw failure;
  if (answer.status < 200 || answer.status >= 300) throw new SearchEngineFailure("failed");
  return answer.body;
};

/**
 * A `_bulk` answer with an item that failed: refused, never half taken silently. Only a delete of
 * a document that was gone already (`not_found`) is no failure; any other 404 is a missing index or
 * alias (witness, task 3).
 */
const bulkFailed = (body: unknown, indexName: string): boolean => {
  const items =
    (body as { items?: Record<string, { status?: number; result?: string; _index?: string }>[] })
      ?.items ?? [];
  return items.some((item) =>
    Object.entries(item).some(
      ([kind, action]) =>
        // Landed in another index (a pipeline, an alias someone changed): never a success.
        (action._index !== undefined && action._index !== indexName) ||
        ((body as { errors?: unknown }).errors === true &&
          (action.status ?? 500) >= 300 &&
          !(kind === "delete" && action.status === 404 && action.result === "not_found")),
    ),
  );
};

export const openSearchIndex = (
  send: EngineSend,
  flavour: OpenSearchFlavour,
  indexName: string,
): ExternalSearchIndex => {
  const index = `/${encodeURIComponent(indexName)}`;
  /** OpenSearch's search pipelines run on none of Ronne's searches (witness, task 3). */
  const searchPath = `${index}/_search${flavour === "opensearch" ? "?search_pipeline=_none" : ""}`;
  /**
   * Writes go through this alias, with `require_alias` (witness, task 3's re-check): deleting the
   * index deletes it too, so a write that comes after, even between the check and the `_bulk`, is
   * refused instead of making the engine create an index of its own with no marker.
   */
  const aliasName = `${indexName}${WRITE_ALIAS_SUFFIX}`;
  const alias = `/${encodeURIComponent(aliasName)}`;

  const version = async (): Promise<Version> => {
    const found = versionOf(expectOk(await send({ method: "GET", path: "/" })));
    if (!found) throw new SearchEngineFailure("bad_answer");
    return found;
  };

  /** The index's marker, null when there's no index; `{}` for an index with none. */
  const marker = async (): Promise<Marker | null> => {
    const answer = await send({ method: "GET", path: `${index}/_mapping` });
    if (answer.status === 404) return null;
    return markerOf(expectOk(answer), indexName) ?? {};
  };

  const create = async (instanceId: string) => {
    const answer = await send({
      method: "PUT",
      path: index,
      body: { settings: settingsOf(flavour), mappings: openSearchMapping(instanceId) },
      timeoutMs: WRITE_TIMEOUT_MS,
    });
    // Another process created it first: checked again by the caller.
    if (answer.status === 400) return false;
    expectOk(answer);
    return true;
  };

  const drop = async () => {
    const answer = await send({ method: "DELETE", path: index, timeoutMs: WRITE_TIMEOUT_MS });
    if (answer.status !== 404) expectOk(answer);
  };

  /** The instance `ensure` made or found the index for: writes check it's still that one. */
  let owner: string | null = null;

  /**
   * The index is as Ronne made it (witness, task 3): no ingest or search pipeline (none set, or
   * `_none`), which could change or send away what's written or answered, and no alias but its
   * write alias.
   */
  const untouched = async () => {
    const answer = await send({ method: "GET", path: `${index}/_settings` });
    if (answer.status === 404) return true;
    const settings = (
      expectOk(answer) as Record<
        string,
        {
          settings?: {
            index?: {
              default_pipeline?: unknown;
              final_pipeline?: unknown;
              search?: { default_pipeline?: unknown };
            };
          };
        }
      > | null
    )?.[indexName]?.settings?.index;
    const pipelines = [
      settings?.default_pipeline,
      settings?.final_pipeline,
      settings?.search?.default_pipeline,
    ];
    if (!pipelines.every((pipeline) => pipeline === undefined || pipeline === "_none"))
      return false;
    // Its analysis and mapping exactly as Ronne sent them (witness, task 3): an index template's
    // settings merge into the index Ronne creates, and a default search analyzer, a key added to
    // its tokenizer or a field added to its mapping could change every answer.
    if (
      !sameShape(
        (settings as { analysis?: unknown } | undefined)?.analysis,
        OPENSEARCH_SETTINGS.analysis,
      )
    )
      return false;
    // Its scoring as Ronne made it: a template's similarity would rank the hits another way.
    if ((settings as { similarity?: unknown } | undefined)?.similarity !== undefined) return false;
    const mapping = await send({ method: "GET", path: `${index}/_mapping` });
    if (mapping.status === 404) return true;
    const { _meta: _, ...found } =
      (expectOk(mapping) as Record<string, { mappings?: Record<string, unknown> }> | null)?.[
        indexName
      ]?.mappings ?? {};
    const { _meta: __, ...sent } = openSearchMapping("");
    if (!sameShape(found, sent)) return false;
    // No alias but its write alias (witness, task 3): one an index template added would read its
    // documents, file text included, under a name Ronne doesn't know.
    const aliases = await send({ method: "GET", path: `${index}/_alias` });
    if (aliases.status === 404) return true;
    const names = Object.keys(
      (expectOk(aliases) as Record<string, { aliases?: Record<string, unknown> }> | null)?.[
        indexName
      ]?.aliases ?? {},
    );
    return names.every((name) => name === aliasName);
  };

  /**
   * Where the write alias points (witness, task 3's second re-check): `ours` only when it's on
   * this index and no other, `missing` when there's none, `elsewhere` otherwise (moved, or made by
   * someone else on another index), which writes must never follow.
   */
  const aliasTarget = async (): Promise<"ours" | "missing" | "elsewhere"> => {
    const answer = await send({ method: "GET", path: `/_alias/${encodeURIComponent(aliasName)}` });
    if (answer.status === 404) return "missing";
    const holders = Object.keys((expectOk(answer) as Record<string, unknown> | null) ?? {});
    return holders.length === 1 && holders[0] === indexName ? "ours" : "elsewhere";
  };

  /**
   * Ronne's index found or made: its write alias put on it (again: idempotent), then owned. An
   * alias of that name on another index is refused, never joined.
   */
  const own = async (instanceId: string) => {
    if ((await aliasTarget()) === "elsewhere" || !(await untouched()))
      throw new SearchEngineFailure("foreign_index");
    const answer = await send({
      method: "PUT",
      path: `${index}/_alias/${encodeURIComponent(aliasName)}`,
      // Its write index: the engine then refuses another one on the alias (witness, task 3).
      body: { is_write_index: true },
      timeoutMs: WRITE_TIMEOUT_MS,
    });
    if (answer.status === 404) throw new SearchEngineFailure("failed");
    expectOk(answer);
    owner = instanceId;
  };

  /**
   * Before each write (witness, task 3): the index must still be Ronne's, with this mapping. One
   * deleted meanwhile would be created again by the engine's next write, with its own mapping, no
   * marker and the files' text in its source, and then answer searches.
   */
  const stillOurs = async () => {
    const found = await marker();
    if (found === null) throw new SearchEngineFailure("failed");
    if (
      found.mapping !== OPENSEARCH_MAPPING_VERSION ||
      (owner !== null && found.instance !== owner) ||
      typeof found.instance !== "string"
    )
      throw new SearchEngineFailure("foreign_index");
    const target = await aliasTarget();
    if (target === "missing") throw new SearchEngineFailure("failed");
    if (target === "elsewhere" || !(await untouched()))
      throw new SearchEngineFailure("foreign_index");
  };

  const bulk = async (lines: unknown[]) => {
    if (lines.length === 0) return;
    await stillOurs();
    // Searchable when it returns (205's contract): the next search finds the change.
    const body = expectOk(
      await send({
        method: "POST",
        path: `${alias}/_bulk?refresh=wait_for&require_alias=true&pipeline=_none`,
        ndjson: lines,
        timeoutMs: WRITE_TIMEOUT_MS,
      }),
    );
    if (bulkFailed(body, indexName)) throw new SearchEngineFailure("failed");
  };

  return {
    kind: "shared",
    supports: { snippets: true },

    ensure: async (instanceId) => {
      if (!isSupported(await version(), flavour))
        throw new SearchEngineFailure("unsupported_version");
      for (let attempt = 0; attempt < 2; attempt++) {
        const found = await marker();
        if (found === null) {
          if (await create(instanceId)) {
            await own(instanceId);
            return;
          }
          continue;
        }
        if (found.instance !== instanceId) throw new SearchEngineFailure("foreign_index");
        if (found.mapping === OPENSEARCH_MAPPING_VERSION) {
          await own(instanceId);
          return;
        }
        // An older mapping of this instance's: 205's key changed with the version, so Built-in
        // answers while it's built again here, from nothing.
        if (typeof found.mapping === "number" && found.mapping < OPENSEARCH_MAPPING_VERSION) {
          await drop();
          if (await create(instanceId)) {
            await own(instanceId);
            return;
          }
          continue;
        }
        // A newer Ronne's mapping: not this version's to write.
        throw new SearchEngineFailure("foreign_index");
      }
      throw new SearchEngineFailure("failed");
    },

    drop,

    inspect: async (instanceId): Promise<SearchEngineInspection> => {
      const found = await version();
      const mark = await marker();
      const ours =
        mark !== null &&
        mark.instance === instanceId &&
        mark.mapping === OPENSEARCH_MAPPING_VERSION &&
        // Its write alias, when there is one, on this index alone; no ingest pipeline.
        (await aliasTarget()) !== "elsewhere" &&
        (await untouched());
      return {
        version: found.number,
        supported: isSupported(found, flavour),
        index: mark === null ? "missing" : ours ? "ours" : "foreign",
      };
    },

    put: async (documents) =>
      bulk(documents.flatMap((document) => [{ index: { _id: document.id } }, bodyOf(document)])),

    remove: async (ids) => bulk(ids.map((id) => ({ delete: { _id: id } }))),

    fingerprints: async () => {
      const found = new Map<string, string>();
      let after: unknown[] | undefined;
      for (;;) {
        const body = expectOk(
          await send({
            method: "POST",
            path: searchPath,
            body: {
              size: 1000,
              track_total_hits: false,
              _source: false,
              docvalue_fields: ["fingerprint"],
              sort: [{ id: "asc" }],
              ...(after ? { search_after: after } : {}),
            },
          }),
        ) as {
          hits?: {
            hits?: { _id: string; sort?: unknown[]; fields?: { fingerprint?: string[] } }[];
          };
        };
        const hits = body.hits?.hits ?? [];
        for (const hit of hits) found.set(hit._id, hit.fields?.fingerprint?.[0] ?? "");
        if (hits.length < 1000) return found;
        after = hits.at(-1)?.sort;
        if (!after) throw new SearchEngineFailure("bad_answer");
      }
    },

    stats: async () => {
      const counted = expectOk(await send({ method: "GET", path: `${index}/_count` })) as {
        count?: unknown;
      };
      if (typeof counted.count !== "number") throw new SearchEngineFailure("bad_answer");
      const stats = expectOk(await send({ method: "GET", path: `${index}/_stats/store` })) as {
        _all?: { primaries?: { store?: { size_in_bytes?: unknown } } };
      };
      const bytes = stats._all?.primaries?.store?.size_in_bytes;
      return { documents: counted.count, bytes: typeof bytes === "number" ? bytes : null };
    },

    search: async (query) => {
      if (query.workspaceIds.length === 0 || query.limit <= 0) return [];
      if (!query.text.split(WORD_SEPARATOR).some((word) => word !== "")) return [];
      const body = expectOk(
        await send({ method: "POST", path: searchPath, body: searchBody(query) }),
      ) as { hits?: { hits?: RawHit[] } };
      return hitsOf(body.hits?.hits ?? [], query.limit);
    },
  };
};
