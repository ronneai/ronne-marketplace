import { checkIssuer } from "../../../identity/repositories/oidc-provider-type";
import { healthRequest as defaultRequest, type HealthRequest } from "./health-request";
import type { Probe, ProbeSource } from "./probe";

const DISCOVERY = "/.well-known/openid-configuration";

/** The issuer as 106 compares it: exactly, bar a trailing slash. */
const same = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

/**
 * Each enabled company sign-in provider's discovery document (203): 200 with JSON whose `issuer`
 * is the provider's. The issuer and a preset's own discovery address go through 106's rule again
 * before connecting. Nothing is sent but the GET: no client id or secret.
 */
export const oidcProviders = (request: HealthRequest = defaultRequest): ProbeSource => ({
  kind: "oidc",
  configured: ({ oidc }) =>
    oidc.map(
      (provider): Probe => ({
        kind: "oidc",
        id: provider.id,
        run: async (signal) => {
          const issuer = checkIssuer(provider.issuer);
          const fixed =
            provider.discoveryUrl === undefined ? null : checkIssuer(provider.discoveryUrl);
          if (!issuer || (provider.discoveryUrl !== undefined && !fixed))
            return { ok: false, code: "not_allowed" };
          const at = fixed ?? new URL(`${issuer.href.replace(/\/+$/, "")}${DISCOVERY}`);
          const answer = await request(at, { signal });
          if (!answer.ok) return answer;
          if (answer.status !== 200) return { ok: false, code: "bad_status" };
          const found = (answer.body as { issuer?: unknown } | null)?.issuer;
          return typeof found === "string" && same(found, provider.issuer)
            ? { ok: true, latencyMs: answer.latencyMs }
            : { ok: false, code: "unexpected_answer" };
        },
      }),
    ),
});
