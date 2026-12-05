import { InvalidPasswordError } from "../exceptions/errors";
import { validatePassword } from "../models/password";
import { blocklistMatch, type PasswordContext } from "../models/password-blocklist";
import type { BreachCheck } from "./breach-check";

/** Where a refused password was found (the audit's `source`, 196): never the password itself. */
export type PasswordFinding = "list" | "context" | "pattern" | "hibp";

/**
 * What the blocklist finds in a password, or null: the offline list, context words and patterns
 * first, then Have I Been Pwned when `breached` is given (root turned it on). A check that can't
 * reach the service leaves the offline result standing (fail open).
 */
export const findWeakness = async (
  candidate: string,
  context: PasswordContext,
  breached?: BreachCheck | null,
): Promise<PasswordFinding | null> => {
  const offline = blocklistMatch(candidate, context);
  if (offline) return offline;
  if (breached && (await breached(candidate)) === "found") return "hibp";
  return null;
};

/**
 * The rule for every new password a person chooses (196): the length rule (003), then the
 * blocklist. Throws `InvalidPasswordError` with `common` when the blocklist finds it. Generated
 * passwords don't come through here: they're random.
 */
export const checkNewPassword = async (
  candidate: string,
  context: PasswordContext,
  breached?: BreachCheck | null,
): Promise<void> => {
  validatePassword(candidate);
  if (await findWeakness(candidate, context, breached)) throw new InvalidPasswordError("common");
};

/**
 * How services check a new password: the person it's for (the instance's host and the range check
 * are the action's to add). Services default to `offlinePasswordChecker` when their deps give
 * none.
 */
export type PasswordChecker = (
  candidate: string,
  who: { email?: string | null; name?: string | null },
) => Promise<void>;

/** The length rule and the offline blocklist, with no host and no range check. */
export const offlinePasswordChecker: PasswordChecker = async (candidate, who) =>
  checkNewPassword(candidate, who);

/** A form's refusal for a refused password: `password_short`, `password_long` or `password_common`. */
export const passwordRefusal = (
  error: InvalidPasswordError,
): "password_short" | "password_long" | "password_common" =>
  error.reason === "too_short"
    ? "password_short"
    : error.reason === "too_long"
      ? "password_long"
      : "password_common";

/** The offline part alone, for the terminal (setup, `reset-root-password`): no settings to read. */
export const checkNewPasswordOffline = (candidate: string, context: PasswordContext): void => {
  validatePassword(candidate);
  if (blocklistMatch(candidate, context)) throw new InvalidPasswordError("common");
};
