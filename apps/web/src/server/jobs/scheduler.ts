import { version } from "../../../package.json";
import { isConfigured, loadConfig } from "../config";
import { getAppDb } from "../db/instance";
import { parseMailRelays } from "../domains/mail/models/mail-settings";
import type { MailTransport } from "../domains/mail/models/message";
import { onMailQueued } from "../domains/mail/services/notices";
import { deliverDue } from "../domains/mail/services/outbox";
import { logger } from "../log";
import { MAIL_OUTBOX_JOB, runMailOutboxJob } from "./mail-outbox-job";
import { RETENTION_JOB, runRetentionJob } from "./retention-job";
import { runSkillScansOn, SKILL_SCAN_JOB } from "./skill-scan-job";
import { runUpdateCheckJob, UPDATE_CHECK_JOB } from "./update-check-job";

/**
 * The in-process scheduler (feature 102): runs the retention purge 5 minutes after the server
 * starts and every 6 hours after, under the job's lease, so several processes or replicas (111)
 * never run it at once. `RONNE_JOBS=off` turns it off, for an operator who runs `rmk-server
 * purge` from cron instead. Before setup there's no database: each tick checks the settings
 * again, so a setup done while the server runs is picked up at the next tick.
 */
export const FIRST_RUN_MS = 5 * 60 * 1000;
export const EVERY_MS = 6 * 60 * 60 * 1000;
/** The security scan's queue (135) is looked at every minute, from a minute after start. */
export const SCAN_EVERY_MS = 60 * 1000;

/** The upgrade check (140): 10 minutes after start, then every 24 hours. */
export const UPDATE_FIRST_MS = 10 * 60 * 1000;
export const UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;

type Timers = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

export type SchedulerOptions = {
  env?: Record<string, string | undefined>;
  timers?: Timers;
  /** The job to run at each tick; the retention purge by default. */
  run?: () => Promise<unknown>;
  /** Its name in the log; `retention_purge` by default. */
  job?: string;
  /** When the first and each next tick run; the retention purge's by default. */
  firstMs?: number;
  everyMs?: number;
};

const log = logger.child({ domain: "jobs" });

/** Every job the scheduler runs, by its name in the `jobs` table: what Admin › System lists (202). */
export const SCHEDULED_JOBS = [
  RETENTION_JOB,
  SKILL_SCAN_JOB,
  UPDATE_CHECK_JOB,
  MAIL_OUTBOX_JOB,
] as const;

/** Whether `RONNE_JOBS` turns the scheduler off: `off` (any case), `0` or `false`. */
export const jobsOff = (value: string | undefined): boolean =>
  ["off", "0", "false"].includes((value ?? "").trim().toLowerCase());

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => {
    const handle = setTimeout(fn, ms);
    // Never keeps the process alive on its own: a server that is stopping stops.
    handle.unref();
    return handle;
  },
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

const runRetention = async (env: Record<string, string | undefined>) => {
  const config = loadConfig({ env });
  if (!isConfigured(config)) {
    log.debug("Jobs skipped: the instance isn't set up yet");
    return;
  }
  const { db, dialect } = getAppDb(config.databaseUrl);
  await runRetentionJob({ db, dialect });
};

/**
 * The security scan's queue (135), with this instance's settings: `runSkillScansOn` says what runs.
 * Without a scanner command the waiting scans still run, and fail `not configured`, which settings
 * show: they never stay "Scanning…" for good.
 */
export const runSkillScans = async (env: Record<string, string | undefined>) => {
  const config = loadConfig({ env });
  if (!isConfigured(config)) return;
  const { db, dialect } = getAppDb(config.databaseUrl);
  await runSkillScansOn({ db, dialect }, config.skillScanner ?? { env: {} }, {
    authSecret: config.authSecret,
  });
};

/** The upgrade check (140) with this instance's settings; quiet before setup. */
export const runUpdateCheck = async (env: Record<string, string | undefined>) => {
  const config = loadConfig({ env });
  if (!isConfigured(config)) return;
  const { db, dialect } = getAppDb(config.databaseUrl);
  await runUpdateCheckJob({ db, dialect }, { fetch, current: version, env: config.updateCheck });
};

