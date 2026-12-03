import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { healthRequest } from "./health-request";
import { oidcProviders } from "./oidc";
import { type ProbeConfig, SLOW_MS, stateOf } from "./probe";
import { publicAddress } from "./public-address";
import { scannerServices } from "./scanner";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

const servers: Server[] = [];
const seen: { url: string; headers: IncomingMessage["headers"] }[] = [];

const serve = async (handler: Handler): Promise<URL> => {
  const server = createServer((req, res) => {
    seen.push({ url: req.url ?? "", headers: req.headers });
    handler(req, res);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
};

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

afterEach(async () => {
  seen.length = 0;
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r)).catch(() => {})));
  for (const s of servers) s.closeAllConnections?.();
});

const empty: ProbeConfig = {
  publicUrl: undefined,
  scanner: null,
  oidc: [],
  mail: null,
  collector: false,
};
const signal = () => new AbortController().signal;
const HEALTH_OK = { status: "ok", checks: { database: "ok", storage: "ok" } };
const SCAN_OK = { scanner: "skillspector", version: "1.2.3" };

describe("healthRequest", () => {
  it("answers with the status, the parsed body and the latency", async () => {
    const url = await serve((_, res) => json(res, 200, { a: 1 }));
    const answer = await healthRequest(url, { signal: signal() });
    expect(answer).toMatchObject({ ok: true, status: 200, body: { a: 1 } });
  });

  it("names a refused connection, never its message", async () => {
    const url = await serve(() => {});
    await new Promise((r) => servers.pop()?.close(r));
    expect(await healthRequest(url, { signal: signal() })).toEqual({ ok: false, code: "refused" });
  });

  it("names a name that doesn't resolve", async () => {
    const answer = await healthRequest(new URL("http://no-such-host.invalid/"), {
      signal: signal(),
    });
    expect(answer).toEqual({ ok: false, code: "dns" });
  });

  it("times out on a service that never answers", async () => {
    const url = await serve(() => {});
    const answer = await healthRequest(url, { signal: signal(), timeoutMs: 80 });
    expect(answer).toEqual({ ok: false, code: "timeout" });
  });

  it("stops when the signal does", async () => {
    const url = await serve(() => {});
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    expect(await healthRequest(url, { signal: controller.signal })).toEqual({
      ok: false,
      code: "timeout",
    });
  });

  it("stops at 3 seconds by default", async () => {
    const url = await serve(() => {});
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let result: unknown;
      healthRequest(url, { signal: signal() }).then((r) => {
        result = r;
      });
      await vi.advanceTimersByTimeAsync(2_999);
      expect(result).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(result).toEqual({ ok: false, code: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads no more than 64 KiB of an answer", async () => {
    const url = await serve((_, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ pad: "x".repeat(70 * 1024) }));
    });
    expect(await healthRequest(url, { signal: signal() })).toMatchObject({
      ok: true,
      status: 200,
      body: null,
    });
  });

  it("reports a service that answers late as slow", async () => {
    const url = await serve((_, res) => setTimeout(() => json(res, 200, HEALTH_OK), SLOW_MS + 100));
    const answer = await healthRequest(url, { signal: signal() });
    expect(answer.ok && stateOf(answer)).toBe("slow");
  }, 5000);

  it("doesn't follow a redirect", async () => {
    const target = await serve((_, res) => json(res, 200, HEALTH_OK));
    const url = await serve((_, res) => {
      res.writeHead(302, { location: target.href });
      res.end();
    });
    const answer = await healthRequest(url, { signal: signal() });
    expect(answer).toMatchObject({ ok: true, status: 302, body: null });
    expect(seen.filter((s) => s.url === "/")).toHaveLength(1);
  });
});

