import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { pinnedLookup } from "../../../../net/pinned-lookup";
import { PROBE_DEADLINE_MS, type ProbeCode } from "./probe";

/** A health answer is a few bytes; a service that sends more isn't answering as one. */
const MAX_BODY_BYTES = 64 * 1024;

export type HealthAnswer =
  | { ok: true; status: number; body: unknown; latencyMs: number }
  | { ok: false; code: ProbeCode };

export type HealthRequest = (
  url: URL,
  options: { signal: AbortSignal; addresses?: readonly string[] | null; timeoutMs?: number },
) => Promise<HealthAnswer>;

const TLS_CODES = /^(CERT_|ERR_TLS_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|ERR_SSL_|HOSTNAME_MISMATCH)/;

/** An error's code as Ronne names it. Never its message. */
export const codeOfError = (error: unknown): ProbeCode => {
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "EAI_NODATA") return "dns";
  if (code === "ETIMEDOUT" || code === "ECONNRESET" || code === "ABORT_ERR") return "timeout";
  if (TLS_CODES.test(code)) return "tls";
  return "refused";
};

/**
 * One bare GET (203): no headers but the request's own, no cookie, no key. A redirect is no
 * answer, the body is read up to a small cap and handed back only as parsed JSON (or null), and a
 * failure is a stable code with no message.
 */
export const healthRequest: HealthRequest = (url, { signal, addresses, timeoutMs }) =>
  new Promise<HealthAnswer>((resolve) => {
    const started = Date.now();
    let settled = false;
    const done = (answer: HealthAnswer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      resolve(answer);
    };
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const request = send(
      url,
      {
        method: "GET",
        headers: { "user-agent": "ronne-marketplace", accept: "application/json" },
        ...(addresses ? { lookup: pinnedLookup(addresses) } : {}),
      },
      (response) => {
        const status = response.statusCode ?? 0;
        // A redirect is an answer from somewhere else: not followed, and not a health answer.
        if (status >= 300 && status < 400) {
          response.destroy();
          done({ ok: true, status, body: null, latencyMs: Date.now() - started });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            response.destroy();
            done({ ok: true, status, body: null, latencyMs: Date.now() - started });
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
          done({ ok: true, status, body, latencyMs: Date.now() - started });
        });
        response.on("error", (error) => done({ ok: false, code: codeOfError(error) }));
      },
    );
    const timer = setTimeout(() => {
      request.destroy();
      done({ ok: false, code: "timeout" });
    }, timeoutMs ?? PROBE_DEADLINE_MS);
    const onAbort = () => {
      request.destroy();
      done({ ok: false, code: "timeout" });
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    request.on("error", (error) => done({ ok: false, code: codeOfError(error) }));
    request.end();
  });
