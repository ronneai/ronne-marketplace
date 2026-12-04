import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SearchEngineFailure } from "../models/external-search";
import { authorizationOf, enginePath, engineSend } from "./engine-request";

type Seen = { method: string; url: string; headers: IncomingMessage["headers"]; body: string };
const seen: Seen[] = [];
let server: Server;
let port = 0;

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      seen.push({
        method: request.method ?? "",
        url: request.url ?? "",
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      if (request.url?.startsWith("/redirect")) {
        response.writeHead(302, { location: "http://169.254.169.254/" });
        response.end();
      } else if (request.url?.startsWith("/slow")) {
        setTimeout(() => response.end("{}"), 2000);
      } else if (request.url?.startsWith("/big")) {
        response.end(JSON.stringify({ x: "y".repeat(5000) }));
      } else if (request.url?.startsWith("/text")) {
        response.end("<html>proxy</html>");
      } else {
        response.writeHead(200, { "content-type": "application/json" });
        response.end('{"ok":true}');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const failure = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SearchEngineFailure);
  return (error as SearchEngineFailure).kind;
};

describe("a request to the engine (206)", () => {
  it("goes to the checked address only, whatever the name resolves to now", async () => {
    // The name doesn't resolve at all: only the pinned address can answer.
    const send = engineSend({
      url: new URL(`http://search.invalid:${port}/`),
      addresses: ["127.0.0.1"],
      authorization: null,
    });
    expect(await send({ method: "GET", path: "/" })).toEqual({ status: 200, body: { ok: true } });
  });

  it("keeps the address's own path, and sends JSON or NDJSON with the credentials", async () => {
    seen.length = 0;
    const send = engineSend({
      url: new URL(`http://127.0.0.1:${port}/es/`),
      addresses: null,
      authorization: "ApiKey k",
    });
    await send({ method: "POST", path: "/ix/_search", body: { a: 1 } });
    await send({
      method: "POST",
      path: "/ix/_bulk?refresh=wait_for",
      ndjson: [{ x: 1 }, { y: 2 }],
    });
    expect(seen.map((s) => s.url)).toEqual(["/es/ix/_search", "/es/ix/_bulk?refresh=wait_for"]);
    expect(seen[0]?.headers["content-type"]).toBe("application/json");
    expect(seen[0]?.body).toBe('{"a":1}');
    expect(seen[1]?.headers["content-type"]).toBe("application/x-ndjson");
    expect(seen[1]?.body).toBe('{"x":1}\n{"y":2}\n');
    expect(seen[0]?.headers.authorization).toBe("ApiKey k");
  });

  it("never follows a redirect: the 3xx is the answer", async () => {
    seen.length = 0;
    const send = engineSend({
      url: new URL(`http://127.0.0.1:${port}`),
      addresses: null,
      authorization: null,
    });
    expect((await send({ method: "GET", path: "/redirect" })).status).toBe(302);
    expect(seen).toHaveLength(1);
  });

  it("fails by kind: a timeout, nothing listening, an answer too big", async () => {
    const send = engineSend(
      { url: new URL(`http://127.0.0.1:${port}`), addresses: null, authorization: null },
      1000,
    );
    expect(await failure(send({ method: "GET", path: "/slow", timeoutMs: 200 }))).toBe("timeout");
    expect(await failure(send({ method: "GET", path: "/big" }))).toBe("bad_answer");
    const closed = engineSend({
      url: new URL("http://127.0.0.1:9"),
      addresses: null,
      authorization: null,
    });
    expect(await failure(closed({ method: "GET", path: "/" }))).toBe("unreachable");
  });

  it("reads an answer that isn't JSON as no body, keeping its status", async () => {
    const send = engineSend({
      url: new URL(`http://127.0.0.1:${port}`),
      addresses: null,
      authorization: null,
    });
    expect(await send({ method: "GET", path: "/text" })).toEqual({ status: 200, body: null });
  });

  it("builds the credentials' header, never with anything else in it", () => {
    expect(authorizationOf(null)).toBeNull();
    expect(authorizationOf({ kind: "apiKey", apiKey: "abc" })).toBe("ApiKey abc");
    expect(authorizationOf({ kind: "basic", username: "élan", password: "p:w" })).toBe(
      `Basic ${Buffer.from("élan:p:w", "utf8").toString("base64")}`,
    );
  });

  it("joins the address's path and the request's", () => {
    expect(enginePath(new URL("https://h:9200"), "/").href).toBe("https://h:9200/");
    expect(enginePath(new URL("https://h/es"), "/ix/_count").href).toBe("https://h/es/ix/_count");
    expect(enginePath(new URL("https://h/es/"), "/ix?x=1").href).toBe("https://h/es/ix?x=1");
  });
});
