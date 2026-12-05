import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware, isAPIError } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { generateRandomString } from "better-auth/crypto";

type Body = { userId: string; provider?: string; twoFactor?: boolean };

/** How long a provider's pending second step lasts: Better Auth's own for a password sign-in. */
const CHALLENGE_SECONDS = 600;
/** The row beside a pending second step that a provider's sign-in opened (192): the provider. */
export const PENDING_PROVIDER_PREFIX = "2fa-provider-";

/** The body, as a Standard Schema (better-call takes any; `zod` isn't a dependency of the app). */
const body = {
  "~standard": {
    version: 1 as const,
    vendor: "ronne",
    validate: (value: unknown) => {
      const input = value as Partial<Record<keyof Body, unknown>> | null;
      if (typeof input !== "object" || input === null || typeof input.userId !== "string")
        return { issues: [{ message: "userId is required" }] };
      return {
        value: {
          userId: input.userId,
          ...(typeof input.provider === "string" ? { provider: input.provider } : {}),
          ...(input.twoFactor === true ? { twoFactor: true } : {}),
        } as Body,
      };
    },
    types: undefined as unknown as { input: Body; output: Body },
  },
};

/**
 * Opens a session for the user an identity provider's sign-in decided on (feature 106): the same
 * cookie and session as a password sign-in without "Remember me", so 24 hours at most, never
 * extended, and ended when the browser closes (decision 12: someone disabled at the provider
 * loses Ronne within a day, without SCIM). The session's row keeps it from being extended
 * (`mayExtendSession`, #337), whatever the cookies say; signing in again is usually one click. `SERVER_ONLY`: it is a
 * 404 over HTTP whatever the allowlist says, so only identity's callback (through `auth.api`)
 * can call it. The disabled-user check on session creation (`databaseHooks`) still runs.
 *
 * With `twoFactor` (a social provider, 192) and two-factor on for the account, no session is made:
 * it opens two-factor's second step as Better Auth's plugin does after a password (the pending row,
 * its attempts counter and the signed `two_factor` cookie, 10 minutes), beside it a row naming the
 * provider (the session check reads it in place of a password's), and the `dont_remember` mark, so
 * the session the second step makes is a provider's 24 hours too. It answers `{ challenge: true }`.
 */
export const ssoSessionPlugin = () =>
  ({
    id: "ronne-sso-session",
    endpoints: {
      ronneSsoSession: createAuthEndpoint(
        "/ronne/sso-session",
        { method: "POST", body, metadata: { SERVER_ONLY: true } },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
          if (!user) throw new APIError("UNAUTHORIZED");
          if (ctx.body.twoFactor && (user as { twoFactorEnabled?: boolean }).twoFactorEnabled) {
            const identifier = `2fa-${generateRandomString(20)}`;
            const expiresAt = new Date(Date.now() + CHALLENGE_SECONDS * 1000);
            const { internalAdapter } = ctx.context;
            await internalAdapter.createVerificationValue({
              value: user.id,
              identifier,
              expiresAt,
            });
            await internalAdapter.createVerificationValue({
              value: "0",
              identifier: `2fa-attempts-${identifier}`,
              expiresAt,
            });
            await internalAdapter.createVerificationValue({
              value: ctx.body.provider ?? "",
              identifier: `${PENDING_PROVIDER_PREFIX}${identifier}`,
              expiresAt,
            });
            const cookie = ctx.context.createAuthCookie("two_factor", {
              maxAge: CHALLENGE_SECONDS,
            });
            await ctx.setSignedCookie(
              cookie.name,
              identifier,
              ctx.context.secret,
              cookie.attributes,
            );
            const { name, attributes } = ctx.context.authCookies.dontRememberToken;
            await ctx.setSignedCookie(name, "true", ctx.context.secret, attributes);
            return ctx.json({ challenge: true as const, sessionId: null });
          }
          const session = await ctx.context.internalAdapter.createSession(user.id, true);
          if (!session) throw new APIError("UNAUTHORIZED");
          await setSessionCookie(ctx, { session, user }, true);
          return ctx.json({ challenge: false as const, sessionId: session.id });
        },
      ),
    },
    hooks: {
      after: [
        {
          // A password sign-in with "Remember me" that succeeds clears the `dont_remember` mark a provider's
          // session left in this browser: otherwise its session would never be extended, and
          // with two-factor (whose second step reads the mark) it would last 24 hours.
          matcher: (ctx) => ctx.path === "/sign-in/email",
          handler: createAuthMiddleware(async (ctx) => {
            // Only a sign-in that worked (a session, or two-factor's challenge for one): a failed
            // attempt changes nothing (after hooks see its error too), or it would let a
            // provider's session be extended.
            if (ctx.body?.rememberMe === false || isAPIError(ctx.context.returned)) return;
            const { name, attributes } = ctx.context.authCookies.dontRememberToken;
            ctx.setCookie(name, "", { ...attributes, maxAge: 0 });
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
