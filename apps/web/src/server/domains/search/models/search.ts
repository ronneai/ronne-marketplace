import { createHash } from "node:crypto";
import type { ItemType } from "@ronneai/core";

/**
 * One listed item as the search index holds it (feature 142): its listed version's fields, its
 * workspace for the filter, and a fingerprint that changes whenever any of them does, so an update
 * re-indexes only what changed.
 */
export type SearchDocument = {
  id: string;
  /** Its full name as people write it (118): `@scope/name`, or `@workspace/scope/name`. */
  name: string;
  /** Its old names (`item_aliases`), so an old name still finds it. */
  aliases: readonly string[];
  type: ItemType;
  description: string;
  keywords: readonly string[];
  /** Filtered on, never searched: which workspaces a viewer sees is the database's to say (093). */
  workspaceId: string;
  fingerprint: string;
  /** The listed version, whose `search_texts` row gives `contents` (144). */
  versionId?: string;
  /**
   * Its files' text (144), searched below the description; read only for the documents put in the
   * index, never kept by it. Absent when the version has no row yet or contents are off.
   */
  contents?: string;
};

/** Where a result matched, in rank order. */
export type MatchField = "name" | "alias" | "keywords" | "description" | "contents";
export const MATCH_FIELDS: readonly MatchField[] = [
  "name",
  "alias",
  "keywords",
  "description",
  "contents",
];

export type SearchQuery = {
  text: string;
  /** Only items in these workspaces; none, no results. */
  workspaceIds: readonly string[];
  /** Only items of these types, when given. */
  types?: readonly ItemType[];
  limit: number;
};

export type SearchHit = {
  id: string;
  matches: readonly MatchField[];
  /** The indexed words that matched in `contents`, folded (144): what a snippet marks. */
  contentsTerms?: readonly string[];
};

/**
 * What separates words, for the index and the snippets alike (144): any white space (tabs too, as
 * in a Makefile or Go file: witness, task 5) and punctuation.
 */
export const WORD_SEPARATOR = /[\s\p{Z}\p{P}]+/u;
/** One word, the separator's complement, to find words and where they are. */
export const WORD = /[^\s\p{Z}\p{P}]+/gu;

/** Accents and case folded alike everywhere (142): `Déploiement` and `deploiement` are one word. */
export const foldTerm = (term: string): string =>
  // Plain ASCII, most words in items, has no accents to take off: lower case is the whole fold,
  // and skips the normalising that made most of the build's time (144's benchmark).
  ASCII.test(term)
    ? term.toLowerCase()
    : term.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const ASCII = /^[ -~]*$/;

/**
 * Where a result matched in a file (144): the file's path and up to `SNIPPET_LENGTH` characters
 * around the first match, `…` where it was cut, with the matched words' `[start, end)` offsets in
 * `text` (JavaScript string offsets) so a page can mark them without parsing markup.
 */
export type ContentSnippet = {
  path: string;
  text: string;
  marks: readonly (readonly [number, number])[];
};

/** A snippet's longest text, its `…` included (144). */
export const SNIPPET_LENGTH = 160;

/** The most ids a search answers (142, Decision 8). */
export const SEARCH_LIMIT = 1000;

/**
 * The engine behind the search (142's port). Every call may wait on a network and may fail, so an
 * external engine (205–207) fits as the built-in one does. `process` indexes live in each process
 * and are built from the database at start; a `shared` one is updated by one process (205).
 */
export type SearchIndex = {
  readonly kind: "process" | "shared";
  readonly supports: { readonly snippets: boolean };
  /** Adds the documents, replacing any with the same id. */
  put(documents: readonly SearchDocument[]): Promise<void>;
  remove(ids: readonly string[]): Promise<void>;
  /** Every indexed item's fingerprint, by id. */
  fingerprints(): Promise<ReadonlyMap<string, string>>;
  /** Ranked best first, at most `limit`. */
  search(query: SearchQuery): Promise<SearchHit[]>;
  /** What it holds, for Admin › System and the Search tab (205). */
  stats(): Promise<SearchIndexStats>;
};

/**
 * What an index holds (205): its items, and its size in bytes: the text indexed for the built-in
 * engine (MiniSearch can't say what memory it takes), the engine's own store size for an external
 * one; null when the engine doesn't say.
 */
export type SearchIndexStats = { documents: number; bytes: number | null };

/** The bytes of a document's text an index holds: its name, old names, keywords, description, files. */
export const indexedBytes = (document: SearchDocument): number =>
  Buffer.byteLength(
    [
      document.name,
      ...document.aliases,
      ...document.keywords,
      document.description,
      document.contents ?? "",
    ].join(" "),
    "utf8",
  );

/**
 * The fingerprint of a document's fields and its listed version, and of whether that version's
 * text is in (144: `contentsKey`, the row's time, or null), so the backfill's rows are picked up.
 */
export const fingerprintOf = (
  document: Omit<SearchDocument, "fingerprint">,
  listedVersionId: string,
  contentsKey: string | null = null,
): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        listedVersionId,
        document.name,
        [...document.aliases].sort(),
        document.type,
        document.description,
        document.keywords,
        document.workspaceId,
        ...(contentsKey === null ? [] : [contentsKey]),
      ]),
    )
    .digest("base64url")
    .slice(0, 22);
