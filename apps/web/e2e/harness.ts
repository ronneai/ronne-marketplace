import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { E2E_PASSWORD, E2E_USERS } from "./users";

const appDir = resolve(import.meta.dirname, "..");

/** A free TCP port, found by a child process (the config is loaded synchronously). */
const freePort = (): number => {
  const script =
    "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})";
  return Number(execFileSync(process.execPath, ["-e", script], { encoding: "utf8" }).trim());
};

/**
 * Creates a throwaway instance for one test run: SQLite in a temporary folder, configured by
 * `pnpm run setup --yes`, plus the test users. Returns the environment for `next start`.
 *
 * Every setting is passed as an environment variable, which takes precedence over files: Next.js
 * loads apps/web/.env on its own, and a developer's local instance must never be used by the tests.
 */
/** A test server: its address, its settings, and the file its output goes to (feature 100). */
export type Instance = {
  baseURL: string;
  env: Record<string, string>;
  logFile: string;
  /**
   * When the seed ran, as an ISO time: its usage is dated from it, so a test works out the days
   * from it, not from its own clock, which may be past midnight UTC by then.
   */
  seededAt?: string;
};

export const prepareInstance = (): Instance => {
  const dir = mkdtempSync(join(tmpdir(), "ronne-e2e-"));
  const port = Number(process.env.E2E_PORT) || freePort();
  const baseURL = `http://localhost:${port}`;
  const envFile = join(dir, ".env");
  const base = {
    RONNE_ENV_FILE: envFile,
    DATABASE_URL: `file:${join(dir, "ronne.db")}`,
    STORAGE_PATH: join(dir, "storage"),
    PUBLIC_URL: baseURL,
  };
  const run = (args: string[], extra: Record<string, string> = {}) =>
    execFileSync("pnpm", ["exec", "tsx", ...args], {
      cwd: appDir,
      env: { ...process.env, ...base, ...extra },
      stdio: ["ignore", "ignore", "inherit"],
    });

  run(["scripts/setup.ts", "--yes"], {
    RONNE_ROOT_EMAIL: E2E_USERS.root,
    RONNE_ROOT_NAME: "Root",
    RONNE_ROOT_PASSWORD: E2E_PASSWORD,
  });
  const seededAt = new Date().toISOString();
  run(["e2e/seed.ts"], { RONNE_E2E_SEEDED_AT: seededAt });

  const written = parseEnv(readFileSync(envFile, "utf8"));
  return {
    baseURL,
    seededAt,
    logFile: join(dir, "server.log"),
    env: {
      ...base,
      AUTH_SECRET: written.AUTH_SECRET ?? "",
      TRUST_PROXY: "false",
      // A stand-in for SkillSpector (135): scanning stays off until a test turns it on.
      RONNE_SKILL_SCANNER: JSON.stringify([
        process.execPath,
        join(appDir, "e2e/fake-skillspector.mjs"),
      ]),
      // The scanner service and its choices a developer's `.env` could supply, set to empty, which
      // `loadConfig` counts as unset: an address would win over the stand-in command above.
      RONNE_SKILL_SCANNER_URL: "",
      RONNE_SKILL_SCANNER_SEMANTIC_URL: "",
      RONNE_SKILL_SCANNERS: "",
      RONNE_SCAN_KEY: "",
      // 136: the tests' fake LLM provider listens here, over http.
      RONNE_SKILL_SCANNER_HTTP_HOSTS: "127.0.0.1",
      // 205: the search engine a developer's `.env` could choose, set to empty (unset), so root's
      // choice on the Search tab counts; and 127.0.0.1 allowed over http, for an address there.
      RONNE_SEARCH_ENGINE: "",
      RONNE_SEARCH_URL: "",
      RONNE_SEARCH_INDEX: "",
      RONNE_SEARCH_USERNAME: "",
      RONNE_SEARCH_PASSWORD: "",
      RONNE_SEARCH_API_KEY: "",
      RONNE_SEARCH_HTTP_HOSTS: "127.0.0.1",
      // 190: the tests' fake SMTP server (189's, smtp-fake.ts) listens on this port, a relay the
      // operator allows, so email can be sent without leaving the machine.
      RONNE_MAIL_HOSTS: "127.0.0.1",
      // 211: the tests' git server (Gitea, docker/test-git-server.compose.yml) answers over plain
      // http on 127.0.0.1, a host the operator lists for git.
      RONNE_GIT_HTTP_HOSTS: "127.0.0.1",
      RONNE_E2E_SMTP_PORT: String(freePort()),
      NEXT_TELEMETRY_DISABLED: "1",
    },
  };
};

/**
 * An instance that isn't set up yet, for the web setup's tests (feature 036): a temporary folder,
 * a settings file that doesn't exist, and the settings a developer's `.env` could supply set to
 * empty, which `loadConfig` counts as unset. The server answers `/setup` (its readiness URL) and
 * 503 on `/api/health` until a test sets it up, so each test file gets its own.
 */
export const prepareBlankInstance = (): Instance & { dir: string } => {
  const dir = mkdtempSync(join(tmpdir(), "ronne-e2e-blank-"));
  const port = freePort();
  return {
    dir,
    baseURL: `http://localhost:${port}`,
    logFile: join(dir, "server.log"),
    env: {
      RONNE_ENV_FILE: join(dir, ".env"),
      // Its own data folder, so its setup code (161) is its own, not apps/web/data's.
      RONNE_DATA_DIR: dir,
      DATABASE_URL: "",
      AUTH_SECRET: "",
      PUBLIC_URL: "",
      STORAGE_PATH: join(dir, "storage"),
      TRUST_PROXY: "false",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  };
};
