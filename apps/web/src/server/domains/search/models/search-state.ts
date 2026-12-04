/** The engines search can use (205): the built-in one (142) or an external cluster (206, 207). */
export const SEARCH_ENGINES = ["builtin", "opensearch", "elasticsearch", "solr"] as const;
export type SearchEngine = (typeof SEARCH_ENGINES)[number];

/**
 * How long a lease on the shared index lasts (205): its holder renews it before each batch, and
 * once it passes without a renewal another process may take it. The processes' clocks are compared
 * against each other, so they must agree to well within this (NTP keeps servers within a second).
 */
export const SEARCH_LEASE_MS = 30_000;

/** What `search_state` says about the shared index (205). */
export type SharedIndexState = {
  engine: SearchEngine;
  indexName: string | null;
  /** The catalogue revision the external index holds; null before its first build. */
  revision: number | null;
  holder: string | null;
  leaseExpiresAt: Date | null;
  lastErrorKind: string | null;
  lastErrorAt: Date | null;
  updatedAt: Date;
};

/**
 * What a holder records: after its last batch, the external index and the revision it now holds;
 * or, switching back, the built-in engine with no index or revision.
 */
export type IndexedRevision =
  | { engine: Exclude<SearchEngine, "builtin">; indexName: string; revision: number }
  | { engine: "builtin"; indexName: null; revision: null };
