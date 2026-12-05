import { loadConfig } from "../../../config";
import { logger } from "../../../log";
import { instanceHost } from "../../mail/services/mail-admin";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { breachCheckPolicy, recordBreachCheckFailure } from "../../settings/services/breach-check";
import type { AppAuth } from "../repositories/auth-instance";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { type BreachCheck, pwnedRangeCheck } from "../services/breach-check";
import { checkPasswordAtSignIn, type SignInPasswordCheck } from "../services/breached-sign-in";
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

/**
 * The check at sign-in on this instance (196), for web sign-in and `POST /api/v1/auth/token`:
 * after a right password, the offline blocklist every time and the range check at most once a day.
 */
export const signInPasswordCheck =
  (app: AppAuth, host: string = configuredHost()): SignInPasswordCheck =>
  async (account, typed, ip) => {
    await checkPasswordAtSignIn(
      {
        repo: kyselyIdentityRepository(app.db, app.dialect),
        breached: () => breachCheckFor(app),
        host,
      },
      account,
      typed,
      ip,
    );
  };
