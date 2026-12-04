import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLoggerForTests } from "../../../../log";
import type { Probe, ProbeConfig, ProbeOutcome, ProbeSource } from "../probes/probe";
import { buildProbeConfig, type ProbeConfigInputs } from "./probe-config";
import { createServicesReader } from "./services";

const lines: string[] = [];
beforeAll(() =>
  setLoggerForTests({ level: "debug", format: "json", write: (line) => lines.push(line) }),
);
afterAll(() => setLoggerForTests());
afterEach(() => {
  lines.length = 0;
});

const empty: ProbeConfig = {
  scanner: null,
  oidc: [],
  mail: null,
  collector: false,
};
const source = (
  kind: Probe["kind"],
  run: (signal: AbortSignal) => Promise<ProbeOutcome>,
  id: string = kind,
): ProbeSource => ({ kind, configured: () => [{ kind, id, run }] });

const reader = (
  sources: ProbeSource[],
  extra: Partial<Parameters<typeof createServicesReader>[0]> = {},
) =>
  createServicesReader({
    sources,
    config: async () => empty,
    mailApi: async () => null,
    ...extra,
  });

describe("the Services reader (203)", () => {
  it("has no rows when nothing is configured", async () => {
    const read = reader([{ kind: "oidc", configured: () => [] }]);
    expect(await read()).toEqual({ rows: [] });
  });

  it("gives each probe's state, latency, time and code", async () => {
    const read = reader(
      [
        source("oidc", async () => ({ ok: true, latencyMs: 40 })),
        source("scanner", async () => ({ ok: true, latencyMs: 1500 })),
        source("mail_smtp", async () => ({ ok: false, code: "refused" })),
      ],
      { now: () => new Date("2026-12-02T12:00:00.000Z") },
    );
    const { rows } = await read();
    expect(rows).toEqual([
      {
        kind: "oidc",
        id: "oidc",
        state: "up",
        latencyMs: 40,
        checkedAt: "2026-12-02T12:00:00.000Z",
        code: null,
      },
      {
        kind: "scanner",
        id: "scanner",
        state: "slow",
        latencyMs: 1500,
        checkedAt: "2026-12-02T12:00:00.000Z",
        code: null,
      },
      {
        kind: "mail_smtp",
        id: "mail_smtp",
        state: "down",
        latencyMs: null,
        checkedAt: "2026-12-02T12:00:00.000Z",
        code: "refused",
      },
    ]);
  });

  it("runs the probes at once", async () => {
    let running = 0;
    let peak = 0;
    const slow = async (): Promise<ProbeOutcome> => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 30));
      running--;
      return { ok: true, latencyMs: 30 };
    };
    await reader([source("mail_smtp", slow), source("scanner", slow), source("oidc", slow)])();
    expect(peak).toBe(3);
  });

  it("reuses a result under 30 seconds old, and probes again after", async () => {
    let at = new Date("2026-12-02T12:00:00.000Z").getTime();
    const run = vi.fn(async (): Promise<ProbeOutcome> => ({ ok: true, latencyMs: 5 }));
    const read = reader([source("oidc", run)], { now: () => new Date(at) });
    await read();
    at += 29_999;
    await read();
    expect(run).toHaveBeenCalledTimes(1);
    at += 1;
    await read();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("gives each probe the deadline as its signal", async () => {
    let aborted = false;
    const read = reader(
      [
        source("oidc", async (signal) => {
          await new Promise((r) => signal.addEventListener("abort", r, { once: true }));
          aborted = signal.aborted;
          return { ok: false, code: "timeout" };
        }),
      ],
      { deadlineMs: 40 },
    );
    expect((await read()).rows[0]).toMatchObject({ state: "down", code: "timeout" });
    expect(aborted).toBe(true);
  });

  it("logs only the kind and the code, never an address or an exception's message", async () => {
    const read = reader([
      source("scanner", async () => {
        throw new Error("connect ECONNREFUSED 10.0.0.5:7670 key=sekrit");
      }),
      source("oidc", async () => ({ ok: false, code: "bad_status" }), "acme"),
    ]);
    const panel = await read();
    expect(JSON.stringify(panel)).not.toMatch(/10\.0\.0\.5|sekrit|ECONNREFUSED/);
    const logged = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(logged).toHaveLength(2);
    for (const line of logged) {
      expect(line.event).toBe("system.probe_failed");
      expect(Object.keys(line).sort()).toEqual(
        ["code", "domain", "event", "kind", "level", "msg", "time"].sort(),
      );
    }
    expect(lines.join("")).not.toMatch(/10\.0\.0\.5|sekrit|acme/);
  });

  it("shows the API mail providers from the outbox, with no request", async () => {
    const read = reader([], {
      now: () => new Date("2026-12-02T12:00:00.000Z"),
      mailApi: async () => ({
        queued: 2,
        failedLastHour: 1,
        last: { status: "failing", at: "2026-12-02T11:00:00.000Z", reason: "auth" },
        ok: false,
      }),
    });
    const { rows } = await read();
    expect(rows).toEqual([
      {
        kind: "mail_api",
        id: "mail_api",
        state: "down",
        latencyMs: null,
        checkedAt: "2026-12-02T12:00:00.000Z",
        code: null,
        mail: {
          queued: 2,
          failedLastHour: 1,
          last: { status: "failing", at: "2026-12-02T11:00:00.000Z" },
        },
      },
    ]);
  });

  it("lists the database first, from one timed round trip", async () => {
    const read = reader([source("oidc", async () => ({ ok: true, latencyMs: 5 }))], {
      database: async () => 12.4,
      now: () => new Date("2026-12-02T12:00:00.000Z"),
    });
    const { rows } = await read();
    expect(rows.map((r) => r.kind)).toEqual(["database", "oidc"]);
    expect(rows[0]).toMatchObject({ state: "up", latencyMs: 12.4, code: null });
    const slow = await reader([], { database: async () => 600 })();
    expect(slow.rows[0]).toMatchObject({ state: "slow" });
  });

  it("shows a database that doesn't answer as down, with its message kept out of the result and log", async () => {
    const read = reader([], {
      database: async () => {
        throw new Error("password authentication failed for user ronne at 10.0.0.9");
      },
    });
    const { rows } = await read();
    expect(rows[0]).toMatchObject({ kind: "database", state: "down", code: "refused" });
    expect(JSON.stringify(rows) + lines.join("")).not.toMatch(/10\.0\.0\.9|password/);
  });

  it("shows the collector without a latency", async () => {
    const read = reader([source("collector", async () => ({ ok: true, latencyMs: 0 }))]);
    expect((await read()).rows[0]).toMatchObject({ kind: "collector", latencyMs: null });
  });
});

