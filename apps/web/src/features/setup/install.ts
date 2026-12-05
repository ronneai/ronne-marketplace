import { type AppConfig, loadConfig } from "@/server/config";
import type { CreatedDb } from "@/server/db/create-db";
import { getAppDb } from "@/server/db/instance";
import { DatabaseAheadOfAppError } from "@/server/db/migrate";
import { redactDatabaseUrl } from "@/server/db/url";
import {
  InvalidEmailError,
  InvalidNameError,
  InvalidPasswordError,
  RootAlreadyExistsError,
} from "@/server/domains/identity/exceptions/errors";
import type { RootOrigin } from "@/server/domains/identity/services/root-account";
import { instanceHost } from "@/server/domains/mail/services/mail-admin";
import { type Logger, logger } from "@/server/log";
import { hostCommand, setupCommand } from "@/server/runtime";
import { buildDatabaseUrl } from "@/server/setup/database-url";
import { EnvMergeError } from "@/server/setup/env-file";
import { normalizePublicUrl, PUBLIC_URL_RULE } from "@/server/setup/public-url";
import {
  checkSetupCode,
  deleteSetupCode,
  readSetupCode,
  setupCodePath,
} from "@/server/setup/setup-code";
import { type SetupCodeLimiter, setupCodeLimiter } from "@/server/setup/setup-code-limit";
import { getSetupState, markSetupReady, type SetupState } from "@/server/setup/state";
import {
  applyMigrations,
  checkDatabase,
  createRootAccount,
  writeSettings,
} from "@/server/setup/steps";
import { readDatabaseAnswers, readRootInput, readValues } from "./form";
import {
  type InstallState,
  PENDING_STEPS,
  type SetupError,
  type SetupNotice,
  type StepOutcome,
  type TestResult,
} from "./types";

/**
 * The web setup's steps (feature 036), over `server/setup/steps.ts`, as functions of a context
 * so they can be tested against a temporary app folder. `actions.ts` wraps them as server actions.
 */
export type SetupContext = {
  appDir: string;
  /** The settings file (`envFilePath`), also what `env.RONNE_ENV_FILE` names. */
  envPath: string;
  env: Record<string, string | undefined>;
  getDb: (url: string) => CreatedDb;
  origin: RootOrigin;
  /** The setup code every step asks for (161): its file, and the limit on wrong ones. */
  setupCode: { path: string; limiter: SetupCodeLimiter };
  /** Where refused codes are logged: the server's logger by default. */
  log?: Logger;
};

/** The form field that carries the setup code. */
export const SETUP_CODE_FIELD = "setup.code";

export const ALREADY_SET_UP = "Someone already set this instance up. Sign in.";
export const DATABASE_UNAVAILABLE =
  "The database in the settings isn't answering, so the setup won't run: it never changes a configured instance from the browser. Fix the database, or the settings on the server (pnpm run setup, or rmk-server setup), then reload.";
const NOT_CONFIGURED = "Write the settings first.";

const error = (
  code: SetupError["code"],
  section: SetupError["section"],
  message: string,
  extra: Partial<SetupError> = {},
): StepOutcome => ({ ok: false, error: { code, section, message, ...extra } });

type Said = NonNullable<SetupError["say"]>;

/** The words of `admin.setup.errors` that say the same as the English beside it. */
const say = (key: string, values?: Said["values"]): Said => ({ key: `errors.${key}`, values });

/** The words of `admin.setup.detail` for a finished step. */
const done = (key: string, values?: Said["values"]): Said => ({ key: `detail.${key}`, values });

const config = (context: SetupContext): AppConfig =>
  loadConfig({ appDir: context.appDir, env: context.env });

/**
 * The setup code's check (161), after the state's: the file is read only on an instance that isn't
 * set up. No file (or one that holds no code) refuses; then the typed code is compared in constant
 * time, and the right one always passes. A wrong code counts against the limit and is logged,
 * without the code typed; past the limit, wrong codes get their own answer and no line.
 */
