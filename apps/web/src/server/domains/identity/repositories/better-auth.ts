import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import type { Db } from "../../../db/create-db";
import { fromDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import type { DatabaseDialect } from "../../../db/url";
import { authSchema, twoFactorSchema } from "../models/auth-schema";
import { hashFingerprint, sameFingerprint } from "../models/hash-fingerprint";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../models/password";
import type { PasswordHasher } from "../models/password-hasher";
import { COOKIE_PREFIX } from "../models/session-cookie";
import { argon2PasswordHasher } from "./argon2-password-hasher";
import { changePasswordPlugin } from "./better-auth-change-password";
import { betterAuthLogger } from "./better-auth-logger";
import { PENDING_PROVIDER_PREFIX, ssoSessionPlugin } from "./better-auth-sso-session";
import { kyselyIdentityRepository } from "./kysely-identity-repository";
import {
  checkedAPassword,
  checkedPassword,
  knownPasswords,
  recordPasswordCheck,
  recordPasswordWrite,
  runWithPasswordChecks,
} from "./password-checks";
import { keepSession } from "./session-password-guard";

const DAY = 60 * 60 * 24;

/** "Remember me": the session lasts 30 days. Without it, a browser-session cookie (and one day at most). */
export const SESSION_EXPIRES_IN = 30 * DAY;
/** A session in use is extended at most once a day. */
export const SESSION_UPDATE_AGE = DAY;

/**
 * Whether a session may ever be extended (#337), from its own row: Better Auth makes one without
 * "Remember me" (a provider's always, 106 and 192) for a day, and one with it for 30 days. A day
 * (and a minute for the time between its two dates) or less is never extended, whatever the
 * request's cookies say: Better Auth goes by its `dont_remember` cookie, which the browser can drop.
 * A session made to replace another keeps that one's expiry, so it's never extended either when
 * that one wasn't, and one replacing a session in use (refreshed every day) is.
 */
export const mayExtendSession = (session: { createdAt: Date; expiresAt: Date }): boolean =>
  session.expiresAt.getTime() - session.createdAt.getTime() > (DAY + 60) * 1000;

/** Requests that always check a password before they create a session (200). */
const PASSWORD_PATHS: ReadonlySet<string> = new Set([
  "/sign-in/email",
  "/change-password",
  "/ronne/change-password",
  "/two-factor/enable",
  "/two-factor/disable",
]);

/** Change password's routes: Ronne's (200), and Better Auth's own, which nothing calls. */
const CHANGE_PASSWORD_PATHS: ReadonlySet<string> = new Set([
  "/change-password",
  "/ronne/change-password",
]);

/** Two-factor's cookie, holding its pending sign-in's identifier (Better Auth's name). */
const TWO_FACTOR_COOKIE = "two_factor";
/** The row beside a pending two-factor sign-in that keeps its first step's password (200). */
const PENDING_PASSWORD_PREFIX = "2fa-password-";
/** Better Auth's pending two-factor sign-in, not its attempts counter or Ronne's rows. */
const isTwoFactorChallenge = (identifier: string) =>
  identifier.startsWith("2fa-") &&
  !identifier.startsWith("2fa-attempts-") &&
  !identifier.startsWith(PENDING_PASSWORD_PREFIX) &&
  !identifier.startsWith(PENDING_PROVIDER_PREFIX);

/** A refusal that looks exactly like a wrong password: the same 401 and code. */
const invalidCredentials = () =>
  new APIError("UNAUTHORIZED", {
    message: "Invalid email or password",
    code: "INVALID_EMAIL_OR_PASSWORD",
  });

/**
 * How a session the check refused fails (200), as what it lost to would make it fail: a sign-in
 * as a wrong password; Change password as a wrong current password when the password changed;
 * anything else made while signed in (Change password whose session ended, turning two-factor on
 * or off) as a session that has ended, a 401 with no code of
 * Better Auth's `INVALID_*` refusals, which the two-factor store reads as signed out.
 */
const refusedSession = (path: string | null, signedIn: boolean, lost: "password" | "session") => {
  if (!signedIn) return invalidCredentials();
  if (path && CHANGE_PASSWORD_PATHS.has(path) && lost === "password")
    return new APIError("BAD_REQUEST", { message: "Invalid password", code: "INVALID_PASSWORD" });
  return new APIError("UNAUTHORIZED", { message: "Session ended", code: "SESSION_ENDED" });
};

/** The name authenticator apps show beside a Ronne code (feature 105). */
export const TWO_FACTOR_ISSUER = "Ronne AI Marketplace";

/**
 * The only Better Auth endpoints served over HTTP, at /api/auth/*. Signing in, changing the
 * password and signing out go through identity's actions (server actions), where Ronne's own rate
 * limit applies; Better Auth's limiter only covers its HTTP routes.
 */
export const HTTP_ENDPOINTS: ReadonlySet<string> = new Set(["/get-session", "/ok"]);

export type AuthConfig = {
  db: Db;
  dialect: DatabaseDialect;
  /** AUTH_SECRET: signs session cookies. */
  secret: string;
  /** PUBLIC_URL: where the web app is served. */
  baseURL: string;
  /** TRUST_PROXY: record the client IP from X-Forwarded-For. */
  trustProxy?: boolean;
  hasher?: PasswordHasher;
  /**
   * Better Auth's check of the schema, a query it starts when created and never waits for. On by
   * default (the app's single instance logs a mismatch at start); tests turn it off, since each
   * test makes instances whose check could still hold a connection when its pool closes.
   */
  validateSchema?: boolean;
  /**
   * Tests only (200): runs once a session is written and before it's checked, so a test can change
   * the password in between.
   */
  onSessionWritten?: (sessionId: string) => Promise<void>;
  /** Tests only (200): runs once Change password has written the password, before its session. */
  onPasswordWritten?: () => Promise<void>;
};

/**
 * Better Auth, configured for Ronne. Only the identity domain imports this; the rest of the app
 * goes through identity's actions (MVP §9.5).
 */
export const createAuth = ({
  db,
  dialect,
  secret,
  baseURL,
  trustProxy = false,
  hasher = argon2PasswordHasher,
  validateSchema = true,
  onSessionWritten,
  onPasswordWritten,
}: AuthConfig) =>
  withPasswordChecks(
    betterAuth({
      // The name authenticator apps show (two-factor, 105): Better Auth uses it where it builds a
      // TOTP URI without the plugin's issuer (getTOTPURI), so both agree.
      appName: TWO_FACTOR_ISSUER,
      database: { db, type: dialect },
      secret,
      baseURL,
      trustedOrigins: [baseURL],
      // Better Auth's telemetry is opt-in; keep it off explicitly for a self-hosted product.
      telemetry: { enabled: false },
      // Its lines go through ours (feature 100): JSON, redacted, with the request's ID.
      logger: betterAuthLogger,
      // On in every environment, not only production. It covers the few HTTP endpoints left.
      rateLimit: { enabled: true },
      advanced: {
        database: { generateId: () => newId(), validateSchema },
        // Cookies are named ronne.* rather than better-auth.*. They're Secure when baseURL is https.
        cookiePrefix: COOKIE_PREFIX,
        // Without a trusted proxy, X-Forwarded-For can be forged (see models/client-ip.ts), so the
        // address isn't recorded at all.
        ipAddress: trustProxy
          ? { ipAddressHeaders: ["x-forwarded-for"] }
          : { disableIpTracking: true },
      },
      emailAndPassword: {
        enabled: true,
        // Users are created only by root, never through a public sign-up endpoint (MVP §2).
        disableSignUp: true,
        minPasswordLength: PASSWORD_MIN_LENGTH,
        maxPasswordLength: PASSWORD_MAX_LENGTH,
        password: {
          // A hash written in this request (Change password's new one) is one the request knows.
          hash: async (typed) => {
            const hash = await hasher.hash(typed);
            recordPasswordWrite(hashFingerprint(secret, hash));
            return hash;
          },
          // A match is remembered for the request (200): the session it opens is kept only while
          // this stored password is still the account's.
          verify: async ({ hash, password }) => {
            const matches = await hasher.verify(hash, password);
            if (matches) recordPasswordCheck(hashFingerprint(secret, hash));
            return matches;
          },
        },
      },
      databaseHooks: {
        session: {
          create: {
            // Disabled users get no session. Sign-in then fails with the same 401 as a wrong password
            // (returning false would make it a 500).
            before: async (session, context) => {
              const repo = kyselyIdentityRepository(db, dialect);
              if (!(await repo.mayHaveSession(session.userId))) throw invalidCredentials();
              // A session made to replace the one the request is signed in with (changing the
              // password, turning two-factor on or off) never outlives it: a provider's 24 hours
              // (106) or a session without "Remember me" stay what they were.
              const current = context?.context.session?.session;
              if (current && session.expiresAt > current.expiresAt)
                return { data: { ...session, expiresAt: current.expiresAt } };
              // A social provider's second step (192) opens a provider's session: 24 hours at most,
              // whatever the request's cookies say (Better Auth reads "Remember me" from one).
              if (!current && context?.path?.startsWith("/two-factor/verify-")) {
                const cookie = context.context.createAuthCookie(TWO_FACTOR_COOKIE);
                const identifier = await context.getSignedCookie(
                  cookie.name,
                  context.context.secret,
                );
                const viaProvider = identifier
                  ? await context.context.internalAdapter.findVerificationValue(
                      `${PENDING_PROVIDER_PREFIX}${identifier}`,
                    )
                  : null;
                const cap = new Date(Date.now() + DAY * 1000);
                if (viaProvider && session.expiresAt > cap)
                  return { data: { ...session, expiresAt: cap } };
              }
            },
            // Kept only while what opened it still holds (200), checked once it's written, holding
            // the account's row: the password the request checked (or two-factor's first step did,
            // or Change password wrote) is still the account's, and the session it replaces still
            // exists. Otherwise it's deleted and the request fails like a wrong password. Better Auth
            // runs this after its transaction commits, so it never waits on that transaction.
            after: async (session, context) => {
              await onSessionWritten?.(session.id);
              const path = context?.path ?? null;
              const current = context?.context.session?.session ?? null;
              let knows: ((fingerprint: string) => boolean) | null = null;
              if (!current && context && path?.startsWith("/two-factor/verify-")) {
                // The second step: the first step's password, kept beside the pending sign-in.
                const cookie = context.context.createAuthCookie(TWO_FACTOR_COOKIE);
                const identifier = await context.getSignedCookie(
                  cookie.name,
                  context.context.secret,
                );
                const { internalAdapter } = context.context;
                const pending = identifier
                  ? await internalAdapter.consumeVerificationValue(
                      `${PENDING_PASSWORD_PREFIX}${identifier}`,
                    )
                  : null;
                // Opened by a social provider's sign-in (192), not a password: no password to
                // compare, as for a provider's session. Without either row, refused as before.
                const viaProvider =
                  !pending && identifier
                    ? await internalAdapter.consumeVerificationValue(
                        `${PENDING_PROVIDER_PREFIX}${identifier}`,
                      )
                    : null;
                const kept = pending?.value.split(",") ?? [];
                knows = viaProvider
                  ? null
                  : (fingerprint) => kept.some((known) => sameFingerprint(known, fingerprint));
              } else if ((path && PASSWORD_PATHS.has(path)) || checkedAPassword()) {
                knows = checkedPassword;
              }
              // Better Auth's own Change password (unused) ends every session, its own included,
              // before it makes the new one; Ronne's keeps its own until the new one is kept.
              const replaces = current && path !== "/change-password" ? current.id : null;
              if (!knows && !replaces) return;
              const binding = { userId: session.userId, sessionId: session.id, knows, replaces };
              const outcome = await keepSession(db, dialect, secret, binding);
              if (outcome !== "kept") throw refusedSession(path, current !== null, outcome);
            },
          },
          update: {
            // Better Auth's refresh (`getSession`, once a day) moves the expiry 30 days on: only
            // for a session that may be extended (#337), the one the request's session cookie names,
            // as `getSession` found it. Otherwise it keeps its expiry; one that can't be found isn't
            // changed at all.
            before: async (data, context) => {
              if (!data.expiresAt) return;
              const token = context
                ? await context.getSignedCookie(
                    context.context.authCookies.sessionToken.name,
                    context.context.secret,
                  )
                : null;
              const row = token
                ? await db
                    .selectFrom("session")
                    .select(["created_at", "expires_at"])
                    .where("token", "=", token)
                    .executeTakeFirst()
                : undefined;
              if (!row) return false;
              const session = {
                createdAt: fromDbDate(row.created_at),
                expiresAt: fromDbDate(row.expires_at),
              };
              if (!mayExtendSession(session))
                return { data: { ...data, expiresAt: session.expiresAt } };
            },
          },
        },
        verification: {
          create: {
            // Two-factor's first step keeps the password it checked beside the pending sign-in
            // (200), with the same lifetime, so the second step's session is bound to it.
            after: async (verification, context) => {
              if (!context || !isTwoFactorChallenge(verification.identifier)) return;
              const known = knownPasswords();
              if (known.length === 0) return;
              await context.context.internalAdapter.createVerificationValue({
                identifier: `${PENDING_PASSWORD_PREFIX}${verification.identifier}`,
                value: known.join(","),
                expiresAt: verification.expiresAt,
              });
            },
          },
        },
      },
      ...authSchema,
      // After authSchema, which also has a `session` key (its column names).
      session: {
        ...authSchema.session,
        expiresIn: SESSION_EXPIRES_IN,
        updateAge: SESSION_UPDATE_AGE,
      },
      plugins: [
        // Two-factor sign-in (feature 105): TOTP and 10 backup codes, both stored encrypted with a
        // key from AUTH_SECRET. No email or SMS codes (no otpOptions), and trusted devices are never
        // asked for. Every call is a server action through auth.api; its routes aren't served.
        twoFactor({ issuer: TWO_FACTOR_ISSUER, schema: twoFactorSchema }),
        // Opens the session an identity provider's sign-in decided on (106); server-only.
        ssoSessionPlugin(),
        // Change password, written only over the password it checked (200).
        changePasswordPlugin(db, dialect, onPasswordWritten),
        // Lets server actions set the session cookie. It must stay the last plugin.
        nextCookies(),
      ],
    }),
  );

/**
 * Runs every `auth.api` call in a store of the passwords it checks (200), so a session's hooks know
 * which password opened it. A call made inside another (a plugin calling an endpoint) shares its
 * store. The HTTP handler checks no password (`HTTP_ENDPOINTS`), so it's left as it is.
 */
const withPasswordChecks = <A extends { api: object }>(auth: A): A => {
  const api = new Proxy(auth.api, {
    get: (target, key, receiver) => {
      const value: unknown = Reflect.get(target, key, receiver);
      if (typeof value !== "function") return value;
      const call = (...args: unknown[]) => runWithPasswordChecks(() => value.apply(target, args));
      return Object.assign(call, value);
    },
  });
  return { ...auth, api };
};

export type Auth = ReturnType<typeof createAuth>;
