import type { DatabaseDialect } from "../../../db/url";
import type { JobLastResult } from "../../../jobs/run-job";
import type { Runtime } from "../../../runtime";
import type { ProbeCode, ProbeKind, ProbeState } from "../services/probes/probe";

/**
 * What Admin › System shows (202): one panel per part of the instance, each read on its own. Plain
 * data, sent to the page as is: nothing here may hold a URL, a credential, an environment value or a
 * secret (the service's test checks a whole result).
 */

export type ServiceManager = "systemd" | "launchd";

/** The process, as this replica sees itself. */
export type InstancePanel = {
  version: string;
  runtime: Runtime;
  /** The OS service manager running it, when one is: systemd (INVOCATION_ID) or launchd (XPC_SERVICE_NAME). */
  service: ServiceManager | null;
  node: string;
  /** The replica that answered (M17): its host name and process id. */
  hostName: string;
  pid: number;
  uptimeSeconds: number;
  memory: { rss: number; heapUsed: number; heapTotal: number };
  /** CPU used since the last read, as a percentage of one core; null on the first read. */
  cpuPercent: number | null;
  /** Event-loop delay since the last read, in milliseconds; null before the monitor has a sample. */
  eventLoop: { p50Ms: number; p99Ms: number } | null;
};

/** The machine, or with cgroup limits, the container it runs in. */
export type HostPanel = {
  platform: string;
  cpus: number;
  /** The 1-, 5- and 15-minute load averages (zeros on Windows). */
  loadAverage: [number, number, number];
  memory: { total: number; free: number };
  /** cgroup v2 limits, when the process runs under them; null otherwise. */
  container: ContainerLimits | null;
};

export type ContainerLimits = {
  /** Bytes, or null for no limit (`max`). */
  memoryMax: number | null;
  memoryCurrent: number | null;
  /** Cores (quota / period), or null for no limit. */
  cpuMax: number | null;
};

export type DatabasePanel = {
  dialect: DatabaseDialect;
  /** "SQLite 3.50.1", "PostgreSQL 15.14", "MariaDB 11.4.2". */
  server: string;
  latencyMs: number;
  migrations: { applied: number; latest: string | null };
  /** Bytes, or null when the database won't say. */
  sizeBytes: number | null;
};

export type StoragePanel = {
  kind: "local";
  /** The storage folder, as root set it in setup. */
  path: string;
  writable: boolean;
  /** Free and total bytes of the disk it's on, or null when the adapter can't tell. */
  space: { free: number; total: number } | null;
  /** Published versions: their count and the bytes the database records for them. */
  published: { versions: number; bytes: number };
};

export type JobView = {
  name: string;
  lastRunAt: string | null;
  lastResult: JobLastResult | null;
  running: boolean;
};

export type JobsPanel = {
  /** RONNE_JOBS=off: nothing runs on its own. */
  schedulerOff: boolean;
  jobs: JobView[];
};

/**
 * A service Ronne reaches (203): one row per configured service, from one probe, or for the API
 * mail providers from the outbox. Never an address, a response or an exception's message.
 */
export type ServiceRow = {
  kind: ProbeKind | "mail_api" | "database";
  /** Tells apart two rows of one kind: a sign-in provider's id, otherwise the kind. */
  id: string;
  state: ProbeState;
  /** Null for a row with no request (the collector, the outbox). */
  latencyMs: number | null;
  checkedAt: string;
  code: ProbeCode | null;
  /**
   * The search index, for `search` (205): the engine answering, whether an external index is being
   * built, its items, its size (the text indexed for Built-in) and when it last caught up.
   */
  search?: {
    answering: string;
    building: boolean;
    documents: number | null;
    bytes: number | null;
    updatedAt: string | null;
  };
  /** The outbox, for `mail_api`: waiting, failed in the last hour, and the last result. */
  mail?: {
    queued: number;
    failedLastHour: number;
    last: { status: "working" | "failing"; at: string } | null;
  };
};

export type ServicesPanel = { rows: ServiceRow[] };

/** A row's key in the panel's levels. */
export const serviceKey = (row: Pick<ServiceRow, "kind" | "id">) => `${row.kind}:${row.id}`;

/** A figure's state: amber and red are for warnings and errors only (032). */
export type Level = "ok" | "warning" | "error";

/** Why a panel couldn't be read: it took too long, or it threw. The reason is in the log, never here. */
export type PanelFailure = "timeout" | "failed";

/** One panel, read on its own: its data and the level of each figure that has a threshold. */
export type Panel<T, L extends string = never> =
  | { ok: true; data: T; levels: Record<L, Level> }
  | { ok: false; code: PanelFailure };

/** Everything Admin › System shows (202), read at `at`. */
export type SystemStatus = {
  at: string;
  instance: Panel<InstancePanel, "eventLoop">;
  host: Panel<HostPanel>;
  database: Panel<DatabasePanel, "latency">;
  storage: Panel<StoragePanel, "writable" | "space">;
  /** Each job's level, by name. */
  jobs: Panel<JobsPanel, string>;
  /** The services Ronne reaches (203), each row's level by `serviceKey`. */
  services: Panel<ServicesPanel, string>;
};
