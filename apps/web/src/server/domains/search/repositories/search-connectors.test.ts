import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SEARCH_CONNECTORS } from "./search-connectors";
import { doc } from "./search-index-contract";

/**
 * The registered connectors with credentials (206): they reach the engine in the `Authorization`
 * header only, and never an error, a log line, stdout, stderr or the console, even when the engine
 * echoes them back in its answer.
 */
const PASSWORD = "pw-SECRET-206-a1b2";
const API_KEY = "key-SECRET-206-c3d4";

let status = 401;
const headers: IncomingHttpHeaders[] = [];
let server: Server;
let url: URL;

beforeAll(async () => {
  server = createServer((request, response) => {
    headers.push(request.headers);
    request.resume();
    request.on("end", () => {
      response.writeHead(status, { "content-type": "application/json" });
      // An engine that echoes what it got: nothing of it may travel further.
      response.end(
        JSON.stringify({ error: { reason: `bad ${request.headers.authorization}` }, status }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});
afterEach(() => {
  vi.restoreAllMocks();
  headers.length = 0;
});

const written = () => {
  const lines: string[] = [];
  const keep = (chunk: unknown) => {
    lines.push(String(chunk));
    return true;
  };
  vi.spyOn(process.stdout, "write").mockImplementation(keep);
  vi.spyOn(process.stderr, "write").mockImplementation(keep);
  for (const level of ["log", "info", "warn", "error", "debug"] as const)
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    });
  return lines;
};

describe("the connectors' credentials (206, 207)", () => {
  it.each([
    ["opensearch", { kind: "basic" as const, username: "ronne", password: PASSWORD }],
    ["elasticsearch", { kind: "apiKey" as const, apiKey: API_KEY }],
    ["solr", { kind: "basic" as const, username: "ronne", password: PASSWORD }],
  ] as const)("%s sends them to the engine and nowhere else", async (engine, credentials) => {
    const connector = SEARCH_CONNECTORS[engine];
    if (!connector) throw new Error("no connector");
    const index = connector.open({ url, addresses: null, indexName: "ronne-x", credentials });
    const lines = written();
    const errors: unknown[] = [];
    for (status of [401, 500]) {
      for (const call of [
        () => index.inspect("inst"),
        () => index.ensure("inst"),
        () => index.put([doc("a")]),
        () => index.search({ text: "x", workspaceIds: ["w1"], limit: 5 }),
        () => index.fingerprints(),
        () => index.stats(),
      ])
        errors.push(await call().catch((error: unknown) => error));
    }
    vi.restoreAllMocks();
    const secret = credentials.kind === "basic" ? PASSWORD : API_KEY;
    const encoded = Buffer.from(`ronne:${PASSWORD}`).toString("base64");
    // Every call reached the engine with the credentials.
    expect(headers.length).toBeGreaterThanOrEqual(12);
    for (const seen of headers)
      expect(seen.authorization).toBe(
        credentials.kind === "basic" ? `Basic ${encoded}` : `ApiKey ${API_KEY}`,
      );
    // Each failed by kind, with nothing of the answer in it.
    expect(errors.map((error) => (error as { kind?: string }).kind)).toEqual([
      ...Array(6).fill("unauthorized"),
      ...Array(6).fill("failed"),
    ]);
    const everything = [
      ...lines,
      ...errors.map(
        (error) => `${String(error)} ${(error as Error).stack ?? ""} ${JSON.stringify(error)}`,
      ),
    ].join("\n");
    expect(everything).not.toContain(secret);
    expect(everything).not.toContain(encoded);
    expect(everything).not.toContain("bad ");
  });
});