describe("the public address", () => {
  const probeOf = (publicUrl: string | undefined) =>
    publicAddress().configured({ ...empty, publicUrl })[0];

  it("isn't listed when PUBLIC_URL is unset or isn't an address", () => {
    expect(probeOf(undefined)).toBeUndefined();
    expect(probeOf("not a url")).toBeUndefined();
    expect(probeOf("https://user:pass@example.com")).toBeUndefined();
    expect(probeOf("ftp://example.com")).toBeUndefined();
  });

  it("is up on Ronne's 200", async () => {
    const url = await serve((_, res) => json(res, 200, HEALTH_OK));
    const out = await probeOf(url.href)?.run(signal());
    expect(out).toMatchObject({ ok: true });
    expect(seen[0]?.url).toBe("/api/health");
  });

  it("is up on Ronne's 503 (it went through and came back)", async () => {
    const url = await serve((_, res) =>
      json(res, 503, { error: { code: "database_unavailable" } }),
    );
    expect(await probeOf(url.href)?.run(signal())).toMatchObject({ ok: true });
  });

  it("keeps a path prefix and drops a query", async () => {
    const url = await serve((_, res) => json(res, 200, HEALTH_OK));
    await probeOf(`${url.href}marketplace/?x=1`)?.run(signal());
    expect(seen[0]?.url).toBe("/marketplace/api/health");
  });

  it("is down on a page that isn't Ronne's answer", async () => {
    const url = await serve((_, res) => json(res, 200, { hello: "world" }));
    expect(await probeOf(url.href)?.run(signal())).toEqual({
      ok: false,
      code: "unexpected_answer",
    });
  });

  it("is down on a 502 even in Ronne's error shape", async () => {
    const url = await serve((_, res) => json(res, 502, { error: { code: "x" } }));
    expect(await probeOf(url.href)?.run(signal())).toEqual({ ok: false, code: "bad_status" });
  });

  it("is down on the proxy's own 502 and on a redirect", async () => {
    const bad = await serve((_, res) => json(res, 502, { error: "bad gateway" }));
    expect(await probeOf(bad.href)?.run(signal())).toMatchObject({ ok: false });
    const redirect = await serve((_, res) => {
      res.writeHead(301, { location: "https://elsewhere.example/" });
      res.end();
    });
    expect(await probeOf(redirect.href)?.run(signal())).toEqual({
      ok: false,
      code: "unexpected_answer",
    });
  });

  it("is down when refused and when it times out", async () => {
    const gone = await serve(() => {});
    await new Promise((r) => servers.pop()?.close(r));
    expect(await probeOf(gone.href)?.run(signal())).toEqual({ ok: false, code: "refused" });
    const hung = await serve(() => {});
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 40);
    expect(await probeOf(hung.href)?.run(controller.signal)).toEqual({
      ok: false,
      code: "timeout",
    });
  });

  it("is slow past a second", () => {
    expect(stateOf({ ok: true, latencyMs: SLOW_MS })).toBe("up");
    expect(stateOf({ ok: true, latencyMs: SLOW_MS + 1 })).toBe("slow");
    expect(stateOf({ ok: false, code: "refused" })).toBe("down");
  });
});

describe("the scanner services", () => {
  const probesOf = (url: URL, semanticUrl: URL | null = null) =>
    scannerServices().configured({ ...empty, scanner: { url, semanticUrl } });

  it("isn't listed without a scanner", () => {
    expect(scannerServices().configured(empty)).toEqual([]);
  });

  it("lists static, and semantic only when it is set", async () => {
    const a = await serve((_, res) => json(res, 200, SCAN_OK));
    const b = await serve((_, res) => json(res, 200, SCAN_OK));
    expect(probesOf(a).map((p) => p.kind)).toEqual(["scanner"]);
    expect(probesOf(a, b).map((p) => p.kind)).toEqual(["scanner", "scanner_semantic"]);
  });

  it("is up on the service's answer, asked without a key", async () => {
    const url = await serve((_, res) => json(res, 200, SCAN_OK));
    expect(await probesOf(url)[0]?.run(signal())).toMatchObject({ ok: true });
    expect(seen[0]?.url).toBe("/health");
    expect(seen[0]?.headers["x-ronne-scan-key"]).toBeUndefined();
  });

  it("is up when the proxy refuses for the key", async () => {
    const url = await serve((_, res) => json(res, 403, { error: "scan key" }));
    expect(await probesOf(url)[0]?.run(signal())).toMatchObject({ ok: true });
  });

  it("is down on a server that isn't the scanner, and on a bad status", async () => {
    const other = await serve((_, res) => json(res, 200, { scanner: "other" }));
    expect(await probesOf(other)[0]?.run(signal())).toEqual({
      ok: false,
      code: "unexpected_answer",
    });
    const broken = await serve((_, res) => json(res, 500, { error: "internal" }));
    expect(await probesOf(broken)[0]?.run(signal())).toEqual({ ok: false, code: "bad_status" });
  });

  it("refuses an address that is no longer a service address, without connecting", async () => {
    const url = await serve((_, res) => json(res, 200, SCAN_OK));
    const withPath = new URL("/admin/", url);
    expect(await probesOf(withPath)[0]?.run(signal())).toEqual({ ok: false, code: "not_allowed" });
    const withLogin = new URL(`http://user:pw@127.0.0.1:${url.port}/`);
    expect(await probesOf(withLogin)[0]?.run(signal())).toEqual({ ok: false, code: "not_allowed" });
    expect(seen).toHaveLength(0);
  });
});

