import { logger } from "../../../log";
import type { RateLimiter } from "../../../rate-limit/rate-limiter";
import { backupCodesKey, loginRateLimitKeys } from "../models/login-rate-limiter";
import { PASSWORD_MAX_LENGTH } from "../models/password";
import { requirePermission } from "../models/permissions";
import { qrSvg } from "../models/qr";
import {
  coverageOf,
  coveredBy,
  type TwoFactorCoverage,
  type TwoFactorRequirement,
} from "../models/two-factor-coverage";
import type { CurrentUser } from "../models/user";
import type { IdentityRepository } from "../repositories/identity-repository";
import type { SessionStore } from "../repositories/session-store";
import type { TwoFactorStatus, TwoFactorStore } from "../repositories/two-factor-store";
import type { RequestContext } from "./session";

export type TwoFactorDeps = {
  sessions: SessionStore;
  twoFactor: TwoFactorStore;
  repo: IdentityRepository;
  limiter: RateLimiter;
  /** The gap between new backup codes: one set per person every 30 seconds (109). */
  backupCodes: RateLimiter;
  /** Who may sign in with a password now (106); everyone when left out. */
  passwordPolicy?: () => Promise<"everyone" | "root_only">;
  /** Whether an identity provider is on (192: a provider's second step needs it still on). */
  providerEnabled?: (id: string) => Promise<boolean>;
  now?: () => Date;
};

const now = (deps: TwoFactorDeps) => (deps.now ?? (() => new Date()))();
const log = logger.child({ domain: "identity" });

/** Refusals every two-factor change can meet, besides its own. */
type Common =
  | { ok: false; error: "not_signed_in" | "no_password" }
  | { ok: false; error: "rate_limited"; retryAfterSeconds: number };

/**
 * A person's two-factor changes run one at a time, in this process (feature 105): starting,
 * confirming, new backup codes and turning off, from any tab or browser. So two never interleave
 * inside Better Auth's own reads and writes (a confirm racing a start could otherwise report "on"
 * with another secret stored), a double click does its work once and the second click sees the
 * result. Across processes (replicas, M17) this has to become shared: feature 111 lists it.
 */
const queues = new Map<string, Promise<unknown>>();
const oneAtATime = async <T>(key: string, work: () => Promise<T>): Promise<T> => {
  const before = queues.get(key) ?? Promise.resolve();
  const run = before.catch(() => {}).then(work);
  queues.set(key, run);
  try {
    return await run;
  } finally {
    if (queues.get(key) === run) queues.delete(key);
  }
};

/** The signed-in user who can change their own two-factor, and the session they're using. */
const signedIn = async (
  deps: TwoFactorDeps,
  context: RequestContext,
): Promise<{ user: CurrentUser; sessionId: string } | null> => {
  const session = await deps.sessions.currentSession(context.headers);
  const user = session ? await deps.repo.findActiveUser(session.userId) : null;
  if (!session || !user) return null;
  requirePermission(user, "account.manage_own");
  return { user, sessionId: session.sessionId };
};

/**
 * Runs a change as the signed-in user, in their queue. The session is read again inside it: a
 * change queued behind a confirm or a turn-off (which replace the session) finds it gone.
 */
const asSignedIn = async <T>(
  deps: TwoFactorDeps,
  context: RequestContext,
  work: (user: CurrentUser, sessionId: string) => Promise<T>,
): Promise<T | { ok: false; error: "not_signed_in" }> => {
  const first = await signedIn(deps, context);
  if (!first) return { ok: false, error: "not_signed_in" };
  return oneAtATime(first.user.id, async () => {
    const now = await signedIn(deps, context);
    if (!now) return { ok: false, error: "not_signed_in" } as const;
    return work(now.user, now.sessionId);
  });
};

/**
 * Wrong passwords and codes count against the sign-in limit (006), per email. The limit is checked
 * before every check is made, so once failures fill it even a right guess is refused (in a session,
 * Better Auth counts no failed codes of its own); only failures count, so ordinary use (a reload,
 * a typo, then the right code) never fills it.
 */
const keys = (user: CurrentUser) => loginRateLimitKeys(user.email, null);
const blocked = async (
  deps: TwoFactorDeps,
  user: CurrentUser,
): Promise<{ ok: false; error: "rate_limited"; retryAfterSeconds: number } | null> => {
  const decision = await deps.limiter.check(keys(user));
  return decision.allowed
    ? null
    : { ok: false, error: "rate_limited", retryAfterSeconds: decision.retryAfterSeconds };
};
/** Counts a wrong password or code, and gives back the refusal to answer with. */
const failed = async <T>(deps: TwoFactorDeps, user: CurrentUser, result: T): Promise<T> => {
  await deps.limiter.record(keys(user));
  return result;
};

