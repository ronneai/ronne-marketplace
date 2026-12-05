import { logger } from "../../../log";
import type { RateLimiter } from "../../../rate-limit/rate-limiter";
import { PasswordChangedError, TokenNameTakenError } from "../exceptions/errors";
import { MAX_ACTIVE_TOKENS, TOKEN_NAME_MAX_LENGTH } from "../models/access-token";
import { loginRateLimitKeys } from "../models/login-rate-limiter";
import { PASSWORD_MAX_LENGTH } from "../models/password";
import type { PasswordHasher } from "../models/password-hasher";
import { normalizeEmail } from "../models/user";
import type { IdentityRepository } from "../repositories/identity-repository";
import type { TokenVia } from "../repositories/token-repository";
import { createToken, type NewToken, type TokenDeps } from "./access-tokens";
import type { SignInPasswordCheck } from "./breached-sign-in";

/**
 * `rmk login` (feature 009): an email and password in exchange for a 90-day token (or root's
 * longest lifetime when that's shorter, 162). It checks the
 * password directly, with the same hasher Better Auth uses, so no web session is created. It shares
 * the sign-in limit (006), and every failure gives the same answer, but for an account with
 * two-factor, which gets `two_factor_required` once the password is right (105).
 */
export type ExchangeDeps = {
  identity: IdentityRepository;
  tokens: TokenDeps;
  hasher: PasswordHasher;
  limiter: RateLimiter;
  /** Who may sign in with a password now (106); everyone when left out. */
  passwordPolicy?: () => Promise<"everyone" | "root_only">;
  /**
   * The blocklist at sign-in (196), after a right password: a listed one holds the account, so the
   * token it gets is refused (403 `password_change_required`, 128) until it's replaced on the web.
   */
  signInCheck?: SignInPasswordCheck;
  now?: () => Date;
};

export type ExchangeResult =
  | { ok: true; token: NewToken }
  | { ok: false; error: "invalid_credentials" }
  /** The password is right, but the account uses two-factor: no token from a password (105). */
  | { ok: false; error: "two_factor_required" }
  /** The password is right, but only root may use a password here (106): sign in with the provider. */
  | { ok: false; error: "password_sign_in_disabled" }
  /** The password is right, but a root hasn't approved the account yet (190). */
  | { ok: false; error: "approval_pending" }
  | { ok: false; error: "rate_limited"; retryAfterSeconds: number };

// Checked against when the email is unknown, so the response takes as long as for a real account.
let dummyHash: Promise<string> | undefined;
const timingDummy = (hasher: PasswordHasher) => {
  dummyHash ??= hasher.hash("a password that no account has");
  return dummyHash;
};

/** `rmk/0.1.0 (laptop)` → `rmk on laptop`; anything else → `rmk`. 022 sends this User-Agent. */
export const tokenNameFromUserAgent = (userAgent: string | null): string => {
  const host = /^rmk\/\S+ \(([^;)]+)/.exec(userAgent ?? "")?.[1]?.trim();
  return host ? [...`rmk on ${host}`].slice(0, TOKEN_NAME_MAX_LENGTH).join("") : "rmk";
};

/**
 * `rmk on laptop`, then `rmk on laptop (2)` and so on, so logging in again never fails on the name.
 * A 90-day token, as `rmk login` and the device flow (107) make, or root's longest lifetime for this
 * person when that's shorter (162).
 */
export const createWithFreeName = async (
  deps: TokenDeps,
  user: Parameters<typeof createToken>[1]["user"],
  ip: string | null,
  base: string,
  via: TokenVia = "cli",
  /** The stored hash the exchange's password check matched (200). */
  passwordHash?: string,
): Promise<NewToken> => {
  for (let n = 1; n <= MAX_ACTIVE_TOKENS + 1; n++) {
    const suffix = n === 1 ? "" : ` (${n})`;
    // Cut by code points, so a suffix never splits an emoji's surrogate pair.
    const name = `${[...base].slice(0, TOKEN_NAME_MAX_LENGTH - suffix.length).join("")}${suffix}`;
    try {
      return await createToken(
        deps,
        { user, ip },
        {
          name,
          via,
          ...(passwordHash === undefined ? {} : { passwordHash }),
        },
      );
    } catch (error) {
      if (!(error instanceof TokenNameTakenError)) throw error;
    }
  }
  // Unreachable: with at most 50 active tokens, one of 51 names is free.
  throw new TokenNameTakenError(base);
};