describe("the search index on the Services panel (205)", () => {
  const details = {
    answering: "builtin",
    building: false,
    documents: 3,
    bytes: 120,
    updatedAt: "2026-12-02T11:00:00.000Z",
  };

  it("adds Built-in as its own row, up, with no latency", async () => {
    const read = reader([], {
      search: async () => ({ chosen: "builtin", details }),
      now: () => new Date("2026-12-02T12:00:00.000Z"),
    });
    expect((await read()).rows).toEqual([
      {
        kind: "search",
        id: "builtin",
        state: "up",
        latencyMs: null,
        checkedAt: "2026-12-02T12:00:00.000Z",
        code: null,
        search: details,
      },
    ]);
  });

  it("puts an external engine's index on its probed row, and adds no Built-in row", async () => {
    const read = reader(
      [source("search", async () => ({ ok: false, code: "refused" }), "opensearch")],
      {
        search: async () => ({ chosen: "opensearch", details: { ...details, building: true } }),
      },
    );
    const { rows } = await read();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "opensearch", state: "down", search: { building: true } });
  });

  it("shows no index when it can't be read, and asks again only after 30 seconds", async () => {
    let at = Date.parse("2026-12-02T12:00:00.000Z");
    const search = vi.fn(async () => {
      throw new Error("index unreadable");
    });
    const read = reader([], { search, now: () => new Date(at) });
    expect((await read()).rows).toEqual([]);
    await read();
    expect(search).toHaveBeenCalledTimes(1);
    at += 30_000;
    await read();
    expect(search).toHaveBeenCalledTimes(2);
  });
});

describe("buildProbeConfig (203)", () => {
  const inputs = (over: Partial<ProbeConfigInputs> = {}): ProbeConfigInputs => ({
    scanner: null,
    providers: [],
    mail: { transport: "", smtpHost: "", smtpPort: "", smtpTls: "" },
    mailHosts: new Set(),
    telemetryStarted: false,
    ...over,
  });

  it("lists SMTP only for an SMTP setup with a valid port and mode", () => {
    const smtp = {
      transport: "smtp",
      smtpHost: "mail.acme.example",
      smtpPort: "587",
      smtpTls: "starttls",
    };
    expect(buildProbeConfig(inputs({ mail: smtp })).mail).toMatchObject({
      host: "mail.acme.example",
      port: 587,
      tls: "starttls",
    });
    expect(buildProbeConfig(inputs({ mail: { ...smtp, transport: "resend" } })).mail).toBeNull();
    expect(buildProbeConfig(inputs({ mail: { ...smtp, smtpPort: "99999" } })).mail).toBeNull();
    expect(buildProbeConfig(inputs({ mail: { ...smtp, smtpPort: "abc" } })).mail).toBeNull();
    expect(buildProbeConfig(inputs({ mail: { ...smtp, smtpTls: "ssl" } })).mail).toBeNull();
    expect(buildProbeConfig(inputs({ mail: { ...smtp, smtpHost: "" } })).mail).toBeNull();
  });

  it("passes the operator's relays and only enabled providers", () => {
    const config = buildProbeConfig(
      inputs({
        mailHosts: new Set(["relay.internal"]),
        providers: [
          { id: "on", enabled: true, issuer: "https://a.example" },
          { id: "off", enabled: false, issuer: "https://b.example" },
          {
            id: "g",
            enabled: true,
            issuer: "https://accounts.google.com",
            discoveryUrl: "https://x.example/d",
          },
        ],
        mail: { transport: "smtp", smtpHost: "relay.internal", smtpPort: "25", smtpTls: "none" },
      }),
    );
    expect(config.oidc.map((p) => p.id)).toEqual(["on", "g"]);
    expect(config.oidc[1]?.discoveryUrl).toBe("https://x.example/d");
    expect(config.mail?.allowedHosts.has("relay.internal")).toBe(true);
  });

  it("sets the collector from telemetry having started", () => {
    expect(buildProbeConfig(inputs({ telemetryStarted: false })).collector).toBe(false);
    expect(buildProbeConfig(inputs({ telemetryStarted: true })).collector).toBe(true);
  });
});