const badPassword = (password: string) =>
  password.length === 0 || [...password].length > PASSWORD_MAX_LENGTH;

const hasPassword = async (deps: TwoFactorDeps, user: CurrentUser) =>
  Boolean((await deps.repo.findCredentialByEmail(user.email))?.passwordHash);

/** Where the signed-in person's two-factor stands, for `/account/security`. */
export const twoFactorStatus = async (
  deps: TwoFactorDeps,
  context: RequestContext,
): Promise<(TwoFactorStatus & { hasPassword: boolean }) | null> => {
  const signed = await signedIn(deps, context);
  if (!signed) return null;
  const { user } = signed;
  return { ...(await deps.twoFactor.status(user.id)), hasPassword: await hasPassword(deps, user) };
};

export type StartTwoFactorResult =
  | { ok: true; uri: string; qrSvg: string; backupCodes: string[] }
  | { ok: false; error: "wrong_password" | "already_on" | "another_tab" }
  | Common;

/**
 * Starts enrolling: checks the password and hands out a QR code (and its URI) and ten backup codes.
 * Nothing is active until `confirmTwoFactor`. Starting again in the same browser (session) before
 * confirming shows the same setup (a reload, a second tab, a double click: every page shown
 * works); another browser, or `startOver`, makes a new one, and pages showing the old one are told
 * it was replaced. A new setup whose secret isn't the one
 * stored when it ends (another server started one meanwhile) shows nothing: it would never verify.
 */
export const startTwoFactor = (
  deps: TwoFactorDeps,
  context: RequestContext,
  input: { password: string; startOver?: boolean },
): Promise<StartTwoFactorResult> =>
  asSignedIn(deps, context, async (user, sessionId): Promise<StartTwoFactorResult> => {
    if (!(await hasPassword(deps, user))) return { ok: false, error: "no_password" };
    if ((await deps.twoFactor.status(user.id)).enabled) return { ok: false, error: "already_on" };
    const refused = await blocked(deps, user);
    if (refused) return refused;
    if (
      badPassword(input.password) ||
      !(await deps.twoFactor.checkPassword(user.id, input.password))
    )
      return failed(deps, user, { ok: false, error: "wrong_password" } as const);
    // Started already in this browser and not confirmed: the same setup again, so every page
    // shown there works. Another browser gets a new one (owner, 2026-10-16): someone who has only
    // the password must never read a setup the person is about to confirm.
    if (!input.startOver && (await deps.twoFactor.setupSession(user.id)) === sessionId) {
      const pending = await deps.twoFactor.pending(context.headers, user.id, input.password);
      if (pending === "signed_out") return { ok: false, error: "not_signed_in" };
      if (pending)
        return {
          ok: true,
          uri: pending.uri,
          qrSvg: qrSvg(pending.uri),
          backupCodes: pending.backupCodes,
        };
    }
    const begun = await deps.twoFactor.begin(context.headers, input.password);
    if (!begun.ok)
      return begun.error === "signed_out"
        ? { ok: false, error: "not_signed_in" }
        : { ok: false, error: begun.error };
    if (!(await deps.twoFactor.holds(user.id, begun.enrolment.uri)))
      return { ok: false, error: "another_tab" };
    await deps.twoFactor.rememberSetupSession(user.id, sessionId);
    log.event("auth.two_factor_started", { userId: user.id });
    return {
      ok: true,
      uri: begun.enrolment.uri,
      qrSvg: qrSvg(begun.enrolment.uri),
      backupCodes: begun.enrolment.backupCodes,
    };
  });

export type ConfirmTwoFactorResult =
  | { ok: true; headers: Headers }
  | { ok: false; error: "wrong_code" | "already_on" | "replaced" }
  | Common;

/**
 * The first code from the authenticator app, for the enrolment this page showed (its `uri`): two
 * factor is on from here. Audited. An enrolment replaced since (started again in another tab, or
 * by a second click) is refused as `replaced`, not as a wrong code: its QR code can never verify.
 */
