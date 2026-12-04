import type { Resolver } from "../../../../net/endpoint";
import { systemResolver } from "../../../scans/services/system-resolver";
import { checkSearchAddress } from "../../../settings/services/search-engine-setup";
import { healthRequest as defaultRequest, type HealthRequest } from "./health-request";
import type { ProbeConfig, ProbeSource } from "./probe";

type ExternalEngine = NonNullable<ProbeConfig["search"]>["engine"];

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/**
 * Whether a 200 is this engine answering (205): OpenSearch and Elasticsearch give their `version`
 * at the root, OpenSearch's with `distribution: "opensearch"`; Solr gives `lucene` from
 * `admin/info/system`.
 */
const isEngine = (engine: ExternalEngine, body: unknown): boolean => {
  if (engine === "solr") return record(record(body)?.lucene) !== null;
  const version = record(record(body)?.version);
  if (!version || typeof version.number !== "string") return false;
  const opensearch = version.distribution === "opensearch";
  return engine === "opensearch" ? opensearch : !opensearch;
};

/** Where the engine is asked: its root, or Solr's system info under its base (`…/solr/`). */
export const targetOf = (engine: ExternalEngine, url: URL): URL => {
  // From the origin and path alone: `href` keeps an empty `?` or `#`, after which the path would
  // land (witness, task 5).
  const path = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
  const base = new URL(path, url.origin);
  return engine === "solr" ? new URL("admin/info/system?wt=json", base) : base;
};

/**
 * The external search engine chosen (205), as 203 probes every service: its address checked again
 * as on save (`checkSearchAddress`: DNS may have changed), one bare GET to the addresses checked,
 * with no credentials, no redirect followed. A 401 or 403 is a secured cluster answering: up; the
 * Search tab says whether Ronne's own credentials work. Built-in runs inside Ronne: no row.
 */
export const searchEngine = (
  request: HealthRequest = defaultRequest,
  resolve: Resolver = systemResolver(),
): ProbeSource => ({
  kind: "search",
  configured: ({ search }) =>
    search
      ? [
          {
            kind: "search",
            // The engine's name, never its address.
            id: search.engine,
            run: async (signal) => {
              let checked: Awaited<ReturnType<typeof checkSearchAddress>>;
              try {
                checked = await checkSearchAddress(search.url.href, {
                  allowedHosts: search.allowedHosts,
                  resolve,
                });
              } catch {
                return { ok: false, code: "not_allowed" };
              }
              const answer = await request(targetOf(search.engine, checked.url), {
                signal,
                addresses: checked.addresses,
              });
              if (!answer.ok) return answer;
              if (answer.status === 401 || answer.status === 403)
                return { ok: true, latencyMs: answer.latencyMs };
              if (answer.status !== 200) return { ok: false, code: "bad_status" };
              return isEngine(search.engine, answer.body)
                ? { ok: true, latencyMs: answer.latencyMs }
                : { ok: false, code: "unexpected_answer" };
            },
          },
        ]
      : [],
});
