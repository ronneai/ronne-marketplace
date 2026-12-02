import { afterEach, describe, expect, it } from "vitest";
import type { StorageAdapter } from "../../../../storage";
import type { SystemRepository } from "../../repositories/system-repository";
import { readDatabase } from "./database";
import { readContainerLimits, readHost } from "./host";
import { type InstanceSources, readInstance, resetCpuRead, serviceManagerOf } from "./instance";
import { readJobs } from "./jobs";
import { readStorage } from "./storage";

const instanceSources = (over: Partial<InstanceSources> = {}): InstanceSources => ({
  env: {},
  version: "1.2.3",
  node: "26.13.1",
  hostName: () => "web-1",
  pid: 42,
  uptime: () => 90.7,
  memory: () => ({ rss: 300, heapUsed: 100, heapTotal: 200 }),
  cpuUsage: () => ({ user: 0, system: 0 }),
  clock: () => 0,
  eventLoop: () => ({ p50Ms: 10, p99Ms: 25 }),
  ...over,
});

afterEach(() => resetCpuRead());

describe("readInstance (202)", () => {
  it("reports the process, with no CPU figure on the first read", () => {
    expect(readInstance(instanceSources({ env: { RONNE_RUNTIME: "docker" } }))).toEqual({
      version: "1.2.3",
      runtime: "docker",
      service: null,
      node: "26.13.1",
      hostName: "web-1",
      pid: 42,
      uptimeSeconds: 90,
      memory: { rss: 300, heapUsed: 100, heapTotal: 200 },
      cpuPercent: null,
      eventLoop: { p50Ms: 10, p99Ms: 25 },
    });
  });

  it("measures CPU between two reads, as a percentage of one core", () => {
    readInstance(instanceSources({ cpuUsage: () => ({ user: 0, system: 0 }), clock: () => 1_000 }));
    const second = readInstance(
      // 300 ms of user and 200 ms of system time over 2 seconds: 25% of a core.
      instanceSources({ cpuUsage: () => ({ user: 300_000, system: 200_000 }), clock: () => 3_000 }),
    );
    expect(second.cpuPercent).toBeCloseTo(25);
  });

  it("tells the service manager from what it sets, and only Ronne's own launchd label", () => {
    expect(serviceManagerOf({ INVOCATION_ID: "abc" })).toBe("systemd");
    expect(serviceManagerOf({ XPC_SERVICE_NAME: "ai.ronne.rmk-server" })).toBe("launchd");
    expect(serviceManagerOf({ XPC_SERVICE_NAME: "0" })).toBeNull();
    expect(serviceManagerOf({ XPC_SERVICE_NAME: "application.com.apple.Terminal.1" })).toBeNull();
    // Only set for the setup script `rmk-server service` runs, never for the service itself.
    expect(serviceManagerOf({ RONNE_SERVICE: "1" })).toBeNull();
  });
});

const cgroup =
  (files: Record<string, string>) =>
  async (name: string): Promise<string | null> =>
    files[name] ?? null;

describe("readHost (202)", () => {
  it("reads the container's limits when its cgroup files are there", async () => {
    expect(
      await readContainerLimits(
        cgroup({
          "memory.max": "536870912\n",
          "memory.current": "1000\n",
          "cpu.max": "150000 100000\n",
        }),
      ),
    ).toEqual({ memoryMax: 536_870_912, memoryCurrent: 1000, cpuMax: 1.5 });
  });

  it("reads `max` as no limit", async () => {
    expect(
      await readContainerLimits(cgroup({ "memory.max": "max\n", "cpu.max": "max 100000\n" })),
    ).toEqual({ memoryMax: null, memoryCurrent: null, cpuMax: null });
  });

  it("leaves the limits out with no cgroup files, or only the host's root cgroup", async () => {
    expect(await readContainerLimits(cgroup({}))).toBeNull();
    expect(await readContainerLimits(cgroup({ "memory.current": "1000" }))).toBeNull();
  });

  it("reports load, memory and CPUs", async () => {
    expect(
      await readHost({
        platform: "linux",
        cpus: () => 4,
        loadAverage: () => [0.5, 0.25, 0.1],
        memory: () => ({ total: 8, free: 3 }),
        readCgroup: cgroup({}),
      }),
    ).toEqual({
      platform: "linux",
      cpus: 4,
      loadAverage: [0.5, 0.25, 0.1],
      memory: { total: 8, free: 3 },
      container: null,
    });
  });
});

