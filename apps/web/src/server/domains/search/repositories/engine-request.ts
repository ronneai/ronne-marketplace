import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { pinnedLookup } from "../../../net/pinned-lookup";
import { SearchEngineFailure } from "../models/external-search";

/**
 * One request to a search engine's REST API (206): to the addresses 205 checked just before (null:
 * the system's, for an operator's host), no redirect followed, at most `maxBytes` read and
 * `timeoutMs` waited. A failure is a `SearchEngineFailure` by kind: never a response body, an
 * address or an exception's message, which stay here.
 */
export type EngineRequest = {
  method: "GET" | "PUT" | "POST" | "DELETE" | "HEAD";
  /** The path and query, from the engine's address: `/`, `/ronne-x/_search`. */
  path: string;
  /** JSON, or NDJSON lines for `_bulk`. */
  body?: unknown;
  ndjson?: readonly unknown[];
  timeoutMs?: number;
};

export type EngineAnswer = { status: number; body: unknown };

export type EngineSend = (request: EngineRequest) => Promise<EngineAnswer>;

export type EngineTarget = {
  url: URL;
  addresses: readonly string[] | null;
  /** The `Authorization` header, when the engine takes credentials. */
  authorization: string | null;
};

export const ENGINE_TIMEOUT_MS = 10_000;
/** A search answers at most 1,000 hits with highlights: well under this. */
export const ENGINE_MAX_BYTES = 32 * 1024 * 1024;

/** The engine's path under its address: an address with a path (`/es/`) keeps it. */
export const enginePath = (base: URL, path: string): URL => {
  const prefix = base.pathname.endsWith("/") ? base.pathname.slice(0, -1) : base.pathname;
  const [pathname, query] = path.split("?", 2);
  const url = new URL(base.origin);
  url.pathname = `${prefix}${pathname}`;
  if (query) url.search = `?${query}`;
  return url;
};

/** The status a request's answer means as a failure, or null for one to read. */
export const failureOfStatus = (status: number): SearchEngineFailure | null => {
  if (status === 401 || status === 403) return new SearchEngineFailure("unauthorized");
  // A redirect is never followed: an address that redirects isn't the engine's API.
  if (status >= 300 && status < 400) return new SearchEngineFailure("bad_answer");
  if (status >= 500) return new SearchEngineFailure("failed");
  return null;
};

export const engineSend =
  (target: EngineTarget, maxBytes = ENGINE_MAX_BYTES): EngineSend =>
  (request) =>
    new Promise<EngineAnswer>((resolve, reject) => {
      let settled = false;
      const finish = (error: SearchEngineFailure | null, answer?: EngineAnswer) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(answer as EngineAnswer);
      };
      const payload =
        request.ndjson !== undefined
          ? `${request.ndjson.map((line) => JSON.stringify(line)).join("\n")}\n`
          : request.body !== undefined
            ? JSON.stringify(request.body)
            : null;
      const url = enginePath(target.url, request.path);
      const send = url.protocol === "https:" ? httpsRequest : httpRequest;
      const sent = send(
        url,
        {
          method: request.method,
          headers: {
            accept: "application/json",
            "user-agent": "ronne-marketplace",
            ...(payload === null
              ? {}
              : {
                  "content-type":
                    request.ndjson !== undefined ? "application/x-ndjson" : "application/json",
                  "content-length": String(Buffer.byteLength(payload)),
                }),
            ...(target.authorization ? { authorization: target.authorization } : {}),
          },
          ...(target.addresses ? { lookup: pinnedLookup(target.addresses) } : {}),
          // A connection of its own: never a socket kept from a request checked before (witness,
          // 206 task 3), so each goes to the addresses checked for it.
          agent: false,
        },
        (response) => {
          const status = response.statusCode ?? 0;
          const chunks: Buffer[] = [];
          let size = 0;
          response.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              response.destroy();
              finish(new SearchEngineFailure("bad_answer"));
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let body: unknown = null;
            if (text !== "") {
              try {
                body = JSON.parse(text);
              } catch {
                // Not JSON (a proxy's page, say): the status still tells what happened.
                body = null;
              }
            }
            finish(null, { status, body });
          });
          response.on("error", () => finish(new SearchEngineFailure("unreachable")));
        },
      );
      const timer = setTimeout(() => {
        sent.destroy();
        finish(new SearchEngineFailure("timeout"));
      }, request.timeoutMs ?? ENGINE_TIMEOUT_MS);
      sent.on("error", () => finish(new SearchEngineFailure("unreachable")));
      if (payload !== null) sent.write(payload);
      sent.end();
    });

/** The `Authorization` header for 205's credentials: basic, or an API key (206). */
export const authorizationOf = (
  credentials:
    | { kind: "basic"; username: string; password: string }
    | { kind: "apiKey"; apiKey: string }
    | null,
): string | null => {
  if (!credentials) return null;
  if (credentials.kind === "apiKey") return `ApiKey ${credentials.apiKey}`;
  return `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`, "utf8").toString("base64")}`;
};
