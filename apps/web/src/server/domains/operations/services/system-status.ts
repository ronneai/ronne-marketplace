import { logger } from "../../../log";
import { requirePermission } from "../../identity/models/permissions";
import type { CurrentUser } from "../../identity/models/user";
import { SystemStatusLimitError } from "../exceptions/errors";
import {
  eventLoopLevel,
  jobLevel,
  latencyLevel,
  serviceLevel,
  spaceLevel,
  writableLevel,
} from "../models/system-levels";
import type {
  DatabasePanel,
  HostPanel,
  InstancePanel,
  JobsPanel,
  Level,
  Panel,
  ServicesPanel,
  StoragePanel,
  SystemStatus,
} from "../models/system-status";
import { serviceKey } from "../models/system-status";
import { SYSTEM_READS_PER_MINUTE, type SystemLimiter } from "./system-limiter";

const log = logger.child({ domain: "operations" });

/** Each panel gets this long; they are read at once, so the page waits for the slowest. */
export const PANEL_DEADLINE_MS = 2_000;
/** The probes take up to 3 seconds each, all at once (203). */
export const SERVICES_DEADLINE_MS = 3_500;

/** What reads each panel (`services/readers/`): the service only gathers, times and judges them. */
export type SystemReaders = {
  instance: () => InstancePanel | Promise<InstancePanel>;
  host: () => Promise<HostPanel>;
  database: () => Promise<DatabasePanel>;
  storage: () => Promise<StoragePanel>;
  jobs: () => Promise<JobsPanel>;
  services: () => Promise<ServicesPanel>;
};

export type SystemDeps = {
  readers: SystemReaders;
  limiter: SystemLimiter;
  /** Defaults to `PANEL_DEADLINE_MS`; tests make it short. */
  panelDeadlineMs?: number;
  /** The Services panel's own: the probes run for up to their 3 seconds. Defaults to 3.5 s. */
  servicesDeadlineMs?: number;
  now?: () => Date;
};

export type SystemActor = { user: CurrentUser | null };

class PanelTimeoutError extends Error {
  override readonly name: string = "PanelTimeoutError";
}

/** The promise's result, or a timeout. The late result is dropped, never an unhandled rejection. */
const withDeadline = <T>(work: Promise<T>, ms: number): Promise<T> => {
  work.catch(() => {});
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new PanelTimeoutError("A panel took too long")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
};

const readPanel = async <T, L extends string>(
  name: string,
  ms: number,
  load: () => T | Promise<T>,
  levels: (data: T) => Record<L, Level>,
): Promise<Panel<T, L>> => {
  try {
    const data = await withDeadline(Promise.resolve().then(load), ms);
    return { ok: true, data, levels: levels(data) };
  } catch (err) {
    const code = err instanceof PanelTimeoutError ? "timeout" : "failed";
    // The reason is for the log: a driver's message can name a host, so the page gets the code only.
    log.event("system.panel_failed", { panel: name, code, err });
    return { ok: false, code };
  }
};

/**
 * Admin › System (202): root's snapshot of the instance. Each panel is read on its own with its own
 * deadline, so one that hangs or throws shows its own error while the others still show, and each
 * figure with a threshold is given its level. Reading is limited per person (109).
 */
export const systemStatus = async (deps: SystemDeps, actor: SystemActor): Promise<SystemStatus> => {
  requirePermission(actor.user, "system.view");
  const user = actor.user as CurrentUser;
  const decision = await deps.limiter.consume(user.id);
  if (!decision.allowed)
    throw new SystemStatusLimitError(SYSTEM_READS_PER_MINUTE, decision.retryAfterSeconds);

  const ms = deps.panelDeadlineMs ?? PANEL_DEADLINE_MS;
  const { readers } = deps;
  const [instance, host, database, storage, jobs, services] = await Promise.all([
    readPanel("instance", ms, readers.instance, (data) => ({
      eventLoop: eventLoopLevel(data.eventLoop),
    })),
    readPanel("host", ms, readers.host, () => ({})),
    readPanel("database", ms, readers.database, (data) => ({
      latency: latencyLevel(data.latencyMs),
    })),
    readPanel("storage", ms, readers.storage, (data) => ({
      writable: writableLevel(data.writable),
      space: spaceLevel(data.space),
    })),
    readPanel("jobs", ms, readers.jobs, (data) =>
      Object.fromEntries(data.jobs.map((job) => [job.name, jobLevel(job)])),
    ),
    readPanel(
      "services",
      deps.servicesDeadlineMs ?? SERVICES_DEADLINE_MS,
      readers.services,
      (data) =>
        Object.fromEntries(data.rows.map((row) => [serviceKey(row), serviceLevel(row.state)])),
    ),
  ]);
  return {
    at: (deps.now?.() ?? new Date()).toISOString(),
    instance,
    host,
    database,
    storage,
    jobs,
    services,
  };
};