const codeRefusal = async (
  context: SetupContext,
  form: FormData,
): Promise<SetupError | undefined> => {
  const log = context.log ?? logger.child({ domain: "setup" });
  const command = hostCommand("setup-code", context.env);
  const setup = setupCommand(context.env);
  let stored: string | null;
  try {
    stored = readSetupCode(context.setupCode.path);
  } catch {
    // Unreadable (not ours, a folder of that name): the same as none, for the person at the page.
    stored = null;
  }
  if (!stored) {
    log.event("setup.code_refused", { reason: "missing" });
    return {
      code: "setup_code_missing",
      section: "code",
      field: SETUP_CODE_FIELD,
      message: `No setup code on this server: restart it, or run \`${command}\`. Or set it up from the terminal: \`${setup}\`.`,
      say: say("setup_code_missing", { command, setup }),
    };
  }
  const typed = form.get(SETUP_CODE_FIELD);
  // The right code always passes: at 128 bits, the limit isn't what stops guessing, and a stranger
  // filling it must never lock the owner out (without TRUST_PROXY, only the total applies).
  if (checkSetupCode(typeof typed === "string" ? typed : "", stored)) return undefined;
  const ip = context.origin.ipAddress ?? null;
  // Past the limit, a wrong code gets its own answer and no line: the log can't be flooded.
  if (!(await context.setupCode.limiter.check(ip)).allowed)
    return {
      code: "setup_code_rate_limited",
      section: "code",
      field: SETUP_CODE_FIELD,
      message: `Too many wrong setup codes, and that one is wrong too. This server's code is in its log, or run \`${command}\`.`,
      say: say("setup_code_rate_limited", { command }),
    };
  await context.setupCode.limiter.recordWrong(ip);
  log.event("setup.code_refused", { reason: "wrong" });
  // Once, as the limit is reached.
  if (!(await context.setupCode.limiter.check(ip)).allowed) log.event("setup.code_rate_limited");
  return {
    code: "setup_code_wrong",
    section: "code",
    field: SETUP_CODE_FIELD,
    message: `That isn't this server's setup code. It's in the server's log, or run \`${command}\`.`,
    say: say("setup_code_wrong", { command }),
  };
};

/**
 * The guard every step runs first. The setup runs only on an instance that isn't set up yet:
 * `not_configured`, or `incomplete` (its database answered, with no root). Never `ready`, and never
 * `unavailable`: there are settings, but the database doesn't answer, which anyone can wait for
 * (and, on a server database, cause), so the browser must never get to point a configured instance
 * at another database (036; security audit AUTHZ-1, 2026-10-05). Production remembers `ready`, so
 * refusing a set-up instance costs no database query. Then the setup code (161): only whoever
 * started the server, who can read its log or its data folder, gets past.
 */
const refusal = async (
  context: SetupContext,
  section: SetupError["section"],
  form: FormData,
): Promise<{ state: SetupState; refused?: SetupError }> => {
  const current = await getSetupState(config(context), { getDb: context.getDb });
  if (current === "ready")
    return {
      state: current,
      refused: {
        code: "already_set_up",
        section,
        message: ALREADY_SET_UP,
        say: say("already_set_up"),
      },
    };
  if (current === "unavailable")
    return {
      state: current,
      refused: {
        code: "database_unavailable",
        section,
        message: DATABASE_UNAVAILABLE,
        say: say("database_unavailable"),
      },
    };
  const refused = await codeRefusal(context, form);
  return refused ? { state: current, refused } : { state: current };
};

/** The database URL the form asks for, or the one already in the settings when asked to keep it. */
const databaseUrlFrom = async (
  context: SetupContext,
  form: FormData,
): Promise<{ ok: true; url: string } | { ok: false; error: SetupError }> => {
  const current = config(context).databaseUrl;
  if (form.get("database.keep") === "on" && current) return { ok: true, url: current };
  const answers = readDatabaseAnswers(form);
  if (!answers.ok) return answers;
  return { ok: true, url: buildDatabaseUrl(answers.answers) };
};

