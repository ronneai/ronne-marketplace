import { type IntervalHistogram, monitorEventLoopDelay } from "node:perf_hooks";

/**
 * The event loop's delay, for Admin › System (202): one histogram per process, started at boot
 * (`instrumentation.ts`) or on the first read, kept on globalThis so hot reloads share it, and
 * reset at each read so a figure covers the time since the last one.
 */
const store = globalThis as typeof globalThis & { __ronneEventLoop?: IntervalHistogram };

/** Starts the monitor once per process; later calls do nothing. */
export const startEventLoopMonitor = (): void => {
  if (store.__ronneEventLoop) return;
  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();
  store.__ronneEventLoop = histogram;
};

/** p50 and p99 in milliseconds since the last read, or null while there's no sample yet. */
export const readEventLoop = (): { p50Ms: number; p99Ms: number } | null => {
  startEventLoopMonitor();
  const histogram = store.__ronneEventLoop;
  if (!histogram || histogram.count === 0) return null;
  const result = {
    p50Ms: histogram.percentile(50) / 1e6,
    p99Ms: histogram.percentile(99) / 1e6,
  };
  histogram.reset();
  return result;
};
