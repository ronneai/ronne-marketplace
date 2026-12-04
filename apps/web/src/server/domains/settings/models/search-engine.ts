import { SEARCH_ENGINES, type SearchEngine } from "../../search/models/search-state";
import { openSetting, sealSetting } from "./instance-secrets";
import { originOf } from "./scan-key";

/** Root's search engine settings (205), rows of `instance_settings`. */
export const SEARCH_ENGINE_KEY = "search_engine";
export const SEARCH_URL_KEY = "search_url";
export const SEARCH_INDEX_KEY = "search_index";
/** The credentials, sealed (`_enc`: `rotate-secret` re-seals it with every other secret setting). */
export const SEARCH_CREDENTIALS_ENC_KEY = "search_credentials_enc";

/** What root stored, each null when never set; `credentialsEnc` empty or null for none. */
export type StoredSearchEngine = {
  engine: string | null;
  url: string | null;
  index: string | null;
  credentialsEnc: string | null;
};

/** A username and password, or an API key (OpenSearch and Elasticsearch only). Server-side only. */
export type SearchCredentials =
  | { kind: "basic"; username: string; password: string }
  | { kind: "apiKey"; apiKey: string };

export const isSearchEngine = (value: string): value is SearchEngine =>
  (SEARCH_ENGINES as readonly string[]).includes(value);

/** Whether an engine takes an API key (Solr's basic authentication has none). */
export const takesApiKey = (engine: SearchEngine): boolean =>
  engine === "opensearch" || engine === "elasticsearch";

/**
 * An index (or Solr collection) name every engine accepts: lower case (OpenSearch and
 * Elasticsearch refuse capitals), starting with a letter or digit, then letters, digits, `.`, `_`
 * or `-`, at most 100 characters.
 */
export const INDEX_NAME = /^[a-z0-9][a-z0-9._-]{0,99}$/;

/** The name an index gets unless root types one: this instance's, so two can share a cluster. */
export const defaultIndexName = (instanceId: string): string => `ronne-${instanceId.toLowerCase()}`;

/** Where the credentials may go: the engine and the address's origin they were typed for. */
export type SearchCredentialsFor = { engine: SearchEngine; url: string | null };

/**
 * Sealed with what they were typed for (136's rule for the scan key): they open only for the same
 * engine and origin, so credentials typed for one cluster never go to another.
 */
export const sealSearchCredentials = (
  authSecret: string,
  credentials: SearchCredentials,
  typedFor: SearchCredentialsFor,
): string =>
  sealSetting(
    authSecret,
    SEARCH_CREDENTIALS_ENC_KEY,
    JSON.stringify({ engine: typedFor.engine, origin: originOf(typedFor.url), credentials }),
  );

/**
 * The credentials, when this AUTH_SECRET opens them and they were typed for this engine and origin;
 * null otherwise.
 */
export const openSearchCredentials = (
  authSecret: string,
  stored: string,
  usedFor: SearchCredentialsFor,
): SearchCredentials | null => {
  let sealed: unknown;
  try {
    sealed = JSON.parse(openSetting(authSecret, SEARCH_CREDENTIALS_ENC_KEY, stored));
  } catch {
    return null;
  }
  if (sealed === null || typeof sealed !== "object") return null;
  const { engine, origin, credentials } = sealed as Record<string, unknown>;
  if (engine !== usedFor.engine || origin !== originOf(usedFor.url)) return null;
  const c = credentials as Record<string, unknown> | null;
  if (
    c?.kind === "basic" &&
    typeof c.username === "string" &&
    typeof c.password === "string" &&
    c.username !== ""
  )
    return { kind: "basic", username: c.username, password: c.password };
  if (c?.kind === "apiKey" && typeof c.apiKey === "string" && c.apiKey !== "")
    return { kind: "apiKey", apiKey: c.apiKey };
  return null;
};

/** Where a part of the setup comes from: the operator's environment wins over root's settings. */
export type SearchSource = "environment" | "settings" | "default";

/**
 * What the Search tab may show (205): never a password or key, nor a username (write-only too).
 * `credentials` says which kind is set; `unreadable` when stored ones no longer open (another
 * AUTH_SECRET, or typed for another engine or address).
 */
export type SearchEngineShown = {
  engine: SearchEngine;
  engineFrom: SearchSource;
  url: string | null;
  urlFrom: SearchSource;
  indexName: string;
  indexFrom: SearchSource;
  credentials: "none" | "basic" | "apiKey" | "unreadable";
  credentialsFrom: SearchSource;
  /** RONNE_SEARCH_ENGINE names no engine: the built-in one answers, and the tab says why. */
  invalidEnvironmentEngine: boolean;
  /** RONNE_SEARCH_INDEX isn't a valid index name: ignored, and the tab says why. */
  invalidEnvironmentIndex: boolean;
};
