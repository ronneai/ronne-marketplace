import { readFile } from "node:fs/promises";
import { availableParallelism, freemem, loadavg, platform, totalmem } from "node:os";
import type { ContainerLimits, HostPanel } from "../../models/system-status";

export type HostSources = {
  platform: string;
  cpus: () => number;
  loadAverage: () => number[];
  memory: () => { total: number; free: number };
  /** A cgroup v2 file's text, or null when it isn't there. */
  readCgroup: (name: string) => Promise<string | null>;
};

const CGROUP = "/sys/fs/cgroup";

const systemSources = (): HostSources => ({
  platform: platform(),
  cpus: availableParallelism,
  loadAverage: loadavg,
  memory: () => ({ total: totalmem(), free: freemem() }),
  readCgroup: async (name) => {
    try {
      return await readFile(`${CGROUP}/${name}`, "utf8");
    } catch {
      return null;
    }
  },
});

/** A byte count from a cgroup file; null for `max` (no limit) or anything else. */
const bytesOf = (text: string | null): number | null => {
  const value = text?.trim();
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value);
};

/** `cpu.max` is "<quota> <period>" or "max <period>": the cores the quota allows, or null. */
const coresOf = (text: string | null): number | null => {
  const [quota, period] = (text?.trim() ?? "").split(/\s+/);
  if (!quota || !period || !/^\d+$/.test(quota) || !/^\d+$/.test(period)) return null;
  const cores = Number(quota) / Number(period);
  return Number.isFinite(cores) && cores > 0 ? cores : null;
};

/**
 * The cgroup v2 limits this process runs under, read where a container sees its own cgroup
 * (`/sys/fs/cgroup`, which Docker namespaces): null when the files aren't there (macOS, Windows,
 * cgroup v1, or a host's root cgroup, which has no `memory.max`). A limit of `max` is null: no limit.
 */
export const readContainerLimits = async (
  read: HostSources["readCgroup"],
): Promise<ContainerLimits | null> => {
  const [memoryMax, memoryCurrent, cpuMax] = await Promise.all([
    read("memory.max"),
    read("memory.current"),
    read("cpu.max"),
  ]);
  if (memoryMax === null && cpuMax === null) return null;
  return {
    memoryMax: bytesOf(memoryMax),
    memoryCurrent: bytesOf(memoryCurrent),
    cpuMax: coresOf(cpuMax),
  };
};

/** Host (202): the machine's load, memory and CPUs, and its container's limits when it has some. */
export const readHost = async (sources: HostSources = systemSources()): Promise<HostPanel> => {
  const [one = 0, five = 0, fifteen = 0] = sources.loadAverage();
  return {
    platform: sources.platform,
    cpus: sources.cpus(),
    loadAverage: [one, five, fifteen],
    memory: sources.memory(),
    container: await readContainerLimits(sources.readCgroup),
  };
};