export const UPDATE_SCHEDULE = {
  job: UPDATE_CHECK_JOB,
  firstMs: UPDATE_FIRST_MS,
  everyMs: UPDATE_EVERY_MS,
} as const;

/** The outbox (189): 30 seconds after start, then every 30 seconds. */
export const MAIL_EVERY_MS = 30 * 1000;

/** The outbox's run with this instance's settings: the operator's relays and AUTH_SECRET. */
export const runMailOutbox = async (env: Record<string, string | undefined>) => {
  const config = loadConfig({ env });
  if (!isConfigured(config)) return;
  const { db, dialect } = getAppDb(config.databaseUrl);
  await runMailOutboxJob(
    { db, dialect },
    { authSecret: config.authSecret, allowedHosts: parseMailRelays(config.mailHosts) },
  );
};

export const MAIL_SCHEDULE = {
  job: MAIL_OUTBOX_JOB,
  firstMs: MAIL_EVERY_MS,
  everyMs: MAIL_EVERY_MS,
} as const;

/** When the scan queue is looked at: a minute after start, then every minute. */
export const SCAN_SCHEDULE = {
  job: SKILL_SCAN_JOB,
  firstMs: SCAN_EVERY_MS,
  everyMs: SCAN_EVERY_MS,
} as const;

/**
 * Starts the ticks and returns a function that stops them. A tick that is still running when the
 * next is due is left alone: the next tick is scheduled only once a run ends, so one process never
 * has two runs at once (the lease covers two processes).
 */
export const startScheduler = (options: SchedulerOptions = {}): (() => void) => {
  const env = options.env ?? process.env;
  const timers = options.timers ?? defaultTimers;
  const run = options.run ?? (() => runRetention(env));
  const job = options.job ?? "retention_purge";
  let stopped = false;
  let handle: unknown;
  const tick = async () => {
    if (stopped) return;
    try {
      await run();
    } catch (error) {
      // runJob never throws; this is for the settings or the connection failing before it.
      log.event("job.failed", { job, ms: 0, err: error });
    }
    if (!stopped) handle = timers.setTimeout(tick, options.everyMs ?? EVERY_MS);
  };
  handle = timers.setTimeout(tick, options.firstMs ?? FIRST_RUN_MS);
  return () => {
    stopped = true;
    timers.clearTimeout(handle);
  };
};

// One scheduler per process, whatever Next.js's bundles do with this module.
const store = globalThis as typeof globalThis & { __ronneJobsStop?: () => void };

/** Stops what `startJobsIfOn` started, so it can start again (tests). */
export const stopJobs = (): void => {
  store.__ronneJobsStop?.();
  store.__ronneJobsStop = undefined;
};

/** What `register()` calls at start: the scheduler, unless `RONNE_JOBS` turns it off. */
export const startJobsIfOn = (
  env: Record<string, string | undefined> = process.env,
  /** For tests: their timers, and what the retention and scan ticks run. */
  options: {
    timers?: Timers;
    runRetention?: () => Promise<unknown>;
    runScans?: () => Promise<unknown>;
    runUpdates?: () => Promise<unknown>;
    runMail?: () => Promise<unknown>;
  } = {},
): void => {
  if (store.__ronneJobsStop) return;
  if (jobsOff(loadConfig({ env }).jobs)) {
    log.info("Scheduled jobs are off (RONNE_JOBS): run rmk-server purge from cron");
    return;
  }
  const { timers } = options;
  const stopRetention = startScheduler({ env, timers, run: options.runRetention });
  const stopScans = startScheduler({
    env,
    timers,
    ...SCAN_SCHEDULE,
    run: options.runScans ?? (() => runSkillScans(env)),
  });
  const stopUpdates = startScheduler({
    env,
    timers,
    ...UPDATE_SCHEDULE,
    run: options.runUpdates ?? (() => runUpdateCheck(env)),
  });
  const stopMail = startScheduler({
    env,
    timers,
    ...MAIL_SCHEDULE,
    run: options.runMail ?? (() => runMailOutbox(env)),
  });
  store.__ronneJobsStop = () => {
    stopRetention();
    stopScans();
    stopUpdates();
    stopMail();
  };
};

