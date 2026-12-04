import type { SearchCredentials } from "../../settings/models/search-engine";
import type { ExternalSearchIndex } from "../models/external-search";
import type { SearchEngine } from "../models/search-state";

/** Where and how a connector reaches its engine (205): the address as checked just now. */
export type SearchConnection = {
  url: URL;
  /** The addresses checked, to connect to only (null for an operator's allowed host). */
  addresses: readonly string[] | null;
  indexName: string;
  credentials: SearchCredentials | null;
};

export type SearchConnector = (connection: SearchConnection) => ExternalSearchIndex;

/**
 * The connectors (205): 206 adds OpenSearch's and Elasticsearch's, 207 Solr's. An engine without
 * one is chosen but never answers: its updates fail as `no_connector`, and Built-in answers.
 */
export const SEARCH_CONNECTORS: Partial<Record<Exclude<SearchEngine, "builtin">, SearchConnector>> =
  {};