export const confirmTwoFactor = (
  deps: TwoFactorDeps,
  context: RequestContext,
  input: { code: string; uri: string },
): Promise<ConfirmTwoFactorResult> =>
  asSignedIn(deps, context, async (user): Promise<ConfirmTwoFactorResult> => {
    if ((await deps.twoFactor.status(user.id)).enabled) return { ok: false, error: "already_on" };
    if (!(await deps.twoFactor.holds(user.id, input.uri))) return { ok: false, error: "replaced" };
    const refused = await blocked(deps, user);
    if (refused) return refused;
    const code = input.code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(code))
      return failed(deps, user, { ok: false, error: "wrong_code" } as const);
    const headers = await deps.twoFactor.confirm(context.headers, code);
    if (headers === "signed_out") return { ok: false, error: "not_signed_in" };
    // Removed between the read-back and the check (turned off elsewhere): nothing to confirm.
    if (headers === "not_started") return { ok: false, error: "replaced" };
    if (headers === "wrong_code")
      return failed(deps, user, { ok: false, error: "wrong_code" } as const);
    // The enrolment's code is used: it can't sign in or turn it off within its window.
    await deps.twoFactor.spendCode(user.id, code);
    const at = now(deps);
    // The audit row and the notice to the account's own address (189), together.
    await deps.repo.transaction(async (repo) => {
      await repo.queueSecurityNotice(user.id, "two_factor_enabled", at);
      await repo.recordAudit(
        {
          actorId: user.id,
          action: "auth.two_factor_enabled",
          target: { type: "user", id: user.id },
          metadata: { method: "totp" },
          ipAddress: context.ip,
        },
        at,
      );
    });
    log.event("auth.two_factor_enabled", { userId: user.id });
    return { ok: true, headers };
  });

export type RegenerateBackupCodesResult =
  | { ok: true; backupCodes: string[] }
  | { ok: false; error: "wrong_password" | "not_enabled" | "just_made" }
  | Common;

/**
 * Ten new backup codes, shown once; the old ones stop working. Needs the password. Audited. A
 * second within 30 seconds is refused (`just_made`): a double click would otherwise show codes
 * the second click had already replaced. The 30 seconds are taken before the work, in the
 * database, so two clicks reaching two replicas still make one set (109), and given back when no
 * set was made.
 */
export const regenerateBackupCodes = (
  deps: TwoFactorDeps,
  context: RequestContext,
  input: { password: string },
): Promise<RegenerateBackupCodesResult> =>
  asSignedIn(deps, context, async (user): Promise<RegenerateBackupCodesResult> => {
    if (!(await deps.twoFactor.status(user.id)).enabled) return { ok: false, error: "not_enabled" };
    const gap = [backupCodesKey(user.id)];
    if (!(await deps.backupCodes.consume(gap)).allowed) return { ok: false, error: "just_made" };
    let made = false;
    try {
      const refused = await blocked(deps, user);
      if (refused) return refused;
      if (
        badPassword(input.password) ||
        !(await deps.twoFactor.checkPassword(user.id, input.password))
      )
        return await failed(deps, user, { ok: false, error: "wrong_password" } as const);
      const codes = await deps.twoFactor.regenerateBackupCodes(context.headers, input.password);
      if (codes === "signed_out") return { ok: false, error: "not_signed_in" };
      if (!codes) return await failed(deps, user, { ok: false, error: "wrong_password" } as const);
      made = true;
      const at = now(deps);
      // The audit row and the notice to the account's own address (189), together.
      await deps.repo.transaction(async (repo) => {
        await repo.queueSecurityNotice(user.id, "backup_codes_regenerated", at);
        await repo.recordAudit(
          {
            actorId: user.id,
            action: "auth.backup_codes_regenerated",
            target: { type: "user", id: user.id },
            metadata: { count: codes.length },
            ipAddress: context.ip,
          },
          at,
        );
      });
      return { ok: true, backupCodes: codes };
    } finally {
      // No set made (a refusal, or an error): the next try needn't wait.
      if (!made) await deps.backupCodes.release(gap);
    }
  });

export type TurnOffTwoFactorResult =
  | { ok: true; headers: Headers }
  | { ok: false; error: "wrong_password" | "wrong_code" | "used" | "not_enabled" }
  | Common;

/**
 * Turns two-factor off: the password, then a code from the app or a backup code (someone who lost
 * their phone but kept the codes can still turn it off). The record is deleted. Audited.
 */
