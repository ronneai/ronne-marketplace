import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { defaultDataPath } from "./runtime";

type Env = Record<string, string | undefined>;

/**
 * The instance's settings file: RONNE_ENV_FILE (absolute, or relative to the app), or `.env` next to
 * the app. Docker sets RONNE_ENV_FILE=/app/data/.env so the settings live on the data volume.
 */
export const envFilePath = (appDir: string = process.cwd(), env: Env = process.env): string => {
  return resolve(appDir, env.RONNE_ENV_FILE || ".env");
};

export type AppConfig = {
  envFile: string;
  databaseUrl?: string;
  authSecret?: string;
  publicUrl?: string;
  storagePath: string;
  /** Trust X-Forwarded-* headers from a reverse proxy (TRUST_PROXY=true). */
  trustProxy: boolean;
  /** LOG_LEVEL and LOG_FORMAT as given (feature 100); log/logger.ts reads them. */
  logLevel?: string;
  logFormat?: string;
  /** Every OTEL_* setting (101), the environment's over the file's; server/telemetry reads them. */
  otel?: Record<string, string>;
  /** RONNE_JOBS as given (102): `off` turns the in-process scheduler off; server/jobs reads it. */
  jobs?: string;
  /** RONNE_UPDATE_CHECK as given (140): `off` stops the daily request to GitHub for good. */
  updateCheck?: string;
  /**
   * RONNE_MAIL_HOSTS as given (189): the internal relays the operator allows, which skip the SMTP
   * host check and may use plain SMTP. The only mail setting read from the server: the rest of the
   * setup is root's, on the Email tab.
   */
  mailHosts?: string;
  /**
   * RONNE_GIT_HTTP_HOSTS as given (211): the git hosts, comma- or space-separated, that
   * repositories (152) and imports (154) may reach over plain `http://`; every other one is
   * `https://` only. domains/git and domains/imports read it.
   */
  gitHttpHosts?: string;
  /**
   * RONNE_SEARCH_CONTENTS and RONNE_SEARCH_CONTENTS_MAX_KIB as given (144): whether the search index
   * holds items' file contents, and how much text a version keeps for it. domains/search reads them.
   */
  searchContents?: string;
  searchContentsMaxKib?: string;
  /**
   * The search engine (205): RONNE_SEARCH_ENGINE, _URL, _INDEX, _USERNAME, _PASSWORD and _API_KEY as
   * given, each fixing its part over root's settings; RONNE_SEARCH_HTTP_HOSTS, the hosts an address
   * may use despite the checks; RONNE_SEARCH_BUILTIN_FALLBACK, `off` to keep no built-in index
   * beside an external engine. domains/settings and domains/search read them.
   */
  search?: {
    engine?: string;
    url?: string;
    index?: string;
    username?: string;
    password?: string;
    apiKey?: string;
    httpHosts?: string;
    builtinFallback?: string;
  };
  /**
   * The security scan (135): RONNE_SKILL_SCANNER and RONNE_SKILL_SCANNER_TIMEOUT as given, and every
   * RONNE_SKILL_SCANNER_ENV_* setting (the environment's over the file's). domains/scans reads them.
   */
  skillScanner?: {
    command?: string;
    timeout?: string;
    /** RONNE_SKILL_SCANNERS (136): the commands root may choose from, a JSON array of arrays. */
    commands?: string;
    /** RONNE_SKILL_SCANNER_HTTP_HOSTS (136): hosts a web-set endpoint may use despite the checks. */
    httpHosts?: string;
    /**
     * RONNE_SKILL_SCANNER_URL and RONNE_SKILL_SCANNER_SEMANTIC_URL (156): the scanner service's
     * addresses, and RONNE_SCAN_KEY, the key its proxy checks.
     */
    url?: string;
    semanticUrl?: string;
    scanKey?: string;
    env: Record<string, string>;
  };
};

/**
 * Reads the settings file, with environment variables taking precedence over it (an empty variable
 * counts as unset). Read on each call, so a finished setup is picked up after a restart.
 */
