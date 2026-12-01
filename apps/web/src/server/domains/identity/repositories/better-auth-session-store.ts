import { isAPIError } from "better-auth/api";
import type { Auth } from "./better-auth";
import { CHANGED_SIGNED_OUT, SESSION_ENDED } from "./better-auth-change-password";
import type { SessionStore } from "./session-store";

/**
 * Better Auth's answer to a wrong email, password or disabled user: a 4xx, not a crash.
 * `isAPIError`, not `instanceof APIError`: under `next dev`, Turbopack can load better-auth more
 * than once (the page and its server actions are separate layers), and an error thrown by one copy
 * isn't an instance of the other's class. The wrong-credentials error then escaped as a crash.
 */
const isRefusal = (error: unknown) =>
  isAPIError(error) && error.statusCode >= 400 && error.statusCode < 500;

export const betterAuthSessionStore = (auth: Auth): SessionStore => {
  return {
    async currentSession(headers) {
      const found = await auth.api.getSession({ headers });
      return found ? { userId: found.user.id, sessionId: found.session.id } : null;
    },

    async signIn(headers, { email, password, rememberMe }) {
      try {
        const { headers: responseHeaders, response } = await auth.api.signInEmail({
          body: { email, password, rememberMe },
          headers,
          returnHeaders: true,
        });
        // Two-factor on (105): no session yet, a challenge for the second step (its cookie is in
        // the headers).
        if ("twoFactorRedirect" in response && response.twoFactorRedirect)
          return { headers: responseHeaders, challenge: true as const };
        // The response carries the session token; only its id leaves this module.
        const ctx = await auth.$context;
        const found = await ctx.internalAdapter.findSession(response.token);
        // Kept by the session check, then ended before this read (a reset landing now, 200): a
        // refused sign-in, like every other session the check or a reset ends.
        if (!found) return null;
        return {
          headers: responseHeaders,
          session: { userId: found.user.id, sessionId: found.session.id },
        };
      } catch (error) {
        // Unknown email, wrong password, and a disabled user (the session hook refuses it) all
        // end here, so the caller can't tell them apart.
        if (isRefusal(error)) return null;
        throw error;
      }
    },

    async startSession(headers, userId, options) {
      try {
        const { headers: responseHeaders, response } = await auth.api.ronneSsoSession({
          body: {
            userId,
            ...(options?.twoFactor ? { twoFactor: true, provider: options.provider } : {}),
          },
          headers,
          returnHeaders: true,
        });
        if (response.challenge) return { headers: responseHeaders, challenge: true as const };
        if (!response.sessionId) return null;
        return { headers: responseHeaders, session: { userId, sessionId: response.sessionId } };
      } catch (error) {
        if (isRefusal(error)) return null;
        throw error;
      }
    },

    async signOut(headers) {
      try {
        await auth.api.signOut({ headers });
      } catch (error) {
        if (!isRefusal(error)) throw error;
      }
    },

    async changePassword(headers, current, next) {
      try {
        // Ronne's route (200): it writes only over the password it checked, and ends every session.
        await auth.api.ronneChangePassword({
          body: { currentPassword: current, newPassword: next },
          headers,
        });
        return true;
      } catch (error) {
        if (isAPIError(error) && error.body?.code === "INVALID_PASSWORD") return false;
        if (isAPIError(error) && error.body?.code === SESSION_ENDED) return "signed_out";
        if (isAPIError(error) && error.body?.code === CHANGED_SIGNED_OUT)
          return "changed_signed_out";
        throw error;
      }
    },
  };
};
