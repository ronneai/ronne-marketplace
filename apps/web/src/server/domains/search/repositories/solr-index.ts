import {
  type ExternalSearchIndex,
  SearchEngineFailure,
  type SearchEngineInspection,
} from "../models/external-search";
import { foldTerm, type SearchDocument, type SearchQuery, WORD_SEPARATOR } from "../models/search";
import { STORED_TEXT_MAX_BYTES } from "../models/search-text";
import { type EngineSend, failureOfStatus } from "./engine-request";
import { hitsOf, type RawHit, sameShape } from "./opensearch-index";

/**
 * Apache Solr's connector (207): Solr's JSON APIs with `fetch`, no client library. The collection
 * (or a standalone core) is the operator's; Ronne adds its field type and fields to it through the
 * Schema API and marks it its own with a marker document.
 */

/**
 * The fields' version, in the marker and in 205's index key: a later Ronne adds new fields, and a
 * field whose type changes gets a new name (`contents_v2`), as Solr can't change one in place.
 */
export const SOLR_SCHEMA_VERSION = 1;

/** The marker's id: item ids are ULIDs, which never take this form. */
export const SOLR_MARKER_ID = "ronne-marker";

/** One typo from five letters, as the built-in engine (142). */
const TYPO_FROM = 5;
/** As 206: at least a thousand hits, more when asked, up to the engines' usual window. */
const MIN_HITS = 1000;
const MAX_HITS = 10_000;
const WRITE_TIMEOUT_MS = 60_000;
/** Highlight marks from Unicode's private use area, as 206. */
const MARK_START = "";
const MARK_END = "";

/** The fields searched, their boosts as the built-in engine's (142). */
const SEARCHED = ["name^8", "aliases^8", "keywords^4", "description^1", "contents^0.5"].join(" ");

/**
 * Words split as the built-in engine and 144's snippets do (`WORD_SEPARATOR`: white space, Unicode
 * separators and punctuation; `(?U)` makes Java's classes Unicode's), then case and accents folded.
 * No stemmer.
 */
export const SOLR_FIELD_TYPE = {
  name: "ronne_text",
  class: "solr.TextField",
  positionIncrementGap: "100",
  analyzer: {
    tokenizer: { class: "solr.PatternTokenizerFactory", pattern: "(?U)[\\s\\p{Z}\\p{P}]+" },
    filters: [
      { class: "solr.LowerCaseFilterFactory" },
      { class: "solr.ASCIIFoldingFilterFactory" },
    ],
  },
};

const text = { type: "ronne_text", indexed: true, stored: true };
const keyword = { type: "string", indexed: true, stored: false, docValues: true };

/** Ronne's fields, as the Schema API answers them back (without defaults). */
export const SOLR_FIELDS = [
  { name: "name", ...text },
  { name: "aliases", ...text, multiValued: true },
  { name: "keywords", ...text, multiValued: true },
  { name: "description", ...text },
  // Stored for highlighting (144's snippets); never asked for in `fl`.
  { name: "contents", ...text },
  { name: "workspace", ...keyword },
  { name: "type", ...keyword },
  // Kept, not searched: read back from its doc values.
  { name: "fingerprint", type: "string", indexed: false, stored: false, docValues: true },
  // The marker's.
  { name: "ronne_instance", type: "string", indexed: true, stored: true },
  { name: "ronne_schema", type: "pint", indexed: true, stored: true },
] as const;

type Version = { number: string; major: number; minor: number };

/** The version `GET /admin/info/system` reports, or null for an answer Solr doesn't give. */
export const solrVersionOf = (body: unknown): Version | null => {
  const number = (body as { lucene?: { "solr-spec-version"?: unknown } } | null)?.lucene?.[
    "solr-spec-version"
  ];
  if (typeof number !== "string") return null;
  const [major, minor] = number.split(".").map((part) => Number.parseInt(part, 10));
  if (!Number.isInteger(major) || !Number.isInteger(minor)) return null;
  return { number, major: major as number, minor: minor as number };
};

