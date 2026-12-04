import {
  checkEndpoint,
  type EndpointProblem,
  parseAllowedHosts,
  type Resolver,
} from "../../../net/endpoint";
import { requirePermission } from "../../identity/models/permissions";
import type { SearchEngine } from "../../search/models/search-state";
import {
  InvalidSearchCredentialsError,
  InvalidSearchEngineError,
  InvalidSearchIndexError,
  InvalidSearchUrlError,
  SearchUrlCredentialsError,
  SearchUrlInternalError,
  SearchUrlNotHttpsError,
  SearchUrlUnresolvedError,
  type SettingsError,
} from "../exceptions/errors";
import {
  defaultIndexName,
  INDEX_NAME,
  isSearchEngine,
  openSearchCredentials,
  SEARCH_CREDENTIALS_ENC_KEY,
  SEARCH_ENGINE_KEY,
  SEARCH_INDEX_KEY,
  SEARCH_URL_KEY,
  type SearchCredentials,
  type SearchEngineShown,
  type SearchSource,
  type StoredSearchEngine,
  sealSearchCredentials,
  takesApiKey,
} from "../models/search-engine";
import type { SettingsRepository } from "../repositories/settings-repository";
import type { SettingsActor, SettingsDeps } from "./settings";

/** What the operator set (config.ts's `search`): each fixes its part over root's settings. */
export type SearchEngineConfig = {
  engine?: string;
  url?: string;
  index?: string;
  username?: string;
  password?: string;
  apiKey?: string;
  httpHosts?: string;
};

/** Root's stored setup (205). */
export const storedSearchEngine = async (repo: SettingsRepository): Promise<StoredSearchEngine> => {
  const [engine, url, index, credentialsEnc] = await Promise.all(
    [SEARCH_ENGINE_KEY, SEARCH_URL_KEY, SEARCH_INDEX_KEY, SEARCH_CREDENTIALS_ENC_KEY].map((key) =>
      repo.get(key),
    ),
  );
  return {
    engine: engine?.value || null,
    url: url?.value || null,
    index: index?.value || null,
    credentialsEnc: credentialsEnc?.value || null,
  };
};

/**
 * The search engine as it is now (205): the operator's environment over root's settings, part by
 * part. `credentials` goes to the connector only; `shown` is what the tab may show.
 */
export type SearchEngineSetup = {
  engine: SearchEngine;
  url: string | null;
  indexName: string;
  credentials: SearchCredentials | null;
  /** The hosts an address may use despite the checks: the operator's, and RONNE_SEARCH_URL's. */
  allowedHosts: ReadonlySet<string>;
  shown: SearchEngineShown;
};

const trimmed = (value: string | undefined): string => value?.trim() ?? "";

/**
 * An address as the tab may show it (witness, task 4): only a plain `http://` or `https://` one,
 * with no query, fragment, username or password. Only the environment's could hold any of
 * these (root's are refused on save), and each is refused before connecting anyway; anything else
 * is shown as nothing, since its text could hold a secret (`admin:pw@host` parses as a scheme, and
 * `https://user:/pw@host` keeps the password in its path).
 */
