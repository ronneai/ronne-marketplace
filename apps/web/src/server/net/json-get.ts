import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { pinnedLookup } from "./pinned-lookup";

/**
 * One GET for a small JSON answer from a host's API (152's visibility): to the addresses the URL
 * checks resolved (null: the system's, an operator's host), no redirect followed (a 3xx is the
 * answer), at most `maxBytes` read and `timeoutMs` waited. `status` 0 is no answer at all; `body`
 * is null when the answer isn't JSON.
 */
export type JsonGetTarget = {
  url: URL;
  headers: Record<string, string>;
  addresses: readonly string[] | null;
};

export type JsonAnswer = { status: number; body: unknown };

export type JsonGet = (target: JsonGetTarget) => Promise<JsonAnswer>;

export const JSON_GET_TIMEOUT_MS = 10_000;
export const JSON_GET_MAX_BYTES = 1024 * 1024;

export const jsonGet =
  (timeoutMs = JSON_GET_TIMEOUT_MS, maxBytes = JSON_GET_MAX_BYTES): JsonGet =>
  (target) =>
    new Promise<JsonAnswer>((resolve) => {
      let settled = false;
      const done = (answer: JsonAnswer) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(answer);
      };
      const send = target.url.protocol === "https:" ? httpsRequest : httpRequest;
      const request = send(
        target.url,
        {
          method: "GET",
          // GitHub's API refuses a request without a User-Agent (403), and Node.js sends none. A
          // generic name: nothing about the instance or the person.
          headers: { "user-agent": "ronne-marketplace", ...target.headers },
          ...(target.addresses ? { lookup: pinnedLookup(target.addresses) } : {}),
        },
        (response) => {
          const status = response.statusCode ?? 0;
          const chunks: Buffer[] = [];
          let size = 0;
          response.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              response.destroy();
              done({ status, body: null });
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () => {
            let body: unknown = null;
            try {
              body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            } catch {
              body = null;
            }
            done({ status, body });
          });
          response.on("error", () => done({ status: 0, body: null }));
        },
      );
      const timer = setTimeout(() => {
        request.destroy();
        done({ status: 0, body: null });
      }, timeoutMs);
      request.on("error", () => done({ status: 0, body: null }));
      request.end();
    });