export const loadConfig = (options: { appDir?: string; env?: Env } = {}): AppConfig => {
  const env = options.env ?? process.env;
  const envFile = envFilePath(options.appDir, env);
  // The settings file is chosen at runtime, so it's not part of the build: without the ignore
  // comments, Turbopack would trace the whole project into the server output.
  const file: Env = existsSync(/*turbopackIgnore: true*/ envFile)
    ? parseEnv(readFileSync(/*turbopackIgnore: true*/ envFile, "utf8"))
    : {};
  const value = (key: string) => env[key] || file[key] || undefined;
  const withPrefix = (prefix: string): Record<string, string> =>
    Object.fromEntries(
      [...new Set([...Object.keys(file), ...Object.keys(env)])]
        .filter((key) => key.startsWith(prefix))
        .flatMap((key) => {
          const set = value(key);
          return set ? [[key, set]] : [];
        }),
    );

  return {
    envFile,
    databaseUrl: value("DATABASE_URL"),
    authSecret: value("AUTH_SECRET"),
    publicUrl: value("PUBLIC_URL"),
    storagePath: value("STORAGE_PATH") ?? defaultDataPath("storage", env),
    trustProxy: value("TRUST_PROXY") === "true",
    logLevel: value("LOG_LEVEL"),
    logFormat: value("LOG_FORMAT"),
    jobs: value("RONNE_JOBS"),
    updateCheck: value("RONNE_UPDATE_CHECK"),
    mailHosts: value("RONNE_MAIL_HOSTS"),
    gitHttpHosts: value("RONNE_GIT_HTTP_HOSTS"),
    searchContents: value("RONNE_SEARCH_CONTENTS"),
    searchContentsMaxKib: value("RONNE_SEARCH_CONTENTS_MAX_KIB"),
    search: {
      engine: value("RONNE_SEARCH_ENGINE"),
      url: value("RONNE_SEARCH_URL"),
      index: value("RONNE_SEARCH_INDEX"),
      username: value("RONNE_SEARCH_USERNAME"),
      password: value("RONNE_SEARCH_PASSWORD"),
      apiKey: value("RONNE_SEARCH_API_KEY"),
      httpHosts: value("RONNE_SEARCH_HTTP_HOSTS"),
      builtinFallback: value("RONNE_SEARCH_BUILTIN_FALLBACK"),
    },
    otel: withPrefix("OTEL_"),
    skillScanner: {
      command: value("RONNE_SKILL_SCANNER"),
      timeout: value("RONNE_SKILL_SCANNER_TIMEOUT"),
      commands: value("RONNE_SKILL_SCANNERS"),
      httpHosts: value("RONNE_SKILL_SCANNER_HTTP_HOSTS"),
      url: value("RONNE_SKILL_SCANNER_URL"),
      semanticUrl: value("RONNE_SKILL_SCANNER_SEMANTIC_URL"),
      scanKey: value("RONNE_SCAN_KEY"),
      env: withPrefix("RONNE_SKILL_SCANNER_ENV_"),
    },
  };
};

/** The instance can serve requests: setup has written a database URL and a secret. */
export const isConfigured = (
  config: AppConfig,
): config is AppConfig & { databaseUrl: string; authSecret: string } => {
  return Boolean(config.databaseUrl && config.authSecret);
};

/**
 * Why the server won't start with BETTER_AUTH_SECRETS set (105), or null. Better Auth would sign
 * sessions and encrypt two-factor secrets with it instead of AUTH_SECRET (it wins over the secret
 * Ronne passes), and then rotate-secret, the backups and a restore would handle the wrong one.
 */
export const secretsConflict = (env: Env = process.env): string | null =>
  env.BETTER_AUTH_SECRETS
    ? "BETTER_AUTH_SECRETS is set in the environment. Ronne uses AUTH_SECRET alone, so there's one secret to back up and to replace (rotate-secret): unset BETTER_AUTH_SECRETS, then start the server again."
    : null;