const test = async (context: SetupContext, url: string): Promise<TestResult> => {
  const check = await checkDatabase(url, { appDir: context.appDir });
  if (check.ok) return check;
  return {
    ok: false,
    error: {
      code: "database",
      section: "database",
      message: check.problem.explanation,
      detail: check.problem.detail,
    },
  };
};

/** "Test connection": the same checks and words as the terminal. */
export const testDatabaseWith = async (
  context: SetupContext,
  form: FormData,
): Promise<TestResult> => {
  const { refused } = await refusal(context, "database", form);
  if (refused) return { ok: false, error: refused };
  const url = await databaseUrlFrom(context, form);
  if (!url.ok) return url;
  return test(context, url.url);
};

/** Step 1: check the database, then write the settings file. */
export const installSettingsWith = async (
  context: SetupContext,
  form: FormData,
): Promise<StepOutcome> => {
  const { refused } = await refusal(context, "database", form);
  if (refused) return { ok: false, error: refused };
  const url = await databaseUrlFrom(context, form);
  if (!url.ok) return { ok: false, error: url.error };
  const checked = await test(context, url.url);
  if (!checked.ok) return checked;

  // The environment wins over the file, so a PUBLIC_URL there is what the instance uses.
  const publicUrl = normalizePublicUrl(context.env.PUBLIC_URL || readValues(form).publicUrl);
  if (!publicUrl)
    return error("invalid", "instance", PUBLIC_URL_RULE, {
      field: "public_url",
      say: say("public_url_rule"),
    });

  try {
    const written = writeSettings({
      appDir: context.appDir,
      envPath: context.envPath,
      databaseUrl: url.url,
      publicUrl,
      env: context.env,
    });
    const notices: SetupNotice[] = [];
    if (checked.warning) notices.push({ text: checked.warning });
    if (written.weakSecret)
      notices.push({
        text: "The AUTH_SECRET already in the settings is shorter than 32 characters. It's kept, but consider replacing it.",
        say: say("weak_secret"),
      });
    if (written.restartNeeded)
      notices.push({
        text: "The settings were written, but this process still uses values from its environment. Restart it and reload this page.",
        say: say("restart_needed"),
      });
    return {
      ok: true,
      detail: `Settings written to ${written.envPath}`,
      say: done("settings", { path: written.envPath }),
      notices,
    };
  } catch (caught) {
    // A settings file that can't be merged safely (a key line inside a multi-line value): unchanged.
    if (caught instanceof EnvMergeError)
      return error("settings_unwritable", "database", caught.message);
    const code = (caught as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM" || code === "EROFS" || code === "ENOENT") {
      const fix =
        context.env.RONNE_RUNTIME === "docker"
          ? " In Docker, the data volume is owned by root: run `docker compose run --rm --user root web chown -R 1000:1000 /app/data` once."
          : "";
      return error(
        "settings_unwritable",
        "database",
        `The settings file ${context.envPath} can't be written: ${(caught as Error).message}.${fix}`,
        {
          say: say("settings_unwritable", {
            path: context.envPath,
            reason: (caught as Error).message,
            docker: context.env.RONNE_RUNTIME === "docker",
          }),
        },
      );
    }
    throw caught;
  }
};

/** Step 2: apply the pending migrations to the database in the settings. */
export const installMigrationsWith = async (
  context: SetupContext,
  form: FormData,
): Promise<StepOutcome> => {
  const { state: current, refused } = await refusal(context, "database", form);
  if (refused) return { ok: false, error: refused };
  if (current === "not_configured")
    return error("not_configured", "database", NOT_CONFIGURED, { say: say("not_configured") });
  const url = config(context).databaseUrl as string;
  try {
    const { applied } = await applyMigrations(url, { appDir: context.appDir });
    return {
      ok: true,
      detail:
        applied.length === 0 ? "Database up to date" : `Migrations applied (${applied.length})`,
      say: applied.length === 0 ? done("upToDate") : done("migrations", { count: applied.length }),
      notices: [],
    };
  } catch (caught) {
    if (caught instanceof DatabaseAheadOfAppError)
      return error("database_ahead", "database", caught.message);
    return error(
      "migration_failed",
      "database",
      `A migration failed on ${redactDatabaseUrl(url)}: ${(caught as Error).message}`,
      {
        say: say("migration_failed", {
          database: redactDatabaseUrl(url),
          reason: (caught as Error).message,
        }),
      },
    );
  }
};

