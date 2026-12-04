import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SystemStatus } from "@/server/domains/operations/models/system-status";

vi.mock("./actions", () => ({ readSystemStatus: vi.fn() }));
const nav = vi.hoisted(() => ({ path: "/admin/system" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));

const { SystemPage } = await import("./SystemPage");
const { SystemLink } = await import("./SystemLink");
const { inLocale } = await import("@/test/intl");
const { englishLeaks, ownTextsShown } = await import("@/test/english-leak");

const status = (over: Partial<SystemStatus> = {}): SystemStatus => ({
  at: "2026-12-02T12:00:00.000Z",
  instance: {
    ok: true,
    data: {
      version: "1.2.3",
      runtime: "docker",
      service: null,
      node: "26.13.1",
      hostName: "web-1",
      pid: 42,
      uptimeSeconds: 2 * 86_400 + 3 * 3600,
      memory: { rss: 300 * 1024 ** 2, heapUsed: 100 * 1024 ** 2, heapTotal: 200 * 1024 ** 2 },
      cpuPercent: 12.5,
      eventLoop: { p50Ms: 1.2, p99Ms: 250 },
    },
    levels: { eventLoop: "warning" },
  },
  host: {
    ok: true,
    data: {
      platform: "linux",
      cpus: 4,
      loadAverage: [0.5, 0.25, 0.1],
      memory: { total: 8 * 1024 ** 3, free: 3 * 1024 ** 3 },
      container: { memoryMax: 512 * 1024 ** 2, memoryCurrent: 1, cpuMax: 1.5 },
    },
    levels: {},
  },
  database: {
    ok: true,
    data: {
      dialect: "postgres",
      server: "PostgreSQL 15.14",
      latencyMs: 12,
      migrations: { applied: 52, latest: "0052_item_import_fingerprints" },
      sizeBytes: 5 * 1024 ** 2,
    },
    levels: { latency: "ok" },
  },
  storage: {
    ok: true,
    data: {
      kind: "local",
      path: "/data/storage",
      writable: true,
      space: { free: 1 * 1024 ** 3, total: 100 * 1024 ** 3 },
      published: { versions: 3, bytes: 4096 },
    },
    levels: { writable: "ok", space: "warning" },
  },
  services: {
    ok: true,
    data: {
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
    },
    levels: { "mail_smtp:mail_smtp": "ok", "scanner:scanner": "error", "oidc:acme": "warning" },
  },
  jobs: {
    ok: true,
    data: {
      schedulerOff: false,
      jobs: [
        { name: "retention_purge", lastRunAt: null, lastResult: null, running: false },
        {
          name: "skill_scan",
          lastRunAt: "2026-12-02T10:00:00.000Z",
          lastResult: { at: "2026-12-02T10:00:00.000Z", ms: 14, status: "failed", error: "Error" },
          running: false,
        },
      ],
    },
    levels: { retention_purge: "ok", skill_scan: "error" },
  },
  ...over,
});

const page = (initial: Parameters<typeof SystemPage>[0]["initial"]) =>
  renderToStaticMarkup(<SystemPage initial={initial} />);

describe("SystemPage (202)", () => {
  it("shows the five panels with their figures", () => {
    const html = page({ ok: true, status: status() });
    for (const heading of [
      "Instance",
      "Host",
      "Database",
      "Storage",
      "Services Ronne reaches",
      "Scheduled jobs",
    ])
      expect(html).toContain(`>${heading}</h2>`);
    expect(html).toContain("Docker image");
    expect(html).toContain("2d 3h");
    expect(html).toContain("300 MB in use, heap 100 MB of 200 MB");
    expect(html).toContain("12.5% of one core");
    expect(html).toContain("PostgreSQL 15.14");
    expect(html).toContain("52 applied, latest 0052_item_import_fingerprints");
    expect(html).toContain("1 GB of 100 GB (1%)");
    expect(html).toContain("3 versions, 4 KB");
    expect(html).toContain("Memory 512 MB, CPU 1.5 cores");
    expect(html).toContain("Retention purge");
    expect(html).toContain("Not run yet");
    expect(html).toContain("Security scan queue");
  });

  it("lists the services Ronne reaches, each with its state, latency and a reason in words", () => {
    const html = page({ ok: true, status: status() });
    const panel =
      /<section aria-labelledby="system-services"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    expect(panel).toContain("Mail server (SMTP)");
    expect(panel).toContain("Security scanner");
    expect(panel).toContain("Sign-in provider: acme");
    expect(panel).toContain(">Up<");
    expect(panel).toContain(">Down<");
    expect(panel).toContain(">Slow<");
    expect(panel).toContain("40 ms");
    expect(panel).toContain("1,500 ms");
    expect(panel).toContain("The connection was refused or dropped.");
    // The helper links to the Documentation's section.
    expect(panel).toContain("monitoring");
  });

  it("says so when no service is set up, and shows its own reason when it can't be read", () => {
    const none = page({
      ok: true,
      status: status({ services: { ok: true, data: { rows: [] }, levels: {} } }),
    });
    expect(none).toContain("No other service is set up for Ronne to reach");
    const failed = page({
      ok: true,
      status: status({ services: { ok: false, code: "timeout" } }),
    });
    expect(failed).toContain("Services Ronne reaches");
    expect(failed).toContain("It took too long to answer.");
  });

  it("shows the API mail providers as the outbox, with no latency", () => {
    const html = page({
      ok: true,
      status: status({
        services: {
          ok: true,
          data: {
            rows: [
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
            ],
          },
          levels: { "mail_api:mail_api": "error" },
        },
      }),
    });
    expect(html).toContain("Email outbox");
    expect(html).toContain("2 waiting");
    expect(html).toContain("1 failed in the last hour");
    expect(html).toContain("Last result: failing");
  });

  it("shows the search index on its card: Built-in's items, text and last update, or an external build (205)", () => {
    const card = (row: Record<string, unknown>) =>
      page({
        ok: true,
        status: status({
          services: {
            ok: true,
            data: {
              rows: [
                {
                  kind: "search",
                  state: "up",
                  latencyMs: null,
                  checkedAt: "2026-12-02T12:00:00.000Z",
                  code: null,
                  ...row,
                } as never,
              ],
            },
            levels: {},
          },
        }),
      });
    const builtin = card({
      id: "builtin",
      search: {
        answering: "builtin",
        building: false,
        documents: 1234,
        bytes: 2_150_000,
        updatedAt: "2026-12-02T11:00:00.000Z",
      },
    });
    expect(builtin).toContain("Search engine (Built-in)");
    expect(builtin).toContain("1,234 items");
    expect(builtin).toContain("2.1 MB of text");
    expect(builtin).toContain("Updated");
    const external = card({
      id: "opensearch",
      state: "down",
      code: "refused",
      search: {
        answering: "builtin",
        building: true,
        documents: null,
        bytes: null,
        updatedAt: null,
      },
    });
    expect(external).toContain("Search engine (OpenSearch)");
    expect(external).toContain("Building the index: Built-in answers meanwhile.");
    expect(external).toContain("Items not counted");
    expect(external).toContain("Not built yet");
  });

  it("opens with four vital signs, each with its figure and a bar where it is a share", () => {
    const html = page({ ok: true, status: status() });
    const vitals = /<section aria-label="Vital signs"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    for (const label of ["Memory", "Load · 4 CPUs", "Latency", "Storage"])
      expect(vitals).toContain(`>${label}</span>`);
    expect(vitals).toContain("5 GB");
    expect(vitals).toContain("1 GB");
    expect(vitals).toContain("99th percentile: 250 ms");
    // A bar for memory and one for the disk, named with their share (not by colour alone).
    expect(vitals).toContain('aria-label="Memory: 63%"');
    expect(vitals).toContain('aria-label="Storage: 99%"');
    expect(vitals).toContain("bg-warning");
  });

  it("leaves a vital sign out when its panel couldn't be read", () => {
    const html = page({ ok: true, status: status({ host: { ok: false, code: "failed" } }) });
    expect(html).not.toContain(">Memory</span>");
    expect(html).toContain(">Storage</span>");
  });

  it("marks a figure that isn't fine in words, and leaves the others unmarked", () => {
    const html = page({ ok: true, status: status() });
    // The event loop and the free space warn, each in the vital signs and in its panel; the failed
    // job is a problem.
    expect(html.match(/>Warning</g)).toHaveLength(4);
    expect(html.match(/>Problem</g)).toHaveLength(1);
  });

  it("shows a panel that couldn't be read as its own reason, while the others still show", () => {
    const html = page({
      ok: true,
      status: status({ database: { ok: false, code: "timeout" } }),
    });
    expect(html).toContain("Couldn’t read this");
    expect(html).toContain("It took too long to answer.");
    expect(html).toContain(">Storage</h2>");
    expect(html).toContain("Docker image");
  });

  it("says how long to wait when it was read too often, and shows nothing it doesn't have", () => {
    const html = page({ ok: false, reason: "too_many", retryAfterSeconds: 12 });
    expect(html).toContain("You’re refreshing too often. Try again in 12 seconds.");
    expect(html).not.toContain(">Instance</h2>");
    expect(html).toContain("Refresh");
  });

  it("leaves the container's limits out when the process has none", () => {
    const base = status();
    if (!base.host.ok) throw new Error("fixture");
    const html = page({
      ok: true,
      status: status({ host: { ...base.host, data: { ...base.host.data, container: null } } }),
    });
    expect(html).not.toContain("Container limits");
  });

  it.each(["pt", "fr"] as const)("speaks %s, with no English text standing in", async (locale) => {
    const html = inLocale(locale, () => page({ ok: true, status: status() }));
    expect(await ownTextsShown(["adminSystem"], locale, html)).toBeGreaterThan(8);
    expect(await englishLeaks(["adminSystem"], locale, html)).toEqual([]);
    expect(html).not.toContain("Couldn’t read");
  });

  it("writes French's own units and percent sign", () => {
    const html = inLocale("fr", () => page({ ok: true, status: status() }));
    expect(html).toContain("1 Go sur 100 Go (1 %)");
    expect(html).toContain("2 j 3 h");
  });
});

describe("SystemLink (202)", () => {
  it("is an icon link named System status, current on the page", () => {
    const html = renderToStaticMarkup(<SystemLink />);
    expect(html).toContain('href="/admin/system"');
    expect(html).toContain('aria-label="System status"');
    expect(html).toContain('title="System status"');
    expect(html).toContain('aria-current="page"');
  });

  it("is current on the page and under it, and on no other path (not a longer name)", () => {
    const current = (path: string) => {
      nav.path = path;
      return renderToStaticMarkup(<SystemLink />).includes('aria-current="page"');
    };
    expect(current("/admin/system")).toBe(true);
    expect(current("/admin/system/history")).toBe(true);
    expect(current("/admin/systematic")).toBe(false);
    expect(current("/admin/users")).toBe(false);
    expect(current("/")).toBe(false);
    nav.path = "/admin/system";
  });

  it("is named in the reader's language", () => {
    expect(inLocale("pt", () => renderToStaticMarkup(<SystemLink />))).toContain(
      'aria-label="Status do sistema"',
    );
    expect(inLocale("fr", () => renderToStaticMarkup(<SystemLink />))).toContain(
      'aria-label="État du système"',
    );
  });
});
