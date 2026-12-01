import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { jsonGet } from "./json-get";

let server: Server;
let port: number;
let seen: IncomingMessage[];
let handle: (req: IncomingMessage, res: ServerResponse) => void;

beforeEach(async () => {
  seen = [];
  handle = (_req, res) => res.writeHead(200).end('{"visibility":"private"}');
  server = createServer((req, res) => {
    seen.push(req);
    handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const target = (path = "/repos/acme/plugins", host = "127.0.0.1") => ({
  url: new URL(`http://${host}:${port}${path}`),
  headers: { authorization: "Bearer t", accept: "application/json" },
  addresses: null,
});

describe("jsonGet (152)", () => {
  it("reads a JSON answer, with the headers given", async () => {
    expect(await jsonGet()(target())).toEqual({ status: 200, body: { visibility: "private" } });
    expect(seen[0]?.headers.authorization).toBe("Bearer t");
    expect(seen[0]?.method).toBe("GET");
  });

  it("sends a User-Agent, which GitHub's API requires, unless the caller sets its own", async () => {
    await jsonGet()(target());
    expect(seen[0]?.headers["user-agent"]).toBe("ronne-marketplace");
    await jsonGet()({ ...target(), headers: { "user-agent": "custom" } });
    expect(seen[1]?.headers["user-agent"]).toBe("custom");
  });

  it("connects to the checked addresses, whatever the name resolves to", async () => {
    const answer = await jsonGet()({
      ...target("/x", "api.example.invalid"),
      addresses: ["127.0.0.1"],
    });
    expect(answer.status).toBe(200);
  });

  it("follows no redirect: a 3xx is the answer", async () => {
    handle = (_req, res) => res.writeHead(302, { location: "http://10.0.0.1/steal" }).end();
    expect(await jsonGet()(target())).toEqual({ status: 302, body: null });
    expect(seen).toHaveLength(1);
  });

  it("gives null for an answer that isn't JSON, and keeps the status", async () => {
    handle = (_req, res) => res.writeHead(203).end("<html>Sign in</html>");
    expect(await jsonGet()(target())).toEqual({ status: 203, body: null });
  });

  it("stops reading past the byte limit", async () => {
    handle = (_req, res) => res.writeHead(200).end(`{"a":"${"x".repeat(5000)}"}`);
    expect(await jsonGet(1000, 100)(target())).toEqual({ status: 200, body: null });
  });

  it("gives status 0 for no answer: nothing listening, or too slow", async () => {
    handle = () => {
      // Never answers.
    };
    expect(await jsonGet(200)(target())).toEqual({ status: 0, body: null });
    expect(await jsonGet()({ ...target(), url: new URL("http://127.0.0.1:1/x") })).toEqual({
      status: 0,
      body: null,
    });
  });
});
