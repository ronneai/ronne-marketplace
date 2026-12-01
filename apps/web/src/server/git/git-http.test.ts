import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type GitTarget, gitHttp } from "./git-http";
import { GitRemoteError } from "./git-remote";
import { isomorphicGitRemote } from "./isomorphic-git-remote";

type Seen = { url: string; authorization: string | undefined };
type Host = { server: Server; origin: string; port: number; seen: Seen[] };

const TOKEN = "ghp_secret-token";

let routes: (req: IncomingMessage, res: ServerResponse, host: Host) => void;
let repo: Host;
let other: Host;

const listen = async (name: "repo" | "other"): Promise<Host> => {
  const host = { seen: [] } as unknown as Host;
  host.server = createServer((req, res) => {
    host.seen.push({ url: req.url ?? "", authorization: req.headers.authorization });
    if (name === "other") {
      res.writeHead(200).end("other host");
      return;
    }
    routes(req, res, host);
  });
  await new Promise<void>((resolve) => host.server.listen(0, "127.0.0.1", resolve));
  host.port = (host.server.address() as AddressInfo).port;
  host.origin = `http://127.0.0.1:${host.port}`;
  return host;
};

const target = (overrides: Partial<GitTarget> = {}): GitTarget => ({
  url: new URL(`${repo.origin}/acme/feed.git`),
  addresses: null,
  credential: { username: "x-access-token", token: TOKEN },
  ...overrides,
});

const drain = async (body: AsyncIterableIterator<Uint8Array> | undefined) => {
  let text = "";
  for await (const chunk of body ?? []) text += Buffer.from(chunk).toString();
  return text;
};

const problemOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GitRemoteError) return error.problem;
    throw error;
  }
  return "no error";
};

const basic = `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`;

beforeEach(async () => {
  routes = (_req, res) => res.writeHead(200).end("ok");
  repo = await listen("repo");
  other = await listen("other");
});

afterEach(async () => {
  for (const host of [repo, other])
    await new Promise<void>((resolve) => host.server.close(() => resolve()));
});

describe("gitHttp (152)", () => {
  it("sends the token, as Basic, to the repository's origin, and drops a caller's own", async () => {
    const http = gitHttp(target());
    const response = await http.request({
      url: `${repo.origin}/acme/feed.git/info/refs?service=git-upload-pack`,
      headers: { authorization: "Basic c29tZW9uZTplbHNl", "user-agent": "git/isomorphic-git" },
    });
    expect(response.statusCode).toBe(200);
    expect(await drain(response.body)).toBe("ok");
    expect(repo.seen).toEqual([
      { url: "/acme/feed.git/info/refs?service=git-upload-pack", authorization: basic },
    ]);
  });

  it("sends no Authorization at all without a credential", async () => {
    await gitHttp(target({ credential: null })).request({ url: `${repo.origin}/acme/feed.git` });
    expect(repo.seen[0]?.authorization).toBeUndefined();
  });

  it("refuses a request to another origin before connecting", async () => {
    const http = gitHttp(target());
    expect(await problemOf(http.request({ url: `${other.origin}/acme/feed.git` }))).toBe(
      "other origin",
    );
    // Another port on the same address is another origin too.
    expect(other.seen).toEqual([]);
  });

  it("refuses a redirect to another origin, and the token never reaches it", async () => {
    routes = (_req, res) =>
      res.writeHead(302, { location: `${other.origin}/steal/info/refs` }).end();
    const http = gitHttp(target());
    expect(await problemOf(http.request({ url: `${repo.origin}/acme/feed.git/info/refs` }))).toBe(
      "other origin",
    );
    expect(other.seen).toEqual([]);
  });

  it("follows a redirect within the origin, with the token", async () => {
    routes = (req, res) =>
      req.url === "/old/feed.git/info/refs"
        ? res.writeHead(301, { location: "/acme/feed.git/info/refs" }).end()
        : res.writeHead(200).end("moved");
    const response = await gitHttp(target()).request({
      url: `${repo.origin}/old/feed.git/info/refs`,
    });
    expect(response.url).toBe(`${repo.origin}/acme/feed.git/info/refs`);
    expect(await drain(response.body)).toBe("moved");
    expect(repo.seen.map((s) => s.authorization)).toEqual([basic, basic]);
  });

  it("stops after three redirects within the origin", async () => {
    // Fixed paths, never one built from the request: a Location taken from the request's own URL is
    // what CodeQL reads as an open redirect (docs/knowledge/codeql-redirect.md).
    let hops = 0;
    routes = (_req, res) => {
      hops += 1;
      res.writeHead(302, { location: `/hop-${hops}` }).end();
    };
    expect(await problemOf(gitHttp(target()).request({ url: `${repo.origin}/a` }))).toBe(
      "protocol",
    );
    expect(repo.seen).toHaveLength(4);
  });

  it("connects to the checked addresses, whatever the name resolves to now", async () => {
    // `git.example.invalid` never resolves: only the pinned address can be reached.
    const pinned = gitHttp(
      target({
        url: new URL(`http://git.example.invalid:${repo.port}/acme/feed.git`),
        addresses: ["127.0.0.1"],
      }),
    );
    const response = await pinned.request({
      url: `http://git.example.invalid:${repo.port}/acme/feed.git/info/refs`,
    });
    expect(response.statusCode).toBe(200);
    expect(repo.seen[0]?.authorization).toBe(basic);
  });

  it("stops an answer past the byte limit", async () => {
    routes = (_req, res) => res.writeHead(200).end(Buffer.alloc(4096, 1));
    const response = await gitHttp(target(), { maxBytes: 1000 }).request({
      url: `${repo.origin}/acme/feed.git`,
    });
    expect(await problemOf(drain(response.body))).toBe("too large");
  });

  it("gives up on a host that goes quiet", async () => {
    routes = () => {
      // Never answers.
    };
    expect(
      await problemOf(
        gitHttp(target(), { idleTimeoutMs: 200 }).request({ url: `${repo.origin}/acme/feed.git` }),
      ),
    ).toBe("unreachable");
  });

  it("says unreachable when nothing listens", async () => {
    await new Promise<void>((resolve) => other.server.close(() => resolve()));
    const closed = target({ url: new URL(`${other.origin}/acme/feed.git`) });
    expect(await problemOf(gitHttp(closed).request({ url: `${other.origin}/acme/feed.git` }))).toBe(
      "unreachable",
    );
    other.server = createServer();
    await new Promise<void>((resolve) => other.server.listen(0, "127.0.0.1", resolve));
  });
});

describe("isomorphicGitRemote's answers (152)", () => {
  it.each([
    [401, "refused"],
    [403, "refused"],
    [404, "not found"],
    [500, "protocol"],
  ])("reads HTTP %i from info/refs as %s", async (status, problem) => {
    routes = (_req, res) => res.writeHead(status).end();
    expect(await problemOf(isomorphicGitRemote(target()).listRefs())).toBe(problem);
  });

  it("refuses info/refs redirected to another origin, with the token kept home", async () => {
    routes = (_req, res) =>
      res.writeHead(302, { location: `${other.origin}/acme/feed.git/info/refs` }).end();
    expect(await problemOf(isomorphicGitRemote(target()).listRefs())).toBe("other origin");
    expect(other.seen).toEqual([]);
  });

  it("says protocol for an answer that isn't git", async () => {
    routes = (_req, res) => res.writeHead(200, { "content-type": "text/html" }).end("<html>");
    expect(await problemOf(isomorphicGitRemote(target()).listRefs())).toBe("protocol");
  });
});
