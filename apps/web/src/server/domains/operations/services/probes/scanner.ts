import { parseServiceUrl } from "../../../scans/services/http-scanner";
import { healthRequest as defaultRequest, type HealthRequest } from "./health-request";
import type { Probe, ProbeKind, ProbeSource } from "./probe";

/** What 156's own check reads as the service: `{"scanner": "skillspector"}`, and 403 for the key. */
const isScanService = (body: unknown): boolean =>
  typeof body === "object" &&
  body !== null &&
  (body as { scanner?: unknown }).scanner === "skillspector";
const isKeyRefusal = (body: unknown): boolean => {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" && (error === "scan key" || error === "not set up");
};

const probeOf = (kind: ProbeKind, url: URL, request: HealthRequest): Probe => ({
  kind,
  id: kind,
  run: async (signal) => {
    // The shape check of 156 again before connecting: an address that isn't one is never asked.
    const checked = parseServiceUrl(url.href);
    if (!checked) return { ok: false, code: "not_allowed" };
    // `/health` without the scan key, as 156's check asks it first. The proxy refusing for the key
    // is the proxy answering: up.
    const answer = await request(new URL(`${checked.href}health`), { signal });
    if (!answer.ok) return answer;
    if (answer.status === 403 && isKeyRefusal(answer.body))
      return { ok: true, latencyMs: answer.latencyMs };
    if (answer.status !== 200) return { ok: false, code: "bad_status" };
    return isScanService(answer.body)
      ? { ok: true, latencyMs: answer.latencyMs }
      : { ok: false, code: "unexpected_answer" };
  },
});

/** The scanner services in use (203): static, and semantic when it is set. No scan key is sent. */
export const scannerServices = (request: HealthRequest = defaultRequest): ProbeSource => ({
  kind: "scanner",
  configured: ({ scanner }) =>
    scanner
      ? [
          probeOf("scanner", scanner.url, request),
          ...(scanner.semanticUrl
            ? [probeOf("scanner_semantic", scanner.semanticUrl, request)]
            : []),
        ]
      : [],
});