// One scan run at a time in this process; a kick during a run asks for one more after it.
const kicks = globalThis as typeof globalThis & {
  __ronneScanRun?: Promise<void>;
  __ronneScanAgain?: boolean;
};

/**
 * Starts the scan job now, without waiting for it (135): called after a submission queued a scan.
 * Does nothing with `RONNE_JOBS=off`; the lease keeps other processes from scanning at once.
 */
export const kickSkillScans = (
  env: Record<string, string | undefined> = process.env,
  /** What a kick runs; tests pass their own. */
  run: (env: Record<string, string | undefined>) => Promise<unknown> = runSkillScans,
): void => {
  if (jobsOff(loadConfig({ env }).jobs)) return;
  if (kicks.__ronneScanRun) {
    kicks.__ronneScanAgain = true;
    return;
  }
  const loop = async () => {
    do {
      kicks.__ronneScanAgain = false;
      try {
        await run(env);
      } catch (error) {
        log.event("job.failed", { job: SKILL_SCAN_JOB, ms: 0, err: error });
      }
    } while (kicks.__ronneScanAgain);
    kicks.__ronneScanRun = undefined;
  };
  kicks.__ronneScanRun = loop();
};

// One outbox run at a time in this process; a kick during a run asks for one more after it.
const mailKicks = globalThis as typeof globalThis & {
  __ronneMailRun?: Promise<void>;
  __ronneMailIds?: Set<string>;
};

/** Sends these rows now, outside the job's lease: each row's claim keeps two runs apart. */
export const sendMailNow = async (
  env: Record<string, string | undefined>,
  ids: readonly string[],
  /** For tests: the database, and a send in place of the transport's. */
  test: { open?: typeof getAppDb; send?: MailTransport["send"] } = {},
) => {
  const config = loadConfig({ env });
  if (!isConfigured(config)) return;
  const { db, dialect } = (test.open ?? getAppDb)(config.databaseUrl);
  await deliverDue(
    { db, dialect },
    { authSecret: config.authSecret, allowedHosts: parseMailRelays(config.mailHosts) },
    { ids, send: test.send },
  );
};

/**
 * Tries the rows a request just queued (189), once the change that queued them has committed, so
 * a person waiting for a code gets it in seconds. Only those rows: retries are the scheduler's.
 * It runs whether or not RONNE_JOBS is on, and outside the job's lease, so a scheduled run in
 * progress doesn't hold it up. One loop at a time in this process; rows kicked during a run go in
 * the next turn of it.
 */
export const kickMailOutbox = (
  ids: readonly string[],
  env: Record<string, string | undefined> = process.env,
  /** What a kick runs; tests pass their own. */
  run: (
    env: Record<string, string | undefined>,
    ids: readonly string[],
  ) => Promise<unknown> = sendMailNow,
): Promise<void> => {
  if (ids.length === 0) return mailKicks.__ronneMailRun ?? Promise.resolve();
  mailKicks.__ronneMailIds ??= new Set();
  for (const id of ids) mailKicks.__ronneMailIds.add(id);
  if (mailKicks.__ronneMailRun) return mailKicks.__ronneMailRun;
  const loop = async () => {
    while (mailKicks.__ronneMailIds && mailKicks.__ronneMailIds.size > 0) {
      const batch = [...mailKicks.__ronneMailIds];
      mailKicks.__ronneMailIds.clear();
      try {
        await run(env, batch);
      } catch (error) {
        log.event("job.failed", { job: MAIL_OUTBOX_JOB, ms: 0, err: error });
      }
    }
    mailKicks.__ronneMailRun = undefined;
  };
  mailKicks.__ronneMailRun = loop();
  return mailKicks.__ronneMailRun;
};

/**
 * What `register()` calls at start (189): every notice a request queued is tried as soon as its
 * transaction commits, through the kick above, whether or not RONNE_JOBS is on.
 */
export const sendQueuedMailAtOnce = (env: Record<string, string | undefined> = process.env): void =>
  onMailQueued((ids) => {
    void kickMailOutbox(ids, env);
  });
