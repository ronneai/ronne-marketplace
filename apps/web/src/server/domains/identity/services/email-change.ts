import { newId } from "../../../db/ids";
import { isUniqueViolation } from "../../../db/locks";
import { logger } from "../../../log";
import type { RateLimiter, RateLimitStore } from "../../../rate-limit/rate-limiter";
import type { AccountRules } from "../../settings/models/account-rules";
import type { SignUpPolicy } from "../../settings/models/sign-up-policy";
import {
  EMAIL_CHANGE_PURPOSE,
  emailAllowedFor,
  maskEmail,
  type WayInRules,
} from "../models/email-change";
import { reserveEmailCodeSend } from "../models/email-code";
import type { IdentityProvider } from "../models/identity-provider";
import { loginRateLimitKeys } from "../models/login-rate-limiter";
import { PASSWORD_MAX_LENGTH } from "../models/password";
import { requirePermission } from "../models/permissions";
import type { CurrentUser } from "../models/user";
import type { EmailChangeRepository, EmailOwner } from "../repositories/email-change-repository";
import type { SessionStore } from "../repositories/session-store";
import type { TwoFactorStore } from "../repositories/two-factor-store";
import type { RequestContext } from "./session";
import { signUpEmail } from "./sign-up";

/** What the email change reads of the instance, each time (197). */
export type EmailChangeSettings = {
  /** 189's email is set up and its last test or send worked: else, ask a root. */
  mailWorking: boolean;
  /** 190's code lifetime, shared by every email code. */
  codeMinutes: number;
  /** 191's block list, and the throwaway setting. */
  rules: Pick<AccountRules, "blockedDomains" | "damaged" | "blockThrowaway">;
  /** 190's sign-up domains, for accounts made by signing up. */
  signUp: Pick<SignUpPolicy, "domains" | "blockThrowaway">;
};

export type EmailChangeDeps = {
  sessions: Pick<SessionStore, "currentSession">;
  repo: EmailChangeRepository;
  twoFactor: Pick<TwoFactorStore, "enabled" | "checkPassword" | "checkCodeOf">;
  /** The sign-in's limit (006, 109): wrong passwords and codes count in it. */
  limiter: RateLimiter;
  /** 109's database-backed limits, for the code's sends (190). */
  limits: RateLimitStore;
  authSecret: string;
  /** Read at every step, before any transaction, so a change by root counts at once. */
  settings: () => Promise<EmailChangeSettings>;
  /** The identity provider that made an account (`provider:<id>`), or null when it's gone. */
  provider: (id: string) => Promise<Pick<IdentityProvider, "domains" | "anyDomain"> | null>;
  now?: () => Date;
};

const clock = (deps: EmailChangeDeps) => (deps.now ?? (() => new Date()))();
const log = logger.child({ domain: "identity" });

/** Refusals both steps can meet. */
type Common =
  | { ok: false; error: "not_signed_in" | "no_email" }
  | { ok: false; error: "provider_owned"; owner: EmailOwner };

export type RequestEmailChangeResult =
  /** The code page, whether the address is free or taken: the same answer. */
  | { ok: true; email: string; expiresAt: Date }
  | Common
  | {
      ok: false;
      error:
        | "no_password"
        | "invalid_email"
        | "same_email"
        | "domain_not_allowed"
        | "wrong_password"
        | "code_required"
        | "wrong_code"
        | "used"
        | "locked"
        | "unreadable"
        | "hourly"
        /** Too many wrong codes for the new address in a day (209): codes to it wait a day. */
        | "paused";
    }
  | { ok: false; error: "rate_limited" | "wait"; retryAfterSeconds: number };

export type ConfirmEmailChangeResult =
  | { ok: true; email: string }
  | Common
  | {
      ok: false;
      error:
        | "no_change"
        | "expired"
        | "spent"
        | "used"
        | "taken"
        | "domain_not_allowed"
        /** Too many wrong codes for the new address in a day (209). */
        | "paused";
    }
  | { ok: false; error: "wrong_code"; attemptsLeft: number };

/** The signed-in person who may change their own email, and the session they're using. */
const signedIn = async (deps: EmailChangeDeps, context: RequestContext) => {
  const session = await deps.sessions.currentSession(context.headers);
  const user = session ? await deps.repo.identity.findActiveUser(session.userId) : null;
  if (!session || !user) return null;
  requirePermission(user, "account.manage_own");
  return { user, sessionId: session.sessionId };
};

const failed = async (
  deps: EmailChangeDeps,
  context: RequestContext,
  user: CurrentUser,
  reason: string,
) => {
  log.event("user.email_change_failed", { userId: user.id, reason });
  await deps.repo.identity.recordAudit(
    {
      actorId: user.id,
      action: "user.email_change_failed",
      target: { type: "user", id: user.id },
      metadata: { reason },
      ipAddress: context.ip,
    },
    clock(deps),
  );
};