/** The versions 207 supports (SPEC): Solr 10, and 9.10+. */
export const isSolrSupported = (version: Version): boolean =>
  version.major === 10 || (version.major === 9 && version.minor >= 10);

/** Solr's query syntax, escaped: what people type is searched as words, never read as syntax. */
const SPECIAL = /[\\+\-!():^[\]"{}~*?|&/;<>=,'`#$%@.\s]/g;
export const escapeSolr = (word: string): string => word.replace(SPECIAL, "\\$&");

/** The query's words, folded (Solr's operators are upper case, so a folded word is never one). */
const wordsOf = (text: string) =>
  text
    .split(WORD_SEPARATOR)
    .filter((word) => word !== "")
    .map(foldTerm)
    .filter((word) => word !== "");

/** One word's clause: as written, with one typo from five letters, and the last also by its start. */
const clauseOf = (word: string, last: boolean) => {
  const escaped = escapeSolr(word);
  const forms = [
    escaped,
    ...(word.length >= TYPO_FROM ? [`${escaped}~1`] : []),
    ...(last ? [`${escaped}*`] : []),
  ];
  return forms.length === 1 ? escaped : `(${forms.join(" OR ")})`;
};

/** The `terms` parser's list: a value with its separator can't be sent, and matches nothing. */
const termsOf = (values: readonly string[]) =>
  values.filter((value) => value !== "" && !value.includes(",")).join(",");

const wholeField = (field: string) => ({
  [`f.${field}.hl.bs.type`]: "WHOLE",
  [`f.${field}.hl.fragsize`]: 0,
  [`f.${field}.hl.snippets`]: 100,
});

/** The search (207): `edismax` on escaped words, every one required, in the workspaces given. */
export const solrSearchParams = (query: SearchQuery) => {
  const words = wordsOf(query.text);
  const workspaces = termsOf(query.workspaceIds);
  // Asked for, the filter is always sent: a list left empty matches nothing (witness, task 3).
  const types = query.types?.length ? termsOf(query.types) : null;
  return {
    q: words.map((word, i) => clauseOf(word, i === words.length - 1)).join(" "),
    defType: "edismax",
    qf: SEARCHED,
    mm: "100%",
    "q.op": "AND",
    sow: true,
    // No field names, no local parameters, no lower-case operators: escaping already says so.
    uf: "-*",
    lowercaseOperators: false,
    // Always sent (206's rule): an engine never answers for a workspace the reader can't see.
    fq: [
      `{!terms f=workspace}${workspaces}`,
      ...(types !== null ? [`{!terms f=type}${types}`] : []),
    ],
    fl: "id,name,score",
    rows: Math.min(Math.max(query.limit, MIN_HITS), MAX_HITS),
    hl: true,
    "hl.method": "unified",
    "hl.fl": "name,aliases,keywords,description,contents",
    "hl.requireFieldMatch": true,
    "hl.defaultSummary": false,
    "hl.tag.pre": MARK_START,
    "hl.tag.post": MARK_END,
    "hl.maxAnalyzedChars": STORED_TEXT_MAX_BYTES,
    ...wholeField("name"),
    ...wholeField("aliases"),
    ...wholeField("keywords"),
    ...wholeField("description"),
    // Every matched word in the files, for 144's snippets: Ronne cuts the snippet itself.
    "f.contents.hl.snippets": 20,
    "f.contents.hl.fragsize": 80,
  };
};

const MARKED = new RegExp(`${MARK_START}([^${MARK_END}]*)${MARK_END}`, "g");

/** Two words that differ only by two neighbouring letters swapped. */
const swapped = (a: string, b: string) => {
  if (a.length !== b.length || a === b) return false;
  const at = [...a].flatMap((letter, i) => (letter === b[i] ? [] : [i]));
  return (
    at.length === 2 &&
    at[1] === (at[0] as number) + 1 &&
    a[at[0] as number] === b[at[1] as number] &&
    a[at[1] as number] === b[at[0] as number]
  );
};

/** At most one letter added, taken off or changed. */
const oneEdit = (a: string, b: string) => {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};

/**
 * Solr counts two neighbouring letters swapped as one typo, the built-in engine as two (142): a
 * hit whose only match for a word is such a swap is dropped. A word whose matches Ronne can't see
 * (folded otherwise by Solr, or past the snippets read) keeps its hit: the engine finding more is
 * the safer side, every hit being checked again in the database.
 */
export const onlySwapped = (words: readonly string[], highlighted: Record<string, string[]>) => {
  const marked = Object.values(highlighted).flatMap((fragments) =>
    fragments.flatMap((fragment) =>
      [...fragment.matchAll(MARKED)].map((found) => foldTerm(found[1] ?? "")),
    ),
  );
  return words.some((word, i) => {
    if (word.length < TYPO_FROM) return false;
    const last = i === words.length - 1;
    const related = marked.filter(
      (term) => oneEdit(term, word) || (last && term.startsWith(word)) || swapped(term, word),
    );
    return (
      related.length > 0 &&
      related.every((term) => !oneEdit(term, word) && !(last && term.startsWith(word)))
    );
  });
};

/** A read that must answer: anything but a 2xx is a failure by kind. */
const expectOk = (answer: { status: number; body: unknown }) => {
  const failure = failureOfStatus(answer.status);
  if (failure) throw failure;
  if (answer.status < 200 || answer.status >= 300) throw new SearchEngineFailure("failed");
  return answer.body;
};

const documentOf = (document: SearchDocument) => ({
  id: document.id,
  name: document.name,
  aliases: [...document.aliases],
  keywords: [...document.keywords],
  description: document.description,
  ...(document.contents === undefined ? {} : { contents: document.contents }),
  workspace: document.workspaceId,
  type: document.type,
  fingerprint: document.fingerprint,
});

type Marker = { instance: unknown; schema: unknown };

/** Ronne's documents: the marker has no workspace. */
const ITEMS = "workspace:[* TO *]";

export const solrIndex = (send: EngineSend, collection: string): ExternalSearchIndex => {
  const base = `/${encodeURIComponent(collection)}`;

  const version = async (): Promise<Version> => {
    const found = solrVersionOf(
      expectOk(await send({ method: "GET", path: "/admin/info/system?wt=json" })),
    );
    if (!found) throw new SearchEngineFailure("bad_answer");
    return found;
  };

  /** A collection-level read: a missing collection is the operator's to create. */
  const read = async (path: string, body?: unknown) => {
    const answer = await send(
      body === undefined ? { method: "GET", path } : { method: "POST", path, body },
    );
    if (answer.status === 404) throw new SearchEngineFailure("no_collection");
    return expectOk(answer);
  };

  /** The marker document, null when there is none (read in real time, committed or not). */
  const marker = async (): Promise<Marker | null> => {
    const body = (await read(
      `${base}/get?id=${encodeURIComponent(SOLR_MARKER_ID)}&fl=ronne_instance,ronne_schema&wt=json`,
    )) as { doc?: { ronne_instance?: unknown; ronne_schema?: unknown } | null };
    if (!body?.doc) return null;
    return { instance: body.doc.ronne_instance, schema: body.doc.ronne_schema };
  };

  const count = async (filter: string | null) => {
    const body = (await read(`${base}/select`, {
      params: { q: "*:*", rows: 0, ...(filter ? { fq: filter } : {}), wt: "json" },
    })) as { response?: { numFound?: unknown } };
    const found = body?.response?.numFound;
    if (typeof found !== "number") throw new SearchEngineFailure("bad_answer");
    return found;
  };

  /**
   * Ronne's schema, as found: `ok` when its field type and every field are as Ronne makes them and
   * `id` is the unique key, `missing` with what to add, `foreign` when one exists otherwise.
   */
  const schemaState = async () => {
    const schema = (
      (await read(`${base}/schema?wt=json`)) as {
        schema?: {
          uniqueKey?: unknown;
          fields?: { name?: unknown }[];
          fieldTypes?: { name?: unknown }[];
        };
      }
    )?.schema;
    if (!schema) throw new SearchEngineFailure("bad_answer");
    const fields = new Map((schema.fields ?? []).map((field) => [field.name, field]));
    const types = new Map((schema.fieldTypes ?? []).map((type) => [type.name, type]));
    const id = fields.get("id") as { type?: unknown } | undefined;
    if (
      schema.uniqueKey !== "id" ||
      id?.type !== "string" ||
      !types.has("string") ||
      !types.has("pint")
    )
      return { state: "foreign" as const };
    const type = types.get(SOLR_FIELD_TYPE.name);
    if (type && !sameShape(type, SOLR_FIELD_TYPE)) return { state: "foreign" as const };
    const missing = SOLR_FIELDS.filter((field) => !fields.has(field.name));
    if (
      SOLR_FIELDS.some(
        (field) => fields.has(field.name) && !sameShape(fields.get(field.name), field),
      )
    )
      return { state: "foreign" as const };
    if (type && missing.length === 0) return { state: "ok" as const };
    return { state: "missing" as const, type: !type, missing };
  };

  /** Whether the collection's schema takes changes through the Schema API. */
  const managed = async () => {
    const body = (await read(`${base}/config/schemaFactory?wt=json`)) as {
      config?: { schemaFactory?: { class?: unknown } | null };
    };
    const factory = body?.config?.schemaFactory?.class;
    return factory === undefined || factory === null || !String(factory).includes("Classic");
  };

  /** Ronne's field type and fields added where missing; a classic schema is reported. */
  const addSchema = async () => {
    const found = await schemaState();
    if (found.state === "foreign") throw new SearchEngineFailure("foreign_index");
    if (found.state === "ok") return;
    const answer = await send({
      method: "POST",
      path: `${base}/schema?wt=json`,
      body: {
        ...(found.type ? { "add-field-type": SOLR_FIELD_TYPE } : {}),
        ...(found.missing.length > 0 ? { "add-field": found.missing } : {}),
      },
      timeoutMs: WRITE_TIMEOUT_MS,
    });
    if (answer.status === 404) throw new SearchEngineFailure("no_collection");
    if (answer.status === 400) {
      // A classic schema refuses every change: told apart by its factory, never by the answer.
      if (!(await managed())) throw new SearchEngineFailure("schema_not_managed");
      // Another process added them first: what's there now must be Ronne's.
      const again = await schemaState();
      if (again.state === "ok") return;
      throw new SearchEngineFailure(again.state === "foreign" ? "foreign_index" : "failed");
    }
    expectOk(answer);
  };

  /** One `/update` request, visible to searches when it returns (205's contract). */
  const update = async (body: unknown) => {
    const answer = await send({
      method: "POST",
      path: `${base}/update?softCommit=true&wt=json`,
      body,
      timeoutMs: WRITE_TIMEOUT_MS,
    });
    if (answer.status === 404) throw new SearchEngineFailure("no_collection");
    expectOk(answer);
  };

  /** The instance `ensure` found or made the collection Ronne's for: writes check it still is. */
  let owner: string | null = null;

  /** Before each write: the marker still this instance's, with this schema's version. */
  const stillOurs = async () => {
    const found = await marker();
    if (found === null) throw new SearchEngineFailure("foreign_index");
    if (
      found.schema !== SOLR_SCHEMA_VERSION ||
      typeof found.instance !== "string" ||
      (owner !== null && found.instance !== owner)
    )
      throw new SearchEngineFailure("foreign_index");
  };

  /**
   * Ronne's documents and marker deleted, never the collection (the operator's), and only in a
   * collection this instance marked (witness, task 3): one with another's marker, or documents and
   * none, is refused, untouched. Its fields stay, unused.
   */
  const drop = async (instanceId: string) => {
    const found = await marker();
    if (found === null) {
      if ((await count(null)) === 0) return;
      throw new SearchEngineFailure("foreign_index");
    }
    if (found.instance !== instanceId) throw new SearchEngineFailure("foreign_index");
    await update({ delete: { query: `${ITEMS} OR id:${escapeSolr(SOLR_MARKER_ID)}` } });
    owner = null;
  };

  return {
    kind: "shared",
    supports: { snippets: true },

    ensure: async (instanceId) => {
      if (!isSolrSupported(await version())) throw new SearchEngineFailure("unsupported_version");
      const found = await marker();
      if (found === null) {
        // A collection holding anything, with no marker, is someone else's.
        if ((await count(null)) > 0) throw new SearchEngineFailure("foreign_index");
      } else if (
        found.instance !== instanceId ||
        typeof found.schema !== "number" ||
        found.schema > SOLR_SCHEMA_VERSION
      )
        throw new SearchEngineFailure("foreign_index");
      await addSchema();
      if (found === null || found.schema !== SOLR_SCHEMA_VERSION)
        await update([
          { id: SOLR_MARKER_ID, ronne_instance: instanceId, ronne_schema: SOLR_SCHEMA_VERSION },
        ]);
      owner = instanceId;
    },

    drop,

    inspect: async (instanceId): Promise<SearchEngineInspection> => {
      const found = await version();
      const mark = await marker();
      const schema = await schemaState();
      let index: SearchEngineInspection["index"];
      if (mark === null) {
        index = (await count(null)) > 0 || schema.state === "foreign" ? "foreign" : "missing";
        // Fields Ronne would add to a schema that can't take them: said now, not at the build.
        if (index === "missing" && schema.state === "missing" && !(await managed()))
          throw new SearchEngineFailure("schema_not_managed");
      } else
        index =
          mark.instance === instanceId &&
          mark.schema === SOLR_SCHEMA_VERSION &&
          schema.state === "ok"
            ? "ours"
            : "foreign";
      return { version: found.number, supported: isSolrSupported(found), index };
    },

    put: async (documents) => {
      if (documents.length === 0) return;
      await stillOurs();
      await update(documents.map(documentOf));
    },

    remove: async (ids) => {
      const list = ids.filter((id) => id !== SOLR_MARKER_ID);
      if (list.length === 0) return;
      await stillOurs();
      await update({ delete: list });
    },

    fingerprints: async () => {
      const found = new Map<string, string>();
      let cursor = "*";
      for (;;) {
        const body = (await read(`${base}/select`, {
          params: {
            q: "*:*",
            fq: ITEMS,
            fl: "id,fingerprint",
            sort: "id asc",
            rows: 1000,
            cursorMark: cursor,
            wt: "json",
          },
        })) as {
          response?: { docs?: { id?: unknown; fingerprint?: unknown }[] };
          nextCursorMark?: unknown;
        };
        for (const doc of body?.response?.docs ?? [])
          if (typeof doc.id === "string")
            found.set(doc.id, typeof doc.fingerprint === "string" ? doc.fingerprint : "");
        const next = body?.nextCursorMark;
        if (typeof next !== "string") throw new SearchEngineFailure("bad_answer");
        if (next === cursor) return found;
        cursor = next;
      }
    },

    // Solr reports a core's size, not a collection's across its shards: not reported.
    stats: async () => ({ documents: await count(ITEMS), bytes: null }),

    search: async (query) => {
      if (query.workspaceIds.length === 0 || query.limit <= 0) return [];
      const words = wordsOf(query.text);
      if (words.length === 0) return [];
      const params = solrSearchParams(query);
      // A filter left with nothing to match: nothing to ask.
      if (params.fq.some((filter) => filter.endsWith("}"))) return [];
      const body = (await read(`${base}/select`, { params: { ...params, wt: "json" } })) as {
        response?: { docs?: { id?: unknown; name?: unknown; score?: unknown }[] };
        highlighting?: Record<string, Record<string, string[]>>;
      };
      const highlighting = body?.highlighting ?? {};
      const raw: RawHit[] = (body?.response?.docs ?? []).flatMap((doc) => {
        if (typeof doc.id !== "string") return [];
        const highlight = highlighting[doc.id] ?? {};
        if (onlySwapped(words, highlight)) return [];
        return [
          {
            _id: doc.id,
            _score: typeof doc.score === "number" ? doc.score : null,
            _source: { name: typeof doc.name === "string" ? doc.name : "" },
            highlight,
          },
        ];
      });
      return hitsOf(raw, query.limit);
    },
  };
};