export const shownAddress = (url: string | null): string | null => {
  // On the text, before parsing: a password holding `/` or `\` isn't parsed as one but as the path
  // (`https://elastic:/pw@host`), so any `@` or `\` shows nothing (witness, task 4).
  if (!url || /[?#@\\]/.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    // Plain characters only (letters, digits, `.`, `_`, `~`, `-`, `:`, `/`, IPv6's brackets): what
    // an engine's address needs. Anything else (`;key=`, `%3F…`, an encoded control) shows nothing.
    return /^[A-Za-z0-9._~:/[\]-]+$/.test(parsed.href) ? parsed.href : null;
  } catch {
    return null;
  }
};

export const searchEngineSetup = (input: {
  config: SearchEngineConfig | undefined;
  stored: StoredSearchEngine;
  authSecret: string | undefined;
  /** This database's id (`catalogue_revision.instance`), for the default index name. */
  instanceId: string;
}): SearchEngineSetup => {
  const { config, stored, authSecret } = input;
  const envEngine = trimmed(config?.engine).toLowerCase();
  const invalidEnvironmentEngine = envEngine !== "" && !isSearchEngine(envEngine);
  const storedEngine = stored.engine && isSearchEngine(stored.engine) ? stored.engine : null;
  const engine: SearchEngine = envEngine
    ? isSearchEngine(envEngine)
      ? envEngine
      : "builtin"
    : (storedEngine ?? "builtin");
  const engineFrom: SearchSource = envEngine
    ? "environment"
    : storedEngine
      ? "settings"
      : "default";

  const envUrl = trimmed(config?.url);
  const url = envUrl || stored.url || null;
  const urlFrom: SearchSource = envUrl ? "environment" : stored.url ? "settings" : "default";

  // An invalid name is ignored as an invalid engine is: connectors put it in request paths.
  const envIndexText = trimmed(config?.index);
  const envIndex = INDEX_NAME.test(envIndexText) ? envIndexText : "";
  const indexName = envIndex || stored.index || defaultIndexName(input.instanceId);
  const indexFrom: SearchSource = envIndex ? "environment" : stored.index ? "settings" : "default";

  // Credentials from the environment: any of the three set means the operator manages them.
  const envUsername = trimmed(config?.username);
  const envPassword = config?.password ?? "";
  const envApiKey = trimmed(config?.apiKey);
  const credentialsFromEnv = envUsername !== "" || envPassword !== "" || envApiKey !== "";
  let credentials: SearchCredentials | null = null;
  let shownCredentials: SearchEngineShown["credentials"] = "none";
  if (credentialsFromEnv) {
    if (envApiKey) credentials = { kind: "apiKey", apiKey: envApiKey };
    else if (envUsername)
      credentials = { kind: "basic", username: envUsername, password: envPassword };
    shownCredentials = credentials ? credentials.kind : "unreadable";
  } else if (stored.credentialsEnc) {
    credentials = authSecret
      ? openSearchCredentials(authSecret, stored.credentialsEnc, { engine, url })
      : null;
    shownCredentials = credentials ? credentials.kind : "unreadable";
  }

  // RONNE_SEARCH_URL is the operator's: its host passes the checks, as one they list.
  const allowedHosts = new Set(parseAllowedHosts(config?.httpHosts));
  if (envUrl) for (const host of parseAllowedHosts(hostOf(envUrl) ?? "")) allowedHosts.add(host);

  return {
    engine,
    url,
    indexName,
    credentials,
    allowedHosts,
    shown: {
      engine,
      engineFrom,
      url: shownAddress(url),
      urlFrom,
      indexName,
      indexFrom,
      invalidEnvironmentIndex: envIndexText !== "" && envIndex === "",
      credentials: shownCredentials,
      credentialsFrom: credentialsFromEnv
        ? "environment"
        : stored.credentialsEnc
          ? "settings"
          : "default",
      invalidEnvironmentEngine,
    },
  };
};

const hostOf = (url: string | null): string | null => {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

/** The address's host and port, what the audit keeps of it. */
const hostWithPort = (url: string | null): string | null => {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
};

const ADDRESS_ERRORS: Record<EndpointProblem, new () => SettingsError> = {
  "not a url": InvalidSearchUrlError,
  "not https": SearchUrlNotHttpsError,
  "credentials in url": SearchUrlCredentialsError,
  "internal address": SearchUrlInternalError,
  unresolved: SearchUrlUnresolvedError,
};

const MAX_URL = 2048;
const MAX_USERNAME = 256;
const MAX_SECRET = 4096;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses.
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * Checks an engine's address (205, as 136's endpoint): `https://` on a public address, no username
 * or password, no query or fragment; `http://` and private addresses only for an allowed host.
 * On save and again before each connection, as DNS can change: the connector connects only to the
 * `addresses` checked (null for an allowed host, which isn't checked). Throws the reason.
 */
export const checkSearchAddress = async (
  value: string,
  options: { allowedHosts: ReadonlySet<string>; resolve: Resolver },
): Promise<{ url: URL; addresses: readonly string[] | null }> => {
  if (value.length > MAX_URL) throw new InvalidSearchUrlError();
  // Tested on the text: `new URL` reads an empty `?` or `#` as no query or fragment, and keeps it
  // in `href` (witness, task 4), where a connector's path would land after it.
  if (/[?#]/.test(value)) throw new InvalidSearchUrlError();
  const checked = await checkEndpoint(value, options);
  if (!checked.ok) throw new ADDRESS_ERRORS[checked.problem]();
  if (checked.url.search !== "" || checked.url.hash !== "") throw new InvalidSearchUrlError();
  // What is stored and checked again is the normalised address, which percent-encoding or punycode
  // can make longer than what was typed (witness, task 4): held to the same limit.
  if (checked.url.href.length > MAX_URL) throw new InvalidSearchUrlError();
  return { url: checked.url, addresses: checked.addresses };
};

/** Root's form (205). Credentials are typed only to set or replace them: empty keeps them. */
export type SearchEngineInput = {
  engine: unknown;
  url: unknown;
  index: unknown;
  username: unknown;
  password: unknown;
  apiKey: unknown;
  removeCredentials: unknown;
};

export type SearchEngineContext = {
  /** The setup now, for what the environment fixes. */
  setup: SearchEngineSetup;
  authSecret: string | undefined;
  instanceId: string;
  resolve: Resolver;
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const flag = (value: unknown) => value === true || value === "on" || value === "true";

/** What the audit keeps of a setup: the engine, the address's host and the index name. */
const summary = (stored: StoredSearchEngine) => ({
  engine: stored.engine || "builtin",
  host: hostWithPort(stored.url),
  index: stored.index || null,
});

/** The credentials typed now, checked; null when none were typed. */
const typedCredentials = (value: SearchEngineInput, engine: SearchEngine) => {
  const username = text(value.username);
  // A password is taken as typed: spaces may be part of it.
  const password = typeof value.password === "string" ? value.password : "";
  const apiKey = text(value.apiKey);
  if (username === "" && password === "" && apiKey === "") return null;
  if (apiKey !== "") {
    if (username !== "" || password !== "") throw new InvalidSearchCredentialsError();
    if (!takesApiKey(engine) || apiKey.length > MAX_SECRET || CONTROL.test(apiKey))
      throw new InvalidSearchCredentialsError();
    return { kind: "apiKey", apiKey } satisfies SearchCredentials;
  }
  if (
    username === "" ||
    password === "" ||
    username.length > MAX_USERNAME ||
    username.includes(":") ||
    CONTROL.test(username) ||
    password.length > MAX_SECRET ||
    CONTROL.test(password)
  )
    throw new InvalidSearchCredentialsError();
  return { kind: "basic", username, password } satisfies SearchCredentials;
};

/**
 * Root sets the search engine (205): the engine, its address and index name, and the write-only
 * credentials. What the environment sets can't be changed here. The address is checked as
 * `checkSearchAddress` says and stored as checked. Credentials kept while the engine or the
 * address's origin changes are removed, so they never go where they weren't typed for. Audited as
 * `settings.search` with the engine, the address's host, the index name and what happened to the
 * credentials, never the credentials or the whole address. Building and switching are 205's task 6.
 */
export const setSearchEngine = async (
  deps: SettingsDeps,
  actor: SettingsActor,
  value: SearchEngineInput,
  context: SearchEngineContext,
): Promise<{ changed: boolean }> => {
  requirePermission(actor.user, "settings.manage");
  const { shown } = context.setup;

  const engineText = text(value.engine).toLowerCase();
  const engineFixed = shown.engineFrom === "environment";
  if (!engineFixed && !isSearchEngine(engineText)) throw new InvalidSearchEngineError();
  const engine: SearchEngine = engineFixed
    ? shown.engine
    : isSearchEngine(engineText)
      ? engineText
      : "builtin";
  const external = engine !== "builtin";

  // Checked before the transaction: a lookup shouldn't hold it open.
  const urlFixed = shown.urlFrom === "environment";
  let url: string | null = null;
  const typedUrl = text(value.url);
  if (!urlFixed && typedUrl !== "") {
    const checked = await checkSearchAddress(typedUrl, {
      allowedHosts: context.setup.allowedHosts,
      resolve: context.resolve,
    });
    url = checked.url.href;
  }
  if (!urlFixed && external && url === null) throw new InvalidSearchUrlError();

  const indexFixed = shown.indexFrom === "environment";
  const typedIndex = text(value.index);
  if (!indexFixed && typedIndex !== "" && !INDEX_NAME.test(typedIndex))
    throw new InvalidSearchIndexError();
  // The default is stored as empty, so it follows the instance's id.
  const index = typedIndex === defaultIndexName(context.instanceId) ? "" : typedIndex;

  const credentialsFixed = shown.credentialsFrom === "environment";
  // The values as typed, kept only in this call: never logged, returned or audited.
  const credentials = credentialsFixed ? null : typedCredentials(value, engine);
  // Built-in takes none: they'd be sealed for no engine.
  if (credentials && (!external || !context.authSecret)) throw new InvalidSearchCredentialsError();
  const removeCredentials = flag(value.removeCredentials);

  const at = (deps.now ?? (() => new Date()))();
  return deps.repo.transaction(async (repo) => {
    const from = await storedSearchEngine(repo);
    const to: StoredSearchEngine = { ...from };
    if (!engineFixed) to.engine = engine === "builtin" && !from.engine ? null : engine;
    // Built-in keeps the external address and index, for switching back.
    if (!urlFixed && (external || url !== null)) to.url = url;
    if (!indexFixed && (external || typedIndex !== "")) to.index = index || null;

    let credentialsChange: "set" | "replaced" | "removed" | null = null;
    if (!credentialsFixed) {
      const had = Boolean(from.credentialsEnc);
      const effectiveUrl = urlFixed ? context.setup.url : to.url;
      // Kept only while they still open for the engine and the address they'll be sent to: a
      // change of either (back from Built-in to the same cluster keeps them) removes them.
      const moved =
        had &&
        !(
          context.authSecret &&
          openSearchCredentials(context.authSecret, from.credentialsEnc ?? "", {
            engine,
            url: effectiveUrl,
          })
        );
      if (credentials) {
        to.credentialsEnc = sealSearchCredentials(context.authSecret as string, credentials, {
          engine,
          url: effectiveUrl,
        });
        credentialsChange = had ? "replaced" : "set";
      } else if (had && (removeCredentials || (moved && external))) {
        to.credentialsEnc = null;
        credentialsChange = "removed";
      }
    }

    const pairs: [string, keyof StoredSearchEngine][] = [
      [SEARCH_ENGINE_KEY, "engine"],
      [SEARCH_URL_KEY, "url"],
      [SEARCH_INDEX_KEY, "index"],
      [SEARCH_CREDENTIALS_ENC_KEY, "credentialsEnc"],
    ];
    const changed = pairs.filter(([, field]) => (from[field] ?? "") !== (to[field] ?? ""));
    if (changed.length === 0) return { changed: false };
    const by = actor.user?.id ?? null;
    for (const [key, field] of changed) await repo.set(key, to[field] ?? "", by, at);
    await repo.recordAudit(
      {
        actorId: by,
        action: "settings.search",
        target: { type: "instance" },
        metadata: {
          setup: {
            from: summary(from),
            to: summary(to),
            // The address changed on the same host (its path): said, never the path itself.
            ...((from.url ?? "") !== (to.url ?? "") &&
            hostWithPort(from.url) === hostWithPort(to.url) &&
            to.url
              ? { pathChanged: true }
              : {}),
          },
          ...(credentialsChange ? { credentialsChange } : {}),
        },
        ipAddress: actor.ip,
      },
      at,
    );
    return { changed: true };
  });
};

/** What the Search tab may show (205): root only, never a secret. */
export const searchEngineSettings = (
  actor: SettingsActor,
  setup: SearchEngineSetup,
): { shown: SearchEngineShown } => {
  requirePermission(actor.user, "settings.manage");
  return { shown: setup.shown };
};