describe("the sign-in providers", () => {
  const probesOf = (oidc: ProbeConfig["oidc"]) => oidcProviders().configured({ ...empty, oidc });

  it("has one probe per provider, keyed by its id", () => {
    const list = probesOf([
      { id: "acme", issuer: "https://login.acme.example" },
      { id: "corp", issuer: "https://sso.corp.example" },
    ]);
    expect(list.map((p) => p.id)).toEqual(["acme", "corp"]);
    expect(oidcProviders().configured(empty)).toEqual([]);
  });

  it("is up when the discovery document's issuer is the provider's", async () => {
    const url = await serve((_, res) => json(res, 200, { issuer: "http://127.0.0.1:1" }));
    const issuer = url.origin;
    const server = servers[servers.length - 1];
    server?.removeAllListeners("request");
    server?.on("request", (req, res) => {
      seen.push({ url: req.url ?? "", headers: req.headers });
      json(res, 200, { issuer });
    });
    expect(await probesOf([{ id: "a", issuer }])[0]?.run(signal())).toMatchObject({ ok: true });
    expect(seen.at(-1)?.url).toBe("/.well-known/openid-configuration");
  });

  it("is down when the issuer differs", async () => {
    const url = await serve((_, res) => json(res, 200, { issuer: "https://evil.example" }));
    expect(await probesOf([{ id: "a", issuer: url.origin }])[0]?.run(signal())).toEqual({
      ok: false,
      code: "unexpected_answer",
    });
  });

  it("is down on a 404 and on a refused connection", async () => {
    const url = await serve((_, res) => json(res, 404, {}));
    expect(await probesOf([{ id: "a", issuer: url.origin }])[0]?.run(signal())).toEqual({
      ok: false,
      code: "bad_status",
    });
    const gone = await serve(() => {});
    await new Promise((r) => servers.pop()?.close(r));
    expect(await probesOf([{ id: "a", issuer: gone.origin }])[0]?.run(signal())).toEqual({
      ok: false,
      code: "refused",
    });
  });

  it("refuses an issuer 106 wouldn't accept, without connecting", async () => {
    const out = await probesOf([{ id: "a", issuer: "http://login.acme.example" }])[0]?.run(
      signal(),
    );
    expect(out).toEqual({ ok: false, code: "not_allowed" });
    const withLogin = await probesOf([
      { id: "a", issuer: "https://u:p@login.acme.example" },
    ])[0]?.run(signal());
    expect(withLogin).toEqual({ ok: false, code: "not_allowed" });
  });

  it("follows a preset's discovery address, held to the same rule", async () => {
    const url = await serve((req, res) =>
      json(res, req.url === "/custom/doc" ? 200 : 404, { issuer: "http://127.0.0.1:9" }),
    );
    const probe = probesOf([
      { id: "a", issuer: "http://127.0.0.1:9", discoveryUrl: `${url.origin}/custom/doc` },
    ])[0];
    expect(await probe?.run(signal())).toMatchObject({ ok: true });
    const bad = probesOf([
      { id: "a", issuer: "http://127.0.0.1:9", discoveryUrl: "http://login.acme.example/doc" },
    ])[0];
    expect(await bad?.run(signal())).toEqual({ ok: false, code: "not_allowed" });
  });
});

describe("what goes out", () => {
  it("carries no key, token, login, cookie or secret on any probe", async () => {
    const a = await serve((_, res) => json(res, 200, HEALTH_OK));
    const b = await serve((_, res) => json(res, 200, SCAN_OK));
    const c = await serve((_, res) => json(res, 200, { issuer: "x" }));
    const probes = [
      ...publicAddress().configured({ ...empty, publicUrl: a.href }),
      ...scannerServices().configured({ ...empty, scanner: { url: b, semanticUrl: b } }),
      ...oidcProviders().configured({
        ...empty,
        oidc: [{ id: "a", issuer: c.origin }],
      }),
    ];
    for (const probe of probes) await probe.run(signal());
    expect(seen.length).toBe(probes.length);
    for (const { headers } of seen) {
      expect(Object.keys(headers).sort()).toEqual(
        ["accept", "connection", "host", "user-agent"].sort(),
      );
    }
  });
});