const repo = (over: Partial<SystemRepository> = {}): SystemRepository => ({
  dialect: "postgres",
  serverVersion: async () => "15.14",
  size: async () => 1234,
  migrations: async () => ({ applied: 52, latest: "0052_item_import_fingerprints" }),
  publishedVersions: async () => ({ versions: 3, bytes: 4096 }),
  jobStatus: async () => ({ lastRunAt: null, lastResult: null, running: false }),
  ...over,
});

describe("readDatabase (202)", () => {
  it("names the server, times the round trip and counts the migrations", async () => {
    let now = 100;
    const clock = () => {
      now += 7;
      return now;
    };
    expect(await readDatabase(repo(), clock)).toEqual({
      dialect: "postgres",
      server: "PostgreSQL 15.14",
      latencyMs: 7,
      migrations: { applied: 52, latest: "0052_item_import_fingerprints" },
      sizeBytes: 1234,
    });
  });

  it("gives SQLite's version, and no size when the size query is refused", async () => {
    const panel = await readDatabase(
      repo({
        dialect: "sqlite",
        serverVersion: async () => "3.50.1",
        size: async () => {
          throw new Error("denied");
        },
      }),
    );
    expect(panel.server).toBe("SQLite 3.50.1");
    expect(panel.sizeBytes).toBeNull();
  });

  it("fails when the database doesn't answer", async () => {
    await expect(
      readDatabase(
        repo({
          serverVersion: async () => {
            throw new Error("ECONNREFUSED");
          },
        }),
      ),
    ).rejects.toThrow();
  });
});

const storage = (over: Partial<StorageAdapter> = {}): StorageAdapter => ({
  put: async () => {},
  get: async () => null,
  exists: async () => false,
  size: async () => null,
  check: async () => {},
  usage: async () => ({ free: 10, total: 100 }),
  ...over,
});

describe("readStorage (202)", () => {
  it("reports writable, its disk's space and the published versions", async () => {
    expect(await readStorage(storage(), repo(), "/data/storage")).toEqual({
      kind: "local",
      path: "/data/storage",
      writable: true,
      space: { free: 10, total: 100 },
      published: { versions: 3, bytes: 4096 },
    });
  });

  it("says not writable when check() fails, and no space when the adapter can't tell", async () => {
    const panel = await readStorage(
      storage({
        check: async () => {
          throw new Error("EACCES");
        },
        usage: undefined,
      }),
      repo(),
      "/data/storage",
    );
    expect(panel.writable).toBe(false);
    expect(panel.space).toBeNull();
  });
});

describe("readJobs (202)", () => {
  it("lists each job's last run, and whether the scheduler is off", async () => {
    const at = new Date("2026-12-02T10:00:00Z");
    const panel = await readJobs(
      repo({
        jobStatus: async (name) =>
          name === "retention_purge"
            ? {
                lastRunAt: at,
                lastResult: { at: at.toISOString(), ms: 12, status: "ok", counts: {} },
                running: false,
              }
            : { lastRunAt: null, lastResult: null, running: true },
      }),
      ["retention_purge", "skill_scan"],
      true,
    );
    expect(panel).toEqual({
      schedulerOff: true,
      jobs: [
        {
          name: "retention_purge",
          lastRunAt: "2026-12-02T10:00:00.000Z",
          lastResult: { at: "2026-12-02T10:00:00.000Z", ms: 12, status: "ok", counts: {} },
          running: false,
        },
        { name: "skill_scan", lastRunAt: null, lastResult: null, running: true },
      ],
    });
  });
});
