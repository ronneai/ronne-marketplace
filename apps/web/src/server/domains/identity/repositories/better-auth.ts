import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import type { Db } from "../../../db/create-db";
import { newId } from "../../../db/ids";
import type { DatabaseDialect } from "../../../db/url";
import { authSchema, twoFactorSchema } from "../models/auth-schema";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../models/password";
import { passwordFingerprint } from "../models/password-fingerprint";
import type { PasswordHasher } from "../models/password-hasher";
import { COOKIE_PREFIX } from "../models/session-cookie";
import { argon2PasswordHasher } from "./argon2-password-hasher";
import { betterAuthLogger } from "./better-auth-logger";
import { ssoSessionPlugin } from "./better-auth-sso-session";
import { kyselyIdentityRepository } from "./kysely-identity-repository";
import { recordPasswordCheck, runWithPasswordChecks } from "./password-checks";

const DAY = 60 * 60 * 24;

/** "Remember me": the session lasts 30 days. Without it, a browser-session cookie (and one day at most). */
export const SESSION_EXPIRES_IN = 30 * DAY;
/** A session in use is extended at most once a day. */
export const SESSION_UPDATE_AGE = DAY;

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
          hash: (password) => hasher.hash(password),
          // A match is remembered for the request (200): the session it opens is kept only while
          // this stored password is still the account's.
          verify: async ({ hash, password }) => {
            const matches = await hasher.verify(hash, password);
            if (matches) recordPasswordCheck(passwordFingerprint(secret, hash));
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
              if (!(await repo.mayHaveSession(session.userId)))
                throw new APIError("UNAUTHORIZED", {
                  message: "Invalid email or password",
                  code: "INVALID_EMAIL_OR_PASSWORD",
                });
              // A session made to replace the one the request is signed in with (changing the
              // password, turning two-factor on or off) never outlives it: a provider's 24 hours
              // (106) or a session without "Remember me" stay what they were.
              const current = context?.context.session?.session;
              if (current && session.expiresAt > current.expiresAt)
                return { data: { ...session, expiresAt: current.expiresAt } };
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
