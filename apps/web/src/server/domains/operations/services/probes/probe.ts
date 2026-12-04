/** The services Ronne reaches (203), each probed with one request that carries nothing of its own. */
export type ProbeKind =
  | "scanner"
  | "scanner_semantic"
  | "oidc"
  | "mail_smtp"
  | "collector"
  | "search";

/** Stable codes, never a response body or an exception's message (203, Behaviour). */
export const PROBE_CODES = [
  "timeout",
  "refused",
  "dns",
  "tls",
  "bad_status",
  "unexpected_answer",
  "not_allowed",
] as const;
export type ProbeCode = (typeof PROBE_CODES)[number];

export type ProbeOutcome = { ok: true; latencyMs: number } | { ok: false; code: ProbeCode };

/** One configured service, ready to be probed. */
export type Probe = {
  kind: ProbeKind;
  /** Tells apart two probes of one kind (each sign-in provider's id); the service's name, no address. */
  id: string;
  run: (signal: AbortSignal) => Promise<ProbeOutcome>;
};

/**
 * What Ronne is configured to reach, read from its own configuration only (203, Safety): no
 * target ever comes from a request.
 */
export type ProbeConfig = {
  /** The mail setup when it is SMTP (189): where Ronne connects, with no user or password. */
  mail: {
    host: string;
    port: number;
    tls: "tls" | "starttls" | "none";
    /** The operator's `RONNE_MAIL_HOSTS`: they skip the address check. */
    allowedHosts: ReadonlySet<string>;
  } | null;
  /** Whether telemetry started (101): the collector is judged by its last export. */
  collector: boolean;
  /** The scanner service's addresses in use (156), the environment's over root's. */
  scanner: { url: URL; semanticUrl: URL | null } | null;
  /** The enabled company sign-in providers (106). */
  oidc: { id: string; issuer: string; discoveryUrl?: string }[];
  /**
   * The external search engine chosen (205), the environment's over root's; null for Built-in.
   * `allowedHosts` are those its address may use despite the checks (`RONNE_SEARCH_HTTP_HOSTS`).
   */
  search?: {
    engine: "opensearch" | "elasticsearch" | "solr";
    url: URL;
    allowedHosts: ReadonlySet<string>;
  } | null;
};

/** A kind of service: the probes it has under a configuration, none when it isn't set up. */
export type ProbeSource = {
  kind: ProbeKind;
  configured: (config: ProbeConfig) => Probe[];
};

/** Over this, a service that answers is slow (203). */
export const SLOW_MS = 1_000;
/** Each probe's own deadline; they run at once (203). */
export const PROBE_DEADLINE_MS = 3_000;

export type ProbeState = "up" | "slow" | "down";

export const stateOf = (outcome: ProbeOutcome): ProbeState =>
  !outcome.ok ? "down" : outcome.latencyMs > SLOW_MS ? "slow" : "up";
