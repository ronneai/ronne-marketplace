import { loadConfig } from "../../../config";
import { mailReadiness } from "../../mail/services/mail-admin";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { readAccountRules } from "../../settings/services/account-rules";
import { signUpPolicy } from "../../settings/services/sign-up";
import { clientIp } from "../models/client-ip";
import { type AppAuth, getAppAuth } from "../repositories/auth-instance";
import { betterAuthSessionStore } from "../repositories/better-auth-session-store";
import { betterAuthTwoFactorStore } from "../repositories/better-auth-two-factor-store";
import { kyselyEmailChangeRepository } from "../repositories/kysely-email-change-repository";
import { kyselyIdentityProviderRepository } from "../repositories/kysely-identity-provider-repository";
import * as service from "../services/email-change";

export type {
  ConfirmEmailChangeResult,
  EmailChangeStatus,
  RequestEmailChangeResult,
} from "../services/email-change";

/**
 * Changing your own email (197), for `/account/email`'s server actions. `app` defaults to the
 * running server's instance; tests pass their own, and their AUTH_SECRET.
 */
export const emailChangeDeps = (
  app: AppAuth,
  context: { authSecret?: string; now?: () => Date } = {},
): service.EmailChangeDeps => {
  const { auth, db, dialect, limiter } = app;
  const authSecret = context.authSecret ?? loadConfig().authSecret;
  if (!authSecret) throw new Error("AUTH_SECRET isn't set");
  const settings = kyselySettingsRepository(db, dialect);
  return {
    sessions: betterAuthSessionStore(auth),
    repo: kyselyEmailChangeRepository(db, dialect, authSecret),
    twoFactor: betterAuthTwoFactorStore(auth, db, dialect),
    limiter,
    limits: app.rateLimits,
    authSecret,
    settings: async () => {
      const [mail, policy, rules] = await Promise.all([
        mailReadiness(db, dialect),
        signUpPolicy(settings),
        readAccountRules(settings),
      ]);
      return {
        mailWorking: mail.sending && mail.working,
        codeMinutes: policy.codeMinutes,
        rules,
        signUp: policy,
      };
    },
    provider: async (id) =>
      (await kyselyIdentityProviderRepository(db, dialect).find(id))?.provider ?? null,
    ...(context.now ? { now: context.now } : {}),
  };
};

const context = (headers: Headers, app: AppAuth) => ({
  headers,
  ip: clientIp(headers, app.trustProxy),
});

/** Asks for a code at the new address (197): password, two-factor, then the address's checks. */
export const requestEmailChange = (
  headers: Headers,
  input: { email: unknown; password: unknown; code: unknown },
  app: AppAuth = getAppAuth(),
) => service.requestEmailChange(emailChangeDeps(app), context(headers, app), input);

/** Types the code from the new address: the change, if everything still holds. */
export const confirmEmailChange = (
  headers: Headers,
  input: { code: unknown },
  app: AppAuth = getAppAuth(),
) => service.confirmEmailChange(emailChangeDeps(app), context(headers, app), input);

/** What Account › Email shows; null when nobody is signed in. */
export const emailChangeStatus = (headers: Headers, app: AppAuth = getAppAuth()) =>
  service.emailChangeStatus(emailChangeDeps(app), context(headers, app));

/** Ends the open change: the code page's *Start again*. */
export const cancelEmailChange = (headers: Headers, app: AppAuth = getAppAuth()) =>
  service.cancelEmailChange(emailChangeDeps(app), context(headers, app));
