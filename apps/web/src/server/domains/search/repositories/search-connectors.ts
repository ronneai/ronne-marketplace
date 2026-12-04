import type { SearchCredentials } from "../../settings/models/search-engine";
import type { ExternalSearchIndex } from "../models/external-search";
import type { SearchEngine } from "../models/search-state";
import { authorizationOf, engineSend } from "./engine-request";
import {
  OPENSEARCH_MAPPING_VERSION,
  type OpenSearchFlavour,
  openSearchIndex,
} from "./opensearch-index";
import { SOLR_SCHEMA_VERSION, solrIndex } from "./solr-index";

/** Where and how a connector reaches its engine (205): the address as checked just now. */
export type SearchConnection = {
  url: URL;
  /** The addresses checked, to connect to only (null for an operator's allowed host). */
  addresses: readonly string[] | null;
  indexName: string;
  credentials: SearchCredentials | null;
};

/**
 * A connector (205): opens the engine's index for a checked connection. `mappingVersion` is part
 * of 205's index key, so a connector whose mapping changes gets its index built again, Built-in
 * answering meanwhile, never one with the old mapping trusted.
 */
export type SearchConnector = {
  mappingVersion: number;
  open: (connection: SearchConnection) => ExternalSearchIndex;
};

/** OpenSearch's and Elasticsearch's (206), on their REST API at the checked addresses. */
const openSearchConnector = (flavour: OpenSearchFlavour): SearchConnector => ({
  mappingVersion: OPENSEARCH_MAPPING_VERSION,
  open: ({ url, addresses, indexName, credentials }) =>
    openSearchIndex(
      engineSend({ url, addresses, authorization: authorizationOf(credentials) }),
      flavour,
      indexName,
    ),
});

/** Solr's (207): the collection (or core) is 205's index name. */
const solrConnector: SearchConnector = {
  mappingVersion: SOLR_SCHEMA_VERSION,
  open: ({ url, addresses, indexName, credentials }) =>
    solrIndex(
      engineSend({ url, addresses, authorization: authorizationOf(credentials) }),
      indexName,
    ),
};

/**
 * The connectors (205): OpenSearch's and Elasticsearch's (206), and Solr's (207). An engine without
 * one is chosen but never answers: its updates fail as `no_connector`, and Built-in answers.
 */
export const SEARCH_CONNECTORS: Partial<Record<Exclude<SearchEngine, "builtin">, SearchConnector>> =
  {
    opensearch: openSearchConnector("opensearch"),
    elasticsearch: openSearchConnector("elasticsearch"),
    solr: solrConnector,
  };
