import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { Resolver } from "../../../../net/endpoint";
import { buildProbeConfig } from "../readers/probe-config";
import type { HealthRequest } from "./health-request";
import { type ProbeConfig, SLOW_MS, stateOf } from "./probe";
import { searchEngine, targetOf } from "./search";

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
});

const empty: ProbeConfig = { scanner: null, oidc: [], mail: null, collector: false, search: null };
const signal = () => new AbortController().signal;
/** The test servers listen on 127.0.0.1 over http, which only an operator's host may use. */
const LOCAL = new Set(["127.0.0.1"]);
const OPENSEARCH = { name: "n1", version: { number: "2.19.0", distribution: "opensearch" } };
const ELASTICSEARCH = { name: "n1", version: { number: "9.1.0" }, tagline: "You Know, for Search" };
const SOLR = { lucene: { "solr-spec-version": "9.8.0" }, mode: "solrcloud" };

const probeOf = (
  search: NonNullable<ProbeConfig["search"]>,
  options: { request?: HealthRequest; resolve?: Resolver } = {},
) => {
  const [probe] = searchEngine(options.request, options.resolve).configured({ ...empty, search });
  if (!probe) throw new Error("no probe");
  return probe;
};
const run = async (search: NonNullable<ProbeConfig["search"]>) => probeOf(search).run(signal());

