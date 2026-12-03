import type { JobView, Level, StoragePanel } from "./system-status";

/**
 * The thresholds of Admin › System (202), fixed in code: not settings, so every instance reads its
 * colours the same way and the Documentation can say what they mean.
 */
export const STORAGE_FREE_WARNING = 0.1;
export const STORAGE_FREE_ERROR = 0.02;
export const EVENT_LOOP_P99_WARNING_MS = 200;
export const DATABASE_LATENCY_WARNING_MS = 500;

/** Free space as a share of the disk: under 10% is a warning, under 2% an error. */
export const spaceLevel = (space: StoragePanel["space"]): Level => {
  if (!space || space.total <= 0) return "ok";
  const free = space.free / space.total;
  if (free < STORAGE_FREE_ERROR) return "error";
  return free < STORAGE_FREE_WARNING ? "warning" : "ok";
};

/** Storage that won't take a write is an error. */
export const writableLevel = (writable: boolean): Level => (writable ? "ok" : "error");

/** Event-loop delay over 200 ms at the 99th percentile is a warning. */
export const eventLoopLevel = (eventLoop: { p99Ms: number } | null): Level =>
  eventLoop && eventLoop.p99Ms > EVENT_LOOP_P99_WARNING_MS ? "warning" : "ok";

/** A round trip over 500 ms is a warning. */
export const latencyLevel = (latencyMs: number): Level =>
  latencyMs > DATABASE_LATENCY_WARNING_MS ? "warning" : "ok";

/** A job whose last result failed is an error. */
export const jobLevel = (job: Pick<JobView, "lastResult">): Level =>
  job.lastResult?.status === "failed" ? "error" : "ok";

/** A service that answers slowly is a warning; one that doesn't answer is an error (203). */
export const serviceLevel = (state: "up" | "slow" | "down"): Level =>
  state === "down" ? "error" : state === "slow" ? "warning" : "ok";
