/**
 * Have I Been Pwned's anonymous range check (196), only when root turned it on: the first 5 hex
 * characters of the SHA-1 go to `api.pwnedpasswords.com/range/{prefix}`, with `Add-Padding: true`,
 * and the match is found here among the suffixes it returns. Nothing else is sent: no account, no
 * address, no cookie. SHA-1 is what the service's index is keyed by; it isn't used to store
 * anything (passwords are kept as argon2id hashes only).
 */

/** What the check found: in a breach, not in one, or no answer (fail open: the offline list decides). */
export type BreachResult = "found" | "clear" | "unavailable";

/** Checks one candidate against the breach corpus. */
export type BreachCheck = (candidate: string) => Promise<BreachResult>;

export const PWNED_RANGE_URL = "https://api.pwnedpasswords.com/range/";
/** The longest a check may wait before the offline check alone decides (196). */
export const BREACH_CHECK_TIMEOUT_MS = 3_000;

/** The range's prefix and the suffix looked for in its answer, upper-case hex. */
export const rangeParts = async (
  candidate: string,
): Promise<{ prefix: string; suffix: string }> => {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(candidate));
  const hex = Buffer.from(digest).toString("hex").toUpperCase();
  return { prefix: hex.slice(0, 5), suffix: hex.slice(5) };
};

/** A line of a range's answer: a 35-character hex suffix, a colon and a count. */
const RANGE_LINE = /^[0-9A-Fa-f]{35}:\d{1,12}$/;

/**
 * Whether a 200's body is a range's answer at all: with `Add-Padding`, every real one is hundreds
 * of `SUFFIX:COUNT` lines and nothing else. A captive portal's or a proxy's page isn't, even with
 * such a line inside it, and must not count as a clear check (196 witness).
 */
export const isRangeAnswer = (body: string): boolean => {
  const lines = body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  return lines.length > 0 && lines.every((line) => RANGE_LINE.test(line));
};

/**
 * The count the range's answer gives a suffix: lines of `SUFFIX:COUNT`. Padding lines (count 0)
 * and a suffix that isn't there are 0.
 */
export const countInRange = (body: string, suffix: string): number => {
  for (const line of body.split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    if (line.slice(0, colon).trim().toUpperCase() !== suffix) continue;
    const count = Number.parseInt(line.slice(colon + 1).trim(), 10);
    return Number.isFinite(count) ? count : 0;
  }
  return 0;
};

export type PwnedRangeOptions = {
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Told of a failed check (an error, a timeout, an answer other than 200), never the candidate. */
  onFailure?: (reason: string) => void | Promise<void>;
};

/** The range check, failing open: any failure is `unavailable`, after `onFailure`. */
export const pwnedRangeCheck =
  (options: PwnedRangeOptions = {}): BreachCheck =>
  async (candidate) => {
    const send = options.fetch ?? fetch;
    const fail = async (reason: string): Promise<BreachResult> => {
      try {
        await options.onFailure?.(reason);
      } catch {
        // Recording the failure must not turn a fail-open check into a refusal.
      }
      return "unavailable";
    };
    try {
      const { prefix, suffix } = await rangeParts(candidate);
      const response = await send(`${PWNED_RANGE_URL}${prefix}`, {
        method: "GET",
        headers: { "Add-Padding": "true", "User-Agent": "ronne-marketplace" },
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(options.timeoutMs ?? BREACH_CHECK_TIMEOUT_MS),
      });
      if (response.status !== 200) return fail(`status_${response.status}`);
      const body = await response.text();
      if (!isRangeAnswer(body)) return fail("not_a_range");
      return countInRange(body, suffix) > 0 ? "found" : "clear";
    } catch (error) {
      return fail(
        error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
          ? "timeout"
          : "error",
      );
    }
  };
