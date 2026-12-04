/**
 * Have I Been Pwned's range check for new passwords (196), rows of `instance_settings`: the switch
 * (`on`, anything else off, so every instance starts with it off) and when a check last failed
 * (an ISO time, for the status line beside the switch).
 */
export const BREACH_CHECK_KEYS = {
  enabled: "password_breach_check",
  lastFailedAt: "password_breach_check_failed_at",
} as const;

export type BreachCheckPolicy = { enabled: boolean; lastFailedAt: Date | null };

export const DEFAULT_BREACH_CHECK_POLICY: BreachCheckPolicy = {
  enabled: false,
  lastFailedAt: null,
};

/** The policy from the stored strings: only `on` turns it on; a time that doesn't parse is none. */
export const breachCheckPolicyFromRows = (
  enabled: string | null | undefined,
  lastFailedAt: string | null | undefined,
): BreachCheckPolicy => {
  const failed = lastFailedAt ? new Date(lastFailedAt) : null;
  return {
    enabled: enabled === "on",
    lastFailedAt: failed && !Number.isNaN(failed.getTime()) ? failed : null,
  };
};