describe("the search engine on the System page (205)", () => {
  it("isn't listed for Built-in", () => {
    expect(searchEngine().configured(empty)).toEqual([]);
    const config = (engine: string, url: string | null) =>
      buildProbeConfig({
        scanner: null,
        providers: [],
        mail: { transport: "", smtpHost: "", smtpPort: "", smtpTls: "" },
        mailHosts: new Set(),
        telemetryStarted: false,
        search: { engine, url, allowedHosts: LOCAL },
      }).search;
    expect(config("builtin", "https://search.example.com")).toBeNull();
    expect(config("opensearch", null)).toBeNull();
    expect(config("opensearch", "not a url")).toBeNull();
    expect(config("solr", "https://search.example.com/solr")).toMatchObject({ engine: "solr" });
  });

  it("is up when OpenSearch or Elasticsearch gives its version at the root, keyed by its name", async () => {
    const url = await serve((_, res) => json(res, 200, OPENSEARCH));
    const probe = probeOf({ engine: "opensearch", url, allowedHosts: LOCAL });
    expect({ kind: probe.kind, id: probe.id }).toEqual({ kind: "search", id: "opensearch" });
    const outcome = await probe.run(signal());
    expect(stateOf(outcome)).toBe("up");
    expect(seen.map((s) => s.url)).toEqual(["/"]);
    const es = await serve((_, res) => json(res, 200, ELASTICSEARCH));
    expect(stateOf(await run({ engine: "elasticsearch", url: es, allowedHosts: LOCAL }))).toBe(
      "up",
    );
  });

  it("asks Solr for its system info under its base, with or without a trailing slash", async () => {
    const url = await serve((req, res) =>
      req.url === "/solr/admin/info/system?wt=json" ? json(res, 200, SOLR) : json(res, 404, {}),
    );
    for (const base of [new URL("/solr", url), new URL("/solr/", url)])
      expect(stateOf(await run({ engine: "solr", url: base, allowedHosts: LOCAL }))).toBe("up");
    // An empty `?` or `#` in the address (witness, task 5): refused before any request, and the
    // path is built from the origin and path alone, so it would be under the base anyway.
    const asked: URL[] = [];
    const request: HealthRequest = async (target) => {
      asked.push(target);
      return { ok: true, status: 200, body: SOLR, latencyMs: 1 };
    };
    for (const text of ["https://search.example.com/solr?", "https://search.example.com/solr#"]) {
      const outcome = await probeOf(
        { engine: "solr", url: new URL(text), allowedHosts: new Set(["search.example.com"]) },
        { request },
      ).run(signal());
      expect(outcome, text).toEqual({ ok: false, code: "not_allowed" });
      expect(targetOf("solr", new URL(text)).href).toBe(
        "https://search.example.com/solr/admin/info/system?wt=json",
      );
    }
    expect(asked).toEqual([]);
    expect(targetOf("opensearch", new URL("https://search.example.com/es?")).href).toBe(
      "https://search.example.com/es/",
    );
  });

  it("is up when a secured cluster refuses a request without credentials", async () => {
    for (const status of [401, 403]) {
      const url = await serve((_, res) => json(res, status, { error: "security_exception" }));
      expect(stateOf(await run({ engine: "elasticsearch", url, allowedHosts: LOCAL }))).toBe("up");
    }
  });

  it("is down on a bad status, a redirect, or an answer that isn't the engine chosen", async () => {
    const cases: [Handler, string, NonNullable<ProbeConfig["search"]>["engine"]][] = [
      [(_, res) => json(res, 500, {}), "bad_status", "opensearch"],
      [
        (_, res) => {
          res.writeHead(302, { location: "http://10.0.0.1/" });
          res.end();
        },
        "bad_status",
        "opensearch",
      ],
      [(_, res) => res.end("<html>Welcome to nginx</html>"), "unexpected_answer", "opensearch"],
      // An Elasticsearch cluster where OpenSearch was chosen, and the other way round.
      [(_, res) => json(res, 200, ELASTICSEARCH), "unexpected_answer", "opensearch"],
      [(_, res) => json(res, 200, OPENSEARCH), "unexpected_answer", "elasticsearch"],
      [(_, res) => json(res, 200, OPENSEARCH), "unexpected_answer", "solr"],
    ];
    for (const [handler, code, engine] of cases) {
      const url = await serve(handler);
      expect(await run({ engine, url, allowedHosts: LOCAL }), code).toEqual({ ok: false, code });
    }
    // The redirect wasn't followed: one request per case, none to 10.0.0.1.
    expect(seen).toHaveLength(cases.length);
  });

  it("is down when refused, and slow when it answers late", async () => {
    const url = await serve(() => {});
    await new Promise((r) => servers.pop()?.close(r));
    expect(await run({ engine: "solr", url, allowedHosts: LOCAL })).toEqual({
      ok: false,
      code: "refused",
    });
    const late: HealthRequest = async () => ({
      ok: true,
      status: 200,
      body: OPENSEARCH,
      latencyMs: SLOW_MS + 1,
    });
    const outcome = await probeOf(
      { engine: "opensearch", url: new URL("https://search.example.com"), allowedHosts: new Set() },
      { request: late, resolve: async () => ["93.184.215.14"] },
    ).run(signal());
    expect(stateOf(outcome)).toBe("slow");
  });

  it("refuses an address that no longer passes, without connecting", async () => {
    const asked: URL[] = [];
    const request: HealthRequest = async (target) => {
      asked.push(target);
      return { ok: true, status: 200, body: OPENSEARCH, latencyMs: 1 };
    };
    const search = (url: string, allowedHosts: ReadonlySet<string> = new Set()) => ({
      engine: "opensearch" as const,
      url: new URL(url),
      allowedHosts,
    });
    // DNS now points inside; http:// whose host the operator no longer lists; a metadata address.
    const inside: Resolver = async () => ["10.0.0.7"];
    for (const [url, resolve] of [
      ["https://search.example.com", inside],
      ["http://es.internal:9200", inside],
      ["https://169.254.169.254", inside],
    ] as const)
      expect(await probeOf(search(url), { request, resolve }).run(signal()), url).toEqual({
        ok: false,
        code: "not_allowed",
      });
    expect(asked).toEqual([]);
    // Public now: asked, at the addresses checked only.
    let pinned: readonly string[] | null | undefined;
    const pinning: HealthRequest = async (_target, options) => {
      pinned = options.addresses;
      return { ok: true, status: 200, body: OPENSEARCH, latencyMs: 1 };
    };
    await probeOf(search("https://search.example.com"), {
      request: pinning,
      resolve: async () => ["93.184.215.14"],
    }).run(signal());
    expect(pinned).toEqual(["93.184.215.14"]);
  });

  it("sends no credentials, cookie or key", async () => {
    const url = await serve((_, res) => json(res, 401, {}));
    await run({ engine: "opensearch", url, allowedHosts: LOCAL });
    const headers = Object.keys(seen[0]?.headers ?? {});
    expect(headers).not.toContain("authorization");
    expect(headers).not.toContain("cookie");
    expect(headers.filter((h) => /key|token|secret/i.test(h))).toEqual([]);
  });
});
