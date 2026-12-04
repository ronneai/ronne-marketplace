/** The failure kinds the tab has words for (205); anything else reads as `failed`. */
const KINDS = [
  "unreachable",
  "timeout",
  "unauthorized",
  "bad_answer",
  "unsupported_version",
  "foreign_index",
  "no_collection",
  "schema_not_managed",
  "not_allowed",
  "no_connector",
  "lease_lost",
  "failed",
] as const;

export type FailureKey = (typeof KINDS)[number];

/** The message key for a recorded kind: never the kind's text shown as is. */
export const failureKey = (kind: string): FailureKey =>
  (KINDS as readonly string[]).includes(kind) ? (kind as FailureKey) : "failed";

const ENGINE_KEYS = ["builtin", "opensearch", "elasticsearch", "solr"] as const;

/** An engine's message key; anything else is Built-in's (what answers then). */
export const engineKey = (engine: string): (typeof ENGINE_KEYS)[number] =>
  (ENGINE_KEYS as readonly string[]).includes(engine)
    ? (engine as (typeof ENGINE_KEYS)[number])
    : "builtin";
