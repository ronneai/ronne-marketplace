import { clientIp } from "../models/client-ip";
import { requirePermission } from "../models/permissions";
import { argon2PasswordHasher } from "../repositories/argon2-password-hasher";
import { type AppAuth, getAppAuth } from "../repositories/auth-instance";
import { betterAuthSessionStore } from "../repositories/better-auth-session-store";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { kyselySignInMethodsRepository } from "../repositories/kysely-sign-in-methods-repository";
import {
  listSignInMethods,
  type SetPasswordResult,
  type SignInMethods,
  setFirstPassword,
  type UnlinkResult,
  unlinkProvider,
} from "../services/sign-in-methods";
import { passwordChecker } from "./password-check";
import { effectivePasswordPolicy } from "./password-policy";
import { type StartResult, startSsoSignIn } from "./sso";
import { SIGN_IN_METHODS_PATH } from "./sso-link";
import { reauthenticate, twoFactorStatus } from "./two-factor";

export { SIGN_IN_METHODS_PATH };

/** A first password for the signed-in account (192), so it can turn two-factor on. */
export const setPasswordFromAccount = async (
  headers: Headers,
  input: { password: string; confirm: string },
  app: AppAuth = getAppAuth(),
): Promise<SetPasswordResult | { ok: false; error: "not_signed_in" }> => {
  const me = await signedIn(headers, app);
  if (!me) return { ok: false, error: "not_signed_in" };
  return setFirstPassword(
    kyselySignInMethodsRepository(app.db, app.dialect),
    me.user,
    me.sessionId,
    input,
    {
      hash: (password) => argon2PasswordHasher.hash(password),
      ip: clientIp(headers, app.trustProxy),
      now: new Date(),
      checkPassword: passwordChecker(app),
    },
  );
};

/** The signed-in person, or null. */
const signedIn = async (headers: Headers, app: AppAuth) => {
  const session = await betterAuthSessionStore(app.auth).currentSession(headers);
  const user = session
    ? await kyselyIdentityRepository(app.db, app.dialect).findActiveUser(session.userId)
    : null;
  if (!session || !user) return null;
  requirePermission(user, "account.manage_own");
  return { user, sessionId: session.sessionId };
};

/** Account › Sign-in methods (192): the methods, and whether two-factor is asked to link. */
export const signInMethods = async (
  headers: Headers,
  app: AppAuth = getAppAuth(),
): Promise<(SignInMethods & { twoFactor: boolean }) | null> => {
  const me = await signedIn(headers, app);
  if (!me) return null;
  const methods = await listSignInMethods(
    kyselySignInMethodsRepository(app.db, app.dialect),
    me.user,
    me.sessionId,
    await effectivePasswordPolicy(app),
    new Date(),
  );
  return { ...methods, twoFactor: Boolean((await twoFactorStatus(headers, app))?.enabled) };
};

export type StartLinkResult =
  | StartResult
  | {
      ok: false;
      error:
        | "not_signed_in"
        | "wrong_password"
        | "wrong_code"
        | "used"
        | "not_fresh"
        | "already_linked"
        | "unavailable"
        | "rate_limited";
    };

/**
 * Starts linking a provider (192): the password and two-factor code first (or, with no password,
 * a sign-in through a linked provider in the last 10 minutes), then the provider's sign-in in link
 * mode, coming back to Account › Sign-in methods.
 */
export const startProviderLink = async (
  headers: Headers,
  input: { provider: string; password: string; code: string },
  app: AppAuth = getAppAuth(),
): Promise<StartLinkResult> => {
  const methods = await signInMethods(headers, app);
  const me = await signedIn(headers, app);
  if (!methods || !me) return { ok: false, error: "not_signed_in" };
  if (methods.linked.some((p) => p.providerId === input.provider))
    return { ok: false, error: "already_linked" };
  // A provider that's on and not linked yet, before any code is spent on it.
  if (!methods.linkable.some((p) => p.providerId === input.provider))
    return { ok: false, error: "unavailable" };
  if (methods.password) {
    const proof = await reauthenticate(headers, input, app);
    if (!proof.ok)
      return proof.error === "no_password"
        ? { ok: false, error: "not_fresh" }
        : { ok: false, error: proof.error };
  } else if (!methods.fresh) return { ok: false, error: "not_fresh" };
  return startSsoSignIn(
    headers,
    { provider: input.provider, next: SIGN_IN_METHODS_PATH, link: { userId: me.user.id } },
    app,
  );
};

/** Unlinks a provider from the signed-in account (192), while another way in remains. */
export const unlinkFromAccount = async (
  headers: Headers,
  provider: string,
  app: AppAuth = getAppAuth(),
): Promise<UnlinkResult | { ok: false; error: "not_signed_in" }> => {
  const me = await signedIn(headers, app);
  if (!me) return { ok: false, error: "not_signed_in" };
  return unlinkProvider(
    kyselySignInMethodsRepository(app.db, app.dialect),
    me.user,
    provider,
    await effectivePasswordPolicy(app),
    { ip: clientIp(headers, app.trustProxy), now: new Date() },
  );
};