const log = logger.child({ domain: "identity" });

export const exchangePasswordForToken = async (
  deps: ExchangeDeps,
  input: { email: unknown; password: unknown; name?: unknown },
  context: { ip: string | null; userAgent: string | null },
): Promise<ExchangeResult> => {
  const at = (deps.now ?? (() => new Date()))();
  const typedEmail = typeof input.email === "string" ? input.email : "";
  const failed = async (
    reason:
      | "invalid"
      | "disabled"
      | "rate_limited"
      | "two_factor_required"
      | "approval_pending"
      | "password_sign_in_disabled",
  ) => {
    if (reason === "rate_limited") log.event("auth.rate_limited", { limit: "token_exchange" });
    else log.event("auth.sign_in_failed", { reason, via: "cli" });
    await deps.identity.recordAudit(
      {
        actorId: null,
        action: "auth.sign_in_failed",
        target: { type: "none" },
        metadata: { email: typedEmail.trim().toLowerCase().slice(0, 255), reason, via: "cli" },
        ipAddress: context.ip,
      },
      at,
    );
  };
  const invalid = async (reason: "invalid" | "disabled"): Promise<ExchangeResult> => {
    await failed(reason);
    return { ok: false, error: "invalid_credentials" };
  };

  const password = typeof input.password === "string" ? input.password : "";
  let email: string;
  try {
    email = normalizeEmail(typedEmail);
  } catch {
    return invalid("invalid");
  }
  if (password.length === 0 || [...password].length > PASSWORD_MAX_LENGTH)
    return invalid("invalid");

  const decision = await deps.limiter.consume(loginRateLimitKeys(email, context.ip));
  if (!decision.allowed) {
    await failed("rate_limited");
    return { ok: false, error: "rate_limited", retryAfterSeconds: decision.retryAfterSeconds };
  }

  const found = await deps.identity.findCredentialByEmail(email);
  const matches = await deps.hasher.verify(
    found?.passwordHash ?? (await timingDummy(deps.hasher)),
    password,
  );
  if (!found?.passwordHash || !matches) return invalid("invalid");
  // An erased account (103) has no password row, so it never gets here; the row says so anyway.
  if (found.disabledAt || found.erasedAt) return invalid("disabled");
  // Only after the right password: it tells nothing to someone guessing (190).
  if (found.approvalPending) {
    await failed("approval_pending");
    return { ok: false, error: "approval_pending" };
  }
  // Only after the right password, like two-factor's answer: it tells nothing without it.
  if ((await deps.passwordPolicy?.()) === "root_only" && found.user.role !== "root") {
    await failed("password_sign_in_disabled");
    return { ok: false, error: "password_sign_in_disabled" };
  }
  // The same check as web sign-in (196), before two-factor's answer, as there.
  if (deps.signInCheck) await deps.signInCheck(found.user, password, context.ip);
  // Only after the right password, so it tells nothing to someone without it (105). A web sign-in
  // asks this account for a code; a password alone mustn't make a token.
  if (found.twoFactor) {
    await failed("two_factor_required");
    return { ok: false, error: "two_factor_required" };
  }

  const requested = typeof input.name === "string" ? input.name.trim() : "";
  const base = requested || tokenNameFromUserAgent(context.userAgent);
  // Made only while the password just checked is still the account's (200): a reset or a change
  // landing since is a wrong password.
  let token: NewToken;
  try {
    token = await createWithFreeName(
      deps.tokens,
      found.user,
      context.ip,
      base,
      "cli",
      found.passwordHash,
    );
  } catch (error) {
    if (error instanceof PasswordChangedError) return invalid("invalid");
    throw error;
  }
  log.event("token.exchanged", { userId: found.user.id });
  return { ok: true, token };
};
