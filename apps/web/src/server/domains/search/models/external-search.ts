import type { SearchIndex } from "./search";

/**
 * An external engine's index (205), as 206's and 207's connectors give it: 142's port, shared by
 * every process, plus what only an external index needs.
 */
export type ExternalSearchIndex = SearchIndex & {
  readonly kind: "shared";
  /**
   * Creates the index with the connector's mapping or schema and this instance's marker when it
   * doesn't exist, and checks that one that exists is this instance's: throws
   * `SearchEngineFailure` (`foreign_index`) for one holding something else or another Ronne's.
   */
  ensure(instanceId: string): Promise<void>;
  /** Deletes the index (the Search tab's Delete the external index, 205). */
  drop(): Promise<void>;
};

/**
 * Why an external engine failed, as the Search tab and the log name it: never a response body, an
 * address or an exception's message.
 */
export const SEARCH_FAILURES = [
  "unreachable",
  "timeout",
  "unauthorized",
  "bad_answer",
  "unsupported_version",
  "foreign_index",
  "not_allowed",
  "no_connector",
  "lease_lost",
  "failed",
] as const;
export type SearchFailureKind = (typeof SEARCH_FAILURES)[number];

/** A connector's failure, by kind (205). Its message is the kind: nothing from the engine. */
export class SearchEngineFailure extends Error {
  constructor(readonly kind: SearchFailureKind) {
    super(kind);
    this.name = "SearchEngineFailure";
  }
}

/** The kind of anything thrown while using an external engine: `failed` for anything unknown. */
export const failureKindOf = (error: unknown): SearchFailureKind =>
  error instanceof SearchEngineFailure ? error.kind : "failed";
