import { healthRequest as defaultRequest, type HealthRequest } from "./health-request";
import type { Probe, ProbeSource } from "./probe";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Ronne's own health answer: the 200 body, or the 503's error. Anything else isn't Ronne. */
const isRonneHealth = (status: number, body: unknown): boolean => {
  if (!isObject(body)) return false;
  if (status === 200) return body.status === "ok" && isObject(body.checks);
  return isObject(body.error) && typeof body.error.code === "string";
};

/** The public address, shaped as an operator writes it: `http(s)://`, no user or password. */
export const parsePublicUrl = (value: string | undefined): URL | null => {
  if (!value?.trim()) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.username || url.password ? null : url;
};

/**
 * The proxy (203): a request back through `PUBLIC_URL` to Ronne's own `/api/health`. A 200 or a
 * 503 in Ronne's shape means it went through the proxy and came back. No redirects.
 */
export const publicAddress = (request: HealthRequest = defaultRequest): ProbeSource => ({
  kind: "public",
  configured: (config) => {
    const base = parsePublicUrl(config.publicUrl);
    if (!base) return [];
    const probe: Probe = {
      kind: "public",
      id: "public",
      run: async (signal) => {
        // Built from the base's origin and path, so a query or fragment typed in the setting is dropped.
        const target = new URL(`${base.origin}${base.pathname.replace(/\/+$/, "")}/api/health`);
        const answer = await request(target, { signal });
        if (!answer.ok) return answer;
        if (answer.status !== 200 && answer.status !== 503)
          return {
            ok: false,
            code: answer.status >= 300 && answer.status < 400 ? "unexpected_answer" : "bad_status",
          };
        return isRonneHealth(answer.status, answer.body)
          ? { ok: true, latencyMs: answer.latencyMs }
          : { ok: false, code: "unexpected_answer" };
      },
    };
    return [probe];
  },
});
