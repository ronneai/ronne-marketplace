import { hostname } from "node:os";
import { version } from "../../../../../../package.json";
import { runtimeOf } from "../../../../runtime";
import type { InstancePanel, ServiceManager } from "../../models/system-status";
import { readEventLoop } from "../event-loop";

type CpuUsage = { user: number; system: number };

export type InstanceSources = {
  env: Record<string, string | undefined>;
  version: string;
  node: string;
  hostName: () => string;
  pid: number;
  uptime: () => number;
  memory: () => { rss: number; heapUsed: number; heapTotal: number };
  cpuUsage: () => CpuUsage;
  /** Milliseconds, monotonic. */
  clock: () => number;
  eventLoop: () => InstancePanel["eventLoop"];
};

const processSources = (): InstanceSources => ({
  env: process.env,
  version,
  node: process.versions.node,
  hostName: hostname,
  pid: process.pid,
  uptime: () => process.uptime(),
  memory: () => {
    const { rss, heapUsed, heapTotal } = process.memoryUsage();
    return { rss, heapUsed, heapTotal };
  },
  cpuUsage: () => process.cpuUsage(),
  clock: () => performance.now(),
  eventLoop: readEventLoop,
});

// The previous read, per process, so CPU is measured between two reads (globalThis: hot reloads).
const store = globalThis as typeof globalThis & {
  __ronneCpuRead?: { cpu: CpuUsage; at: number };
};

/** The label `rmk-server service` gives its launchd job (packages/server's `LAUNCHD_LABEL`, 083). */
export const LAUNCHD_LABEL = "ai.ronne.rmk-server";

/**
 * The service manager that started this process, from what it sets in its services' environment:
 * systemd's INVOCATION_ID, or launchd's XPC_SERVICE_NAME when it is Ronne's own job's label (a
 * process started from a terminal or an editor inherits that app's label, so any other is ignored).
 * RONNE_SERVICE can't tell: `rmk-server service` sets it only for the setup script it runs (083).
 */
export const serviceManagerOf = (
  env: Record<string, string | undefined>,
): ServiceManager | null => {
  if (env.INVOCATION_ID) return "systemd";
  if (env.XPC_SERVICE_NAME === LAUNCHD_LABEL) return "launchd";
  return null;
};

/** Instance (202): version, how it was started, Node.js, uptime, memory, CPU and event loop. */
export const readInstance = (sources: InstanceSources = processSources()): InstancePanel => {
  const cpu = sources.cpuUsage();
  const at = sources.clock();
  const previous = store.__ronneCpuRead;
  store.__ronneCpuRead = { cpu, at };
  let cpuPercent: number | null = null;
  if (previous && at > previous.at) {
    // cpuUsage is in microseconds, the clock in milliseconds.
    const used = cpu.user - previous.cpu.user + (cpu.system - previous.cpu.system);
    cpuPercent = Math.max(0, used / 1000 / (at - previous.at)) * 100;
  }
  return {
    version: sources.version,
    runtime: runtimeOf(sources.env),
    service: serviceManagerOf(sources.env),
    node: sources.node,
    hostName: sources.hostName(),
    pid: sources.pid,
    uptimeSeconds: Math.floor(sources.uptime()),
    memory: sources.memory(),
    cpuPercent,
    eventLoop: sources.eventLoop(),
  };
};

/** For tests: forget the previous CPU read. */
export const resetCpuRead = (): void => {
  store.__ronneCpuRead = undefined;
};