export const turnOffTwoFactor = (
  deps: TwoFactorDeps,
  context: RequestContext,
  input: { password: string; code: string },
): Promise<TurnOffTwoFactorResult> =>
  asSignedIn(deps, context, async (user): Promise<TurnOffTwoFactorResult> => {
    if (!(await deps.twoFactor.status(user.id)).enabled) return { ok: false, error: "not_enabled" };
    const refused = await blocked(deps, user);
    if (refused) return refused;
    // The password first, so a wrong one never uses up a backup code.
    if (
      badPassword(input.password) ||
      !(await deps.twoFactor.checkPassword(user.id, input.password))
    )
      return failed(deps, user, { ok: false, error: "wrong_password" } as const);
    const code = input.code.trim();
    // A TOTP code already accepted (at sign-in, or when it was turned on) isn't taken again.
    if (/^\d{6}$/.test(code) && (await deps.twoFactor.codeUsed(user.id, code)))
      return failed(deps, user, { ok: false, error: "used" } as const);
    const right =
      code.length > 0 &&
      code.length <= 32 &&
      (await deps.twoFactor.checkCode(context.headers, code));
    if (right === "signed_out") return { ok: false, error: "not_signed_in" };
    if (!right) return failed(deps, user, { ok: false, error: "wrong_code" } as const);
    if (right === "totp" && !(await deps.twoFactor.spendCode(user.id, code)))
      return failed(deps, user, { ok: false, error: "used" } as const);
    const headers = await deps.twoFactor.disable(context.headers, input.password);
    if (headers === "signed_out") return { ok: false, error: "not_signed_in" };
    if (!headers) return failed(deps, user, { ok: false, error: "wrong_password" } as const);
    // Turned off: turning it on again gives new codes at once, so the gap goes too.
    await deps.backupCodes.release([backupCodesKey(user.id)]);
    const at = now(deps);
    // The audit row and the notice to the account's own address (189), together.
    await deps.repo.transaction(async (repo) => {
      await repo.queueSecurityNotice(user.id, "two_factor_disabled", at);
      await repo.recordAudit(
        {
          actorId: user.id,
          action: "auth.two_factor_disabled",
          target: { type: "user", id: user.id },
          ipAddress: context.ip,
        },
        at,
      );
    });
    log.event("auth.two_factor_disabled", { userId: user.id });
    return { ok: true, headers };
  });

export type CompleteTwoFactorResult =
  | { ok: true; headers: Headers }
  | {
      ok: false;
      error: "wrong_code" | "used" | "expired" | "too_many" | "locked" | "refused" | "unreadable";
    };

/**
 * The second step at sign-in (feature 105): a code from the app or a backup code, for the
 * request's challenge (the password was right). A right one creates the session, with Remember me
 * as chosen at the first step, and the sign-in is audited then. A TOTP code already accepted for
 * that person (another sign-in, turning it on or off) is refused within its window, before Better
 * Auth sees it, so the challenge stays usable. Better Auth counts the wrong ones: five void the
 * challenge, ten in a row lock the second step for 15 minutes. Each refusal is audited.
 */
export const completeTwoFactorSignIn = async (
  deps: TwoFactorDeps,
  context: RequestContext,
  input: { code: string; method: "totp" | "backup_code" },
): Promise<CompleteTwoFactorResult> => {
  const challenged = await deps.twoFactor.challengeUser(context.headers);
  // Opened by a social provider's sign-in (192): read now, as the session check uses its row up.
  const viaProvider = challenged ? await deps.twoFactor.challengeProvider(context.headers) : null;
  const refuse = async (
    error: Exclude<CompleteTwoFactorResult, { ok: true }>["error"],
  ): Promise<CompleteTwoFactorResult> => {
    log.event("auth.two_factor_failed", { reason: error });
    await deps.repo.recordAudit(
      {
        actorId: challenged,
        action: "auth.two_factor_failed",
        target: challenged ? { type: "user", id: challenged } : { type: "none" },
        metadata: { method: input.method, reason: error },
        ipAddress: context.ip,
      },
      now(deps),
    );
    return { ok: false, error };
  };
  // No valid, signed challenge at all: anyone can send that, so it's logged, not audited (it would
  // let anyone fill the audit log). A real challenge that ran out is audited below.
  if (!challenged) {
    log.event("auth.two_factor_failed", { reason: "expired" });
    return { ok: false, error: "expired" };
  }
  const totp = input.method === "totp";
  const code = totp ? input.code.replace(/\s+/g, "") : input.code.trim();
  // Not a code at all: it never reaches Better Auth and spends no attempt, so it's logged, not
  // audited (an endless stream of junk would otherwise fill the audit log).
  if (totp ? !/^\d{6}$/.test(code) : code.length === 0 || code.length > 32) {
    log.event("auth.two_factor_failed", { reason: "wrong_code" });
    return { ok: false, error: "wrong_code" };
  }
  // The second step of a password sign-in: under Root only (106), a challenge someone else got
  // before the switch can't finish (refused like a disabled account, before any session). A
  // provider's (192) isn't a password sign-in, so the policy doesn't apply.
  // Root turned the provider off since its first step (192): refused, as the policy refuses a
  // password challenge from before a switch.
  if (viaProvider && deps.providerEnabled && !(await deps.providerEnabled(viaProvider)))
    return refuse("refused");
  if (!viaProvider && (await deps.passwordPolicy?.()) === "root_only") {
    const user = await deps.repo.findUser(challenged);
    if (user?.role !== "root") return refuse("refused");
  }
  return oneAtATime(challenged, async () => {
    if (totp && (await deps.twoFactor.codeUsed(challenged, code))) return refuse("used");
    const result = await deps.twoFactor.verifyChallenge(context.headers, code, input.method);
    if (!result.ok) return refuse(result.error);
    // Two sign-ins with one code at once: the second to record it gives its session back.
    if (totp && !(await deps.twoFactor.spendCode(result.userId, code))) {
      await deps.twoFactor.endSession(result.sessionId);
      return refuse("used");
    }
    await deps.repo.recordAudit(
      {
        actorId: result.userId,
        action: "auth.signed_in",
        target: { type: "session", id: result.sessionId },
        metadata: {
          remember: result.remember,
          twoFactor: input.method,
          ...(viaProvider ? { via: "sso", provider: viaProvider } : {}),
        },
        ipAddress: context.ip,
      },
      now(deps),
    );
    // As a provider's sign-in without two-factor records it (106).
    if (viaProvider)
      await deps.repo.recordAudit(
        {
          actorId: result.userId,
          action: "auth.sso_signed_in",
          target: { type: "user", id: result.userId },
          metadata: { provider: viaProvider },
          ipAddress: context.ip,
        },
        now(deps),
      );
    log.event("auth.signed_in", { userId: result.userId });
    return { ok: true, headers: result.headers };
  });
};