/** The rules of the way in that made the account (191), read before any transaction. */
const wayInFor = async (deps: EmailChangeDeps, userId: string, settings: EmailChangeSettings) => {
  const via = await deps.repo.createdVia(userId);
  const provider = via.startsWith("provider:")
    ? await deps.provider(via.slice("provider:".length))
    : null;
  const wayIn: WayInRules = { rules: settings.rules, signUp: settings.signUp, provider };
  return { via, wayIn };
};

/** The person's own address, compared as stored (lowercased by 106's rules). */
const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * A person asks to move their account to another address (197). The session alone isn't enough:
 * the password again, and the two-factor code when it's on (OWASP's re-authentication; wrong ones
 * count in the sign-in's limit and are audited). The new address must be one the account may have
 * (106's ASCII rules, 191's block list and the allowed domains of the way in that made it). Then a
 * code goes to it (190's rules), replacing any open change. An address another account has gets
 * the same answer: that address is told someone tried, and no code goes anywhere, so the page
 * can't tell who has an account.
 */
export const requestEmailChange = async (
  deps: EmailChangeDeps,
  context: RequestContext,
  input: { email: unknown; password: unknown; code: unknown },
): Promise<RequestEmailChangeResult> => {
  const me = await signedIn(deps, context);
  if (!me) return { ok: false, error: "not_signed_in" };
  const { user } = me;
  const settings = await deps.settings();
  if (!settings.mailWorking) return { ok: false, error: "no_email" };
  const owner = await deps.repo.emailOwner(user.id);
  if (owner) return { ok: false, error: "provider_owned", owner };
  if (!(await deps.repo.hasPassword(user.id))) return { ok: false, error: "no_password" };

  const typed = typeof input.email === "string" ? input.email.slice(0, 1024) : "";
  const email = signUpEmail(typed);
  if (!email) return { ok: false, error: "invalid_email" };
  if (sameAddress(email, user.email)) return { ok: false, error: "same_email" };

  // The password and the code, as turning off two-factor checks them (105).
  const keys = loginRateLimitKeys(user.email, null);
  const limit = await deps.limiter.check(keys);
  if (!limit.allowed)
    return { ok: false, error: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };
  const wrong = async <E extends RequestEmailChangeResult>(result: E, reason: string) => {
    await deps.limiter.record(keys);
    await failed(deps, context, user, reason);
    return result;
  };
  const password = typeof input.password === "string" ? input.password : "";
  // The password as stored now: the change is proven with this one, and with no other (200).
  const proven = await deps.repo.passwordHash(user.id);
  if (
    password.length === 0 ||
    [...password].length > PASSWORD_MAX_LENGTH ||
    !(await deps.twoFactor.checkPassword(user.id, password))
  )
    return wrong({ ok: false, error: "wrong_password" } as const, "wrong_password");
  if (await deps.twoFactor.enabled(user.id)) {
    const code = typeof input.code === "string" ? input.code.trim().slice(0, 32) : "";
    if (code === "") return { ok: false, error: "code_required" };
    // A TOTP code already taken, ten wrong in a row, or a right one (spent here): 105's own count.
    const right = await deps.twoFactor.checkCodeOf(user.id, code);
    if (right === "used") return wrong({ ok: false, error: "used" } as const, "used");
    if (right === "locked") return wrong({ ok: false, error: "locked" } as const, "locked");
    if (right === "unreadable") return { ok: false, error: "unreadable" };
    if (!right) return wrong({ ok: false, error: "wrong_code" } as const, "wrong_code");
  }

  const { via, wayIn } = await wayInFor(deps, user.id, settings);
  const allowed = emailAllowedFor(via, email, wayIn);
  if (allowed !== "ok") {
    await failed(deps, context, user, allowed);
    // Blocked or not allowed: the person hears the same for both, as at sign-up (191).
    return { ok: false, error: "domain_not_allowed" };
  }

  const at = clock(deps);
  // 20 wrong codes for the address in a day pause codes to it for a day (209): none is sent.
  if (await deps.repo.pauses.pausedUntil(email, at)) {
    await failed(deps, context, user, "paused");
    return { ok: false, error: "paused" };
  }
  // One send a minute per account, 3 an hour per address (190), counted before the transaction.
  const send = await reserveEmailCodeSend(
    deps.limits,
    deps.authSecret,
    { purpose: EMAIL_CHANGE_PURPOSE, subjectId: `user:${user.id}`, email },
    at,
  );
  if (!send.ok)
    return send.reason === "wait"
      ? { ok: false, error: "wait", retryAfterSeconds: send.seconds }
      : { ok: false, error: "hourly" };

  const outcome = await deps.repo.transaction(async (repo): Promise<RequestEmailChangeResult> => {
    await repo.lockUser(user.id);
    // Changed since it was checked (a reset, another tab): the change isn't proven any more.
    if ((await repo.passwordHash(user.id)) !== proven)
      return { ok: false, error: "wrong_password" } as const;
    const existing = await repo.findAccount(email);
    const id = newId();
    // Every change gets a code and a row, emailed only to a free address, so the code page
    // behaves the same either way. A new request replaces the open change and ends its code.
    const issued = await repo.issueCode({
      purpose: EMAIL_CHANGE_PURPOSE,
      subjectId: id,
      email,
      minutes: settings.codeMinutes,
      now: at,
    });
    if (!issued.ok) return { ok: false, error: "hourly" } as const;
    await repo.replaceChange(
      user.id,
      { id, newEmail: email, createdAt: at, expiresAt: issued.expiresAt },
      at,
    );
    const minutes = Math.round((issued.expiresAt.getTime() - at.getTime()) / 60_000);
    if (!existing)
      await repo.queueMail(
        {
          userId: user.id,
          // Nobody's row: a taken address leaves the requester no row either, so their data
          // download can't tell the two apart. It goes within the code's lifetime, then is purged.
          owner: null,
          to: email,
          template: "email_change_code",
          values: { code: issued.code, minutes },
          expiresAt: issued.expiresAt,
        },
        at,
      );
    // Taken: that address is told, in its own account's language, and the row is that account's
    // (its data download lists it). An address the database only calls equal to another
    // (MySQL's accent-blind comparison) isn't that account's: nothing goes.
    else if (existing.email === email && existing.id !== user.id)
      await repo.queueMail(
        { userId: existing.id, to: existing.email, template: "email_change_taken", values: {} },
        at,
      );
    await repo.identity.recordAudit(
      {
        actorId: user.id,
        action: "user.email_change_requested",
        target: { type: "user", id: user.id },
        ipAddress: context.ip,
      },
      at,
    );
    return { ok: true, email, expiresAt: issued.expiresAt } as const;
  });
  if (outcome.ok) log.event("user.email_change_requested", { userId: user.id });
  return outcome;
};

/**
 * The code from the new address is typed (197): the change happens, if everything still holds.
 * The block list and the allowed domains are checked again, then in one transaction: the account's
 * row held, the address still free (exactly: MySQL and MariaDB compare accents loosely), the
 * notice to the old address, the new address written, the confirmation to it, the other sessions
 * ended (this one stays), 194's reset flows and the codes to the old address ended, audited.
 */
export const confirmEmailChange = async (
  deps: EmailChangeDeps,
  context: RequestContext,
  input: { code: unknown },
): Promise<ConfirmEmailChangeResult> => {
  const me = await signedIn(deps, context);
  if (!me) return { ok: false, error: "not_signed_in" };
  const { user, sessionId } = me;
  const settings = await deps.settings();
  const owner = await deps.repo.emailOwner(user.id);
  if (owner) return { ok: false, error: "provider_owned", owner };
  const change = await deps.repo.openChange(user.id);
  if (!change) return { ok: false, error: "no_change" };
  const at = clock(deps);

  const typed = typeof input.code === "string" ? input.code.slice(0, 64) : "";
  // Counted as wrong before the code is checked, under the address's lock, and taken back unless
  // it was wrong (209): guesses at once can't pass the 20th.
  const claimed = await deps.repo.pauses.claim(change.newEmail, at);
  if (!claimed.ok) {
    await failed(deps, context, user, "code_paused");
    return { ok: false, error: "paused" };
  }
  let check: Awaited<ReturnType<EmailChangeDeps["repo"]["verifyCode"]>>;
  try {
    check = await deps.repo.verifyCode({
      purpose: EMAIL_CHANGE_PURPOSE,
      subjectId: change.id,
      typed,
      now: at,
    });
  } catch (error) {
    await deps.repo.pauses.release(claimed.guess, at);
    throw error;
  }
  if (check.result !== "wrong") await deps.repo.pauses.release(claimed.guess, at);
  if (check.result !== "ok") {
    await failed(deps, context, user, `code_${check.result}`);
    if (check.result === "wrong")
      return { ok: false, error: "wrong_code", attemptsLeft: check.attemptsLeft };
    return {
      ok: false,
      error:
        check.result === "none" ? "no_change" : check.result === "used" ? "used" : check.result,
    };
  }

  // The rules again (191): a domain blocked meanwhile is refused now.
  const { via, wayIn } = await wayInFor(deps, user.id, settings);
  const allowed = emailAllowedFor(via, change.newEmail, wayIn);
  if (allowed !== "ok") {
    await deps.repo.endChange(user.id, at);
    await failed(deps, context, user, allowed);
    return { ok: false, error: "domain_not_allowed" };
  }

  let outcome: ConfirmEmailChangeResult | { ok: false; error: "taken_now" };
  try {
    outcome = await deps.repo.transaction(async (repo) => {
      await repo.lockUser(user.id);
      const old = await repo.currentEmail(user.id);
      if (!old) return { ok: false, error: "not_signed_in" } as const;
      // Replaced or ended while the code was checked: this code's change is gone.
      if ((await repo.openChange(user.id))?.id !== change.id)
        return { ok: false, error: "expired" } as const;
      const existing = await repo.findAccount(change.newEmail);
      if (existing && existing.id !== user.id) return { ok: false, error: "taken_now" } as const;
      // The notice first, to the old address, and the confirmation to the new one.
      const notified = await repo.queueMail(
        {
          userId: user.id,
          to: old,
          template: "email_changed",
          values: { address: maskEmail(change.newEmail), by: "self" },
        },
        at,
      );
      await repo.setEmail(user.id, change.newEmail, true, at);
      const confirmed = await repo.queueMail(
        {
          userId: user.id,
          to: change.newEmail,
          template: "email_change_confirmed",
          values: { by: "self" },
        },
        at,
      );
      await repo.endChange(user.id, at);
      const sessionsEnded = await repo.endSessions(user.id, sessionId);
      await repo.endResetFlows(user.id, old, at);
      await repo.identity.recordAudit(
        {
          actorId: user.id,
          action: "user.email_changed",
          target: { type: "user", id: user.id },
          metadata: {
            by: "self",
            from: old,
            to: change.newEmail,
            // Each address on its own: the old one's notice is the one a takeover is found by.
            oldNotice: settings.mailWorking && notified ? "sent" : "not_sent",
            newNotice: settings.mailWorking && confirmed ? "sent" : "not_sent",
            otherSessionsEnded: sessionsEnded,
          },
          ipAddress: context.ip,
        },
        at,
      );
      return { ok: true, email: change.newEmail } as const;
    });
  } catch (error) {
    // Two changes to one address at once: the unique index lets one through.
    if (!isUniqueViolation(error)) throw error;
    outcome = { ok: false, error: "taken_now" };
  }
  if (outcome.ok) {
    log.event("user.email_changed", { userId: user.id, by: "self" });
    return outcome;
  }
  if (outcome.error === "taken_now") {
    // By now the person has proven they read that inbox: saying so leaks nothing.
    await deps.repo.endChange(user.id, at);
    await failed(deps, context, user, "taken");
    return { ok: false, error: "taken" };
  }
  return outcome;
};

/** What Account › Email shows (197): the address, what stands in the way, and an open change. */
export type EmailChangeStatus = {
  email: string;
  /** An identity provider owns the email: change it there. */
  owner: EmailOwner | null;
  /** 189's email works: else, ask a root. */
  mailWorking: boolean;
  /** The account has a password to prove the change with (192: set one first). */
  hasPassword: boolean;
  /** Two-factor is on: the form asks its code too. */
  twoFactor: boolean;
  /** The code page's change, while its code still works. */
  open: { newEmail: string; expiresAt: Date } | null;
};

/** Where the signed-in person's email change stands, or null when nobody is signed in. */
export const emailChangeStatus = async (
  deps: EmailChangeDeps,
  context: RequestContext,
): Promise<EmailChangeStatus | null> => {
  const me = await signedIn(deps, context);
  if (!me) return null;
  const { user } = me;
  const settings = await deps.settings();
  const change = await deps.repo.openChange(user.id);
  const at = clock(deps);
  return {
    email: user.email,
    owner: await deps.repo.emailOwner(user.id),
    mailWorking: settings.mailWorking,
    hasPassword: await deps.repo.hasPassword(user.id),
    twoFactor: await deps.twoFactor.enabled(user.id),
    open:
      change && change.expiresAt.getTime() > at.getTime()
        ? { newEmail: change.newEmail, expiresAt: change.expiresAt }
        : null,
  };
};

/** *Start again* on the code page: the open change and its code end (197). */
export const cancelEmailChange = async (
  deps: EmailChangeDeps,
  context: RequestContext,
): Promise<{ ok: true } | { ok: false; error: "not_signed_in" }> => {
  const me = await signedIn(deps, context);
  if (!me) return { ok: false, error: "not_signed_in" };
  await deps.repo.endChange(me.user.id, clock(deps));
  return { ok: true };
};
