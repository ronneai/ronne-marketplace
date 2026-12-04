import { loadConfig } from "../../../config";
import { logger } from "../../../log";
import { instanceHost } from "../../mail/services/mail-admin";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { breachCheckPolicy, recordBreachCheckFailure } from "../../settings/services/breach-check";
import type { AppAuth } from "../repositories/auth-instance";
import { type BreachCheck, pwnedRangeCheck } from "../services/breach-check";
import { checkNewPassword, type PasswordChecker } from "../services/password-check";

/**
 * Have I Been Pwned's range check when root turned it on (196), or null. A failed check is logged
 * and its time kept for the status line; the offline list decides alone then (fail open). Call it
 * before a transaction starts: it reads and writes settings on the instance's own connection
 * (docs/knowledge/reads-inside-transactions.md).
 */
export const breachCheckFor = async (app: AppAuth): Promise<BreachCheck | null> => {
  const settings = kyselySettingsRepository(app.db, app.dialect);
  if (!(await breachCheckPolicy(settings)).enabled) return null;
  return pwnedRangeCheck({
    onFailure: async (reason) => {
      logger.event("auth.breach_check_failed", { reason });
      await recordBreachCheckFailure(settings, new Date());
    },
  });
};

/** The instance's host for the context words: `PUBLIC_URL`'s, or `localhost`. */
const configuredHost = (): string => {
  try {
    return instanceHost(loadConfig().publicUrl);
  } catch {
    return "localhost";
  }
};

/**
 * The check for every new password a person chooses on this instance (196): the length rule, the
 * offline blocklist with this instance's host as a context word, and the range check when it's on.
 */
export const passwordChecker =
  (app: AppAuth, host: string = configuredHost()): PasswordChecker =>
  async (candidate, who) =>
    checkNewPassword(candidate, { host, ...who }, await breachCheckFor(app));