/**
 * Whether the signed-in person must enrol before using the app (105): covered by root's
 * requirement and without two-factor on. Read on every page and server action, so it stops early:
 * nothing to read under `optional`, and no session means no one to hold.
 */
export const mustEnrol = async (
  deps: TwoFactorDeps,
  context: RequestContext,
  requirement: TwoFactorRequirement,
): Promise<boolean> => {
  if (requirement === "optional") return false;
  const signed = await signedIn(deps, context);
  if (!signed) return false;
  const { user } = signed;
  if (!coveredBy(requirement, user, await hasPassword(deps, user))) return false;
  return !(await deps.twoFactor.enabled(user.id));
};

/** How many people each requirement covers, and how many haven't enrolled: root only. */
export const twoFactorCoverage = async (
  deps: TwoFactorDeps,
  context: RequestContext,
): Promise<TwoFactorCoverage> => {
  const signed = await signedIn(deps, context);
  requirePermission(signed?.user ?? null, "settings.manage");
  return coverageOf(await deps.repo.twoFactorCoverageRows());
};

export type ReauthenticateResult =
  | { ok: true; user: CurrentUser; sessionId: string }
  | { ok: false; error: "wrong_password" | "wrong_code" | "used" | "no_password" }
  | Common;

/**
 * Proves again it's the account's owner before a change to how it signs in (192: linking a
 * provider): the password, then, with two-factor on, a code from the app or a backup code, by the
 * same rules and limit as turning two-factor off. A right TOTP code is used up; a right backup code
 * too. `no_password` for an account without one: it re-authenticates through a linked provider.
 */
export const reauthenticate = (
  deps: TwoFactorDeps,
  context: RequestContext,
  input: { password: string; code: string },
): Promise<ReauthenticateResult> =>
  asSignedIn(deps, context, async (user, sessionId): Promise<ReauthenticateResult> => {
    if (!(await hasPassword(deps, user))) return { ok: false, error: "no_password" };
    const refused = await blocked(deps, user);
    if (refused) return refused;
    if (
      badPassword(input.password) ||
      !(await deps.twoFactor.checkPassword(user.id, input.password))
    )
      return failed(deps, user, { ok: false, error: "wrong_password" } as const);
    if ((await deps.twoFactor.status(user.id)).enabled) {
      const code = input.code.trim();
      if (/^\d{6}$/.test(code) && (await deps.twoFactor.codeUsed(user.id, code)))
        return failed(deps, user, { ok: false, error: "used" } as const);
      const right =
        code.length > 0 &&
        code.length <= 32 &&
        (await deps.twoFactor.checkCode(context.headers, code));
      if (right === "signed_out") return { ok: false, error: "not_signed_in" };
      if (!right) return failed(deps, user, { ok: false, error: "wrong_code" } as const);
      if (right === "totp" && !(await deps.twoFactor.spendCode(user.id, code)))
        return failed(deps, user, { ok: false, error: "used" } as const);
    }
    return { ok: true, user, sessionId };
  });
