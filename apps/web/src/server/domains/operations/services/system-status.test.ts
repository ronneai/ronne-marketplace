import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRateLimitStore } from "../../../rate-limit/memory-store";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { CurrentUser } from "../../identity/models/user";
import { SystemStatusLimitError } from "../exceptions/errors";
import { createSystemLimiter, SYSTEM_READS_PER_MINUTE } from "./system-limiter";
import type { SystemReaders } from "./system-status";
import { systemStatus } from "./system-status";

const person = (
  role: "root" | "user",
  workspaces: CurrentUser["workspaces"] = {},
): CurrentUser => ({
  id: `${role}-id`,
  email: `${role}@example.com`,
  name: role,
  role,
  workspaces,
});

const readers = (over: Partial<SystemReaders> = {}): SystemReaders => ({
  instance: () => ({
    version: "1.2.3",
    runtime: "docker",
    service: null,
    node: "26.13.1",
    hostName: "web-1",
    pid: 42,
    uptimeSeconds: 10,
    memory: { rss: 1, heapUsed: 1, heapTotal: 2 },
    cpuPercent: null,
    eventLoop: { p50Ms: 1, p99Ms: 300 },
  }),
  host: async () => ({
    platform: "linux",
    cpus: 2,
    loadAverage: [0, 0, 0],
    memory: { total: 8, free: 4 },
    container: null,
  }),
  database: async () => ({
    dialect: "sqlite",
    server: "SQLite 3.50.1",
    latencyMs: 600,
    migrations: { applied: 52, latest: "0052_x" },
    sizeBytes: 100,
  }),
  storage: async () => ({
    kind: "local",
    path: "/data/storage",
    writable: false,
    space: { free: 1, total: 100 },
    published: { versions: 0, bytes: 0 },
  }),
  jobs: async () => ({
    schedulerOff: false,
    jobs: [
      { name: "retention_purge", lastRunAt: null, lastResult: null, running: false },
      {
        name: "skill_scan",
        lastRunAt: "2026-12-02T10:00:00.000Z",
        lastResult: { at: "2026-12-02T10:00:00.000Z", ms: 1, status: "failed", error: "Error" },
        running: false,
      },
    ],
  }),
  services: async () => ({
    rows: [
      {
        kind: "mail_smtp",
        id: "mail_smtp",
        state: "up",
        latencyMs: 40,
        checkedAt: "2026-12-02T12:00:00.000Z",
        code: null,
      },
      {
        kind: "scanner",
        id: "scanner",
        state: "down",
        latencyMs: null,
        checkedAt: "2026-12-02T12:00:00.000Z",
        code: "refused",
      },
      {
        kind: "oidc",
        id: "acme",
        state: "slow",
        latencyMs: 1500,
        checkedAt: "2026-12-02T12:00:00.000Z",
        code: null,
      },
    ],
  }),
  ...over,
});

const deps = (over: Partial<SystemReaders> = {}, panelDeadlineMs = 50) => ({
  readers: readers(over),
  limiter: createSystemLimiter(createMemoryRateLimitStore()),
  panelDeadlineMs,
  now: () => new Date("2026-12-02T12:00:00Z"),
});

beforeEach(() => vi.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("systemStatus (202)", () => {
  it("is for root alone: every other person and nobody are refused", async () => {
    for (const user of [
      person("user"),
      person("user", { w: "admin" }),
      person("user", { w: "moderator" }),
      null,
    ])
      await expect(systemStatus(deps(), { user })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("reads nothing for someone refused", async () => {
    const instance = vi.fn(readers().instance);
    await expect(systemStatus(deps({ instance }), { user: person("user") })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(instance).not.toHaveBeenCalled();
  });

  it("gives each figure with a threshold its level", async () => {
    const status = await systemStatus(deps(), { user: person("root") });
    expect(status.at).toBe("2026-12-02T12:00:00.000Z");
    expect(status.instance).toMatchObject({ ok: true, levels: { eventLoop: "warning" } });
    expect(status.database).toMatchObject({ ok: true, levels: { latency: "warning" } });
    expect(status.storage).toMatchObject({
      ok: true,
      levels: { writable: "error", space: "error" },
    });
    expect(status.jobs).toMatchObject({
      ok: true,
      levels: { retention_purge: "ok", skill_scan: "error" },
    });
    expect(status.host).toMatchObject({ ok: true });
  });

  it("shows a panel that hangs as a timeout while the others still show", async () => {
    const status = await systemStatus(deps({ database: () => new Promise(() => {}) }), {
      user: person("root"),
    });
    expect(status.database).toEqual({ ok: false, code: "timeout" });
    for (const panel of [status.instance, status.host, status.storage, status.jobs])
      expect(panel.ok).toBe(true);
  });

  it("shows a panel that throws as failed, whether it throws at once or later", async () => {
    const status = await systemStatus(
      deps({
        host: async () => {
          throw new Error("ECONNREFUSED 10.0.0.5:5432");
        },
        instance: () => {
          throw new Error("sync failure");
        },
      }),
      { user: person("root") },
    );
    expect(status.host).toEqual({ ok: false, code: "failed" });
    expect(status.instance).toEqual({ ok: false, code: "failed" });
    expect(JSON.stringify(status)).not.toContain("10.0.0.5");
    expect(status.database.ok).toBe(true);
  });

  it("levels each service by its state, and a Services panel that fails leaves the others", async () => {
    const status = await systemStatus(deps(), { user: person("root") });
    expect(status.services).toMatchObject({
      ok: true,
      levels: { "mail_smtp:mail_smtp": "ok", "scanner:scanner": "error", "oidc:acme": "warning" },
    });
    const failed = await systemStatus(
      deps({
        services: async () => {
          throw new Error("connect ECONNREFUSED 10.0.0.5:7670");
        },
      }),
      { user: person("root") },
    );
    expect(failed.services).toEqual({ ok: false, code: "failed" });
    expect(JSON.stringify(failed)).not.toContain("10.0.0.5");
    expect(failed.database.ok).toBe(true);
  });

  it("is rate limited per person, 30 a minute, and says how long to wait", async () => {
    const shared = deps();
    for (let read = 0; read < SYSTEM_READS_PER_MINUTE; read++)
      await systemStatus(shared, { user: person("root") });
    await expect(systemStatus(shared, { user: person("root") })).rejects.toMatchObject({
      name: "SystemStatusLimitError",
      max: 30,
      retryAfterSeconds: expect.any(Number),
    });
    await expect(systemStatus(shared, { user: person("root") })).rejects.toBeInstanceOf(
      SystemStatusLimitError,
    );
  });

  it("never consults the limit for someone who is refused", async () => {
    const shared = deps();
    const consume = vi.spyOn(shared.limiter, "consume");
    for (const user of [person("user"), person("user", { w: "admin" }), null])
      await systemStatus(shared, { user }).catch(() => {});
    expect(consume).not.toHaveBeenCalled();
  });

  it("doesn't count a refused person's attempts against the limit", async () => {
    const shared = deps();
    for (let read = 0; read < 40; read++)
      await systemStatus(shared, { user: person("user") }).catch(() => {});
    await expect(systemStatus(shared, { user: person("root") })).resolves.toBeDefined();
  });
});