/** Step 3: create the root account, and mark the instance ready. */
export const installRootWith = async (
  context: SetupContext,
  form: FormData,
): Promise<StepOutcome> => {
  const { state: current, refused } = await refusal(context, "root", form);
  if (refused) return { ok: false, error: refused };
  if (current === "not_configured")
    return error("not_configured", "root", NOT_CONFIGURED, { say: say("not_configured") });
  const input = readRootInput(form);
  if (input.password !== input.again)
    return error("mismatch", "root", "The two passwords don't match.", {
      field: "root.password_again",
      say: say("passwords_mismatch"),
    });
  const url = config(context).databaseUrl as string;
  try {
    const root = await createRootAccount(
      url,
      { appDir: context.appDir },
      { email: input.email, name: input.name, password: input.password },
      // The instance's host is a context word for the password (196).
      { ...context.origin, host: instanceHost(config(context).publicUrl) },
    );
    markSetupReady(url);
    // Root exists: the code has done its job (161). A file that can't be removed is only logged:
    // the setup is finished, and a set-up instance never reads it again.
    try {
      deleteSetupCode(context.setupCode.path);
    } catch (err) {
      (context.log ?? logger.child({ domain: "setup" })).event("setup.code_not_deleted", { err });
    }
    return {
      ok: true,
      detail: `Root account created (${root.email})`,
      say: done("root", { email: root.email }),
      notices: [],
      email: root.email,
    };
  } catch (caught) {
    if (caught instanceof InvalidEmailError)
      return error("invalid", "root", caught.message, { field: "root.email" });
    if (caught instanceof InvalidNameError)
      return error("invalid", "root", caught.message, { field: "root.name" });
    if (caught instanceof InvalidPasswordError)
      return error("invalid", "root", caught.message, {
        field: "root.password",
        // The blocklist's refusal in the reader's language (196); the length rule is checked in
        // the form first.
        ...(caught.reason === "common" ? { say: say("password_common") } : {}),
      });
    if (caught instanceof RootAlreadyExistsError)
      return error("already_set_up", "root", ALREADY_SET_UP, { say: say("already_set_up") });
    throw caught;
  }
};

/** The whole install in one request, for the form without JavaScript. */
export const installAllWith = async (
  context: SetupContext,
  previous: InstallState,
  form: FormData,
): Promise<InstallState> => {
  const next: InstallState = {
    steps: { ...PENDING_STEPS },
    notices: [],
    values: readValues(form, previous.values),
  };
  const run = async (
    name: keyof InstallState["steps"],
    step: () => Promise<StepOutcome>,
  ): Promise<StepOutcome> => {
    const outcome = await step();
    if (outcome.ok) {
      next.steps[name] = { status: "done", detail: outcome.detail, say: outcome.say };
      next.notices.push(...outcome.notices);
    } else {
      next.steps[name] = {
        status: "failed",
        detail: outcome.error.message,
        say: outcome.error.say,
      };
      next.error = outcome.error;
    }
    return outcome;
  };
  const settings = await run("settings", () => installSettingsWith(context, form));
  if (!settings.ok) return next;
  const migrations = await run("migrations", () => installMigrationsWith(context, form));
  if (!migrations.ok) return next;
  const root = await run("root", () => installRootWith(context, form));
  if (root.ok && root.email) next.done = { email: root.email };
  return next;
};

/** The context the running app uses: its folder, its settings file, its environment. */
export const appContext = (origin: RootOrigin): SetupContext => {
  const env = process.env;
  const appDir = process.cwd();
  return {
    appDir,
    envPath: loadConfig({ appDir, env }).envFile,
    env,
    // The app's pool for that URL: a new pool per call would never be closed, and a burst of setup
    // requests would hold one connection each.
    getDb: (url) => getAppDb(url, appDir),
    origin,
    setupCode: { path: setupCodePath(env), limiter: setupCodeLimiter() },
  };
};
