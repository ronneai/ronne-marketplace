import { logger } from "../../../../log";
import { DATABASE_LATENCY_WARNING_MS } from "../../models/system-levels";
import type { ServiceRow, ServicesPanel } from "../../models/system-status";
import type { MailApiState } from "../probes/mail-outbox";
import {
  PROBE_DEADLINE_MS,
  type Probe,
  type ProbeConfig,
  type ProbeOutcome,
  type ProbeSource,
  stateOf,
} from "../probes/probe";

const log = logger.child({ domain: "operations" });

/** A result this young is reused, so reading the page never hammers a service (203). */
export const PROBE_REUSE_MS = 30_000;

export type ServicesReaderDeps = {
  sources: ProbeSource[];
  config: () => Promise<ProbeConfig>;
  /** The API mail providers' outbox, or null when the setup isn't one of them. */
  mailApi: () => Promise<MailApiState | null>;
  /**
   * The search index's state (205): shown on the external engine's row, or as Built-in's own row
   * when Built-in is chosen. Null (or a rejection) shows none.
   */
  search?: () => Promise<{ chosen: string; details: NonNullable<ServiceRow["search"]> } | null>;
  /** One timed round trip to the database, in milliseconds; it rejects when it doesn't answer. */
  database?: () => Promise<number>;
  now?: () => Date;
  deadlineMs?: number;
  reuseMs?: number;
};

/** The database as a service: the same round trip as its panel, never a connection string. */
const databaseRow = async (read: () => Promise<number>, at: number): Promise<ServiceRow> => {
  const base = { kind: "database", id: "database", checkedAt: new Date(at).toISOString() } as const;
  try {
    const latencyMs = await read();
    return {
      ...base,
      state: latencyMs > DATABASE_LATENCY_WARNING_MS ? "slow" : "up",
      latencyMs,
      code: null,
    };
  } catch {
    log.event("system.probe_failed", { kind: "database", code: "refused" });
    return { ...base, state: "down", latencyMs: null, code: "refused" };
  }
};

type Cached = { at: number; outcome: ProbeOutcome };

/**
 * The Services panel's reader (203): the configured probes run at once, each with its own
 * deadline, and a result less than 30 seconds old is reused. Only the kind and a stable code are
 * logged, never an address, a response or an exception's message.
 */
export const createServicesReader = (deps: ServicesReaderDeps) => {
  const cache = new Map<string, Cached>();
  // The index's state is reused as the probes' results are: an external engine is asked for its
  // counts at most twice a minute, however often the page is read.
  let searchCache: {
    at: number;
    value: Awaited<ReturnType<NonNullable<ServicesReaderDeps["search"]>>>;
  } | null = null;
  const searchNow = async () => {
    if (!deps.search) return null;
    if (searchCache && now() - searchCache.at < (deps.reuseMs ?? PROBE_REUSE_MS))
      return searchCache.value;
    const value = await deps.search().catch(() => null);
    searchCache = { at: now(), value };
    return value;
  };
  const now = () => (deps.now?.() ?? new Date()).getTime();

  const outcomeOf = async (
    probe: Probe,
    key: string,
  ): Promise<{ at: number; outcome: ProbeOutcome }> => {
    const hit = cache.get(key);
    if (hit && now() - hit.at < (deps.reuseMs ?? PROBE_REUSE_MS)) return hit;
    let outcome: ProbeOutcome;
    try {
      outcome = await probe.run(AbortSignal.timeout(deps.deadlineMs ?? PROBE_DEADLINE_MS));
    } catch {
      // A probe never throws; if one does, it didn't answer as expected, and the message stays here.
      outcome = { ok: false, code: "unexpected_answer" };
    }
    if (!outcome.ok) log.event("system.probe_failed", { kind: probe.kind, code: outcome.code });
    const entry = { at: now(), outcome };
    cache.set(key, entry);
    return entry;
  };

  return async (): Promise<ServicesPanel> => {
    const config = await deps.config();
    const probes = deps.sources.flatMap((source) => source.configured(config));
    const live = new Set(probes.map((p) => `${p.kind}:${p.id}`));
    for (const key of cache.keys()) if (!live.has(key)) cache.delete(key);
    const [rows, mail, database, search] = await Promise.all([
      Promise.all(
        probes.map(async (probe): Promise<ServiceRow> => {
          const { at, outcome } = await outcomeOf(probe, `${probe.kind}:${probe.id}`);
          return {
            kind: probe.kind,
            id: probe.id,
            state: stateOf(outcome),
            // The collector reads state without a request: no latency to show.
            latencyMs: outcome.ok && probe.kind !== "collector" ? outcome.latencyMs : null,
            checkedAt: new Date(at).toISOString(),
            code: outcome.ok ? null : outcome.code,
          };
        }),
      ),
      deps.mailApi(),
      deps.database ? databaseRow(deps.database, now()) : null,
      searchNow(),
    ]);
    if (search) {
      const probed = rows.find((row) => row.kind === "search");
      if (probed) probed.search = search.details;
      else if (search.chosen === "builtin")
        // Built-in runs inside Ronne: nothing to probe, its index's state only.
        rows.push({
          kind: "search",
          id: "builtin",
          state: "up",
          latencyMs: null,
          checkedAt: new Date(now()).toISOString(),
          code: null,
          search: search.details,
        });
    }
    if (mail)
      rows.push({
        kind: "mail_api",
        id: "mail_api",
        state: mail.ok ? "up" : "down",
        latencyMs: null,
        checkedAt: new Date(now()).toISOString(),
        code: null,
        mail: {
          queued: mail.queued,
          failedLastHour: mail.failedLastHour,
          last: mail.last ? { status: mail.last.status, at: mail.last.at } : null,
        },
      });
    return { rows: database ? [database, ...rows] : rows };
  };
};
