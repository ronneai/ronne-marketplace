import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  isAPIError,
  sensitiveSessionMiddleware,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { Db } from "../../../db/create-db";
import { toDbDate } from "../../../db/dates";
import { exactEquals } from "../../../db/exact";
import { forUpdate, readCommittedTransaction } from "../../../db/locks";
import type { DatabaseDialect } from "../../../db/url";
import { PASSWORD_MAX_LENGTH, validatePassword } from "../models/password";

/** The credential account's provider, where Better Auth keeps the password. */
const CREDENTIAL_PROVIDER = "credential";

type Body = { currentPassword: string; newPassword: string };

/** The body, as a Standard Schema (better-call takes any; `zod` isn't a dependency of the app). */
const body = {
  "~standard": {
    version: 1 as const,
    vendor: "ronne",
    validate: (value: unknown) => {
      const input = value as Partial<Body> | null;
      return typeof input?.currentPassword === "string" && typeof input.newPassword === "string"
        ? { value: { currentPassword: input.currentPassword, newPassword: input.newPassword } }
        : { issues: [{ message: "currentPassword and newPassword are required" }] };
    },
    types: undefined as unknown as { input: Body; output: Body },
  },
};

/** Better Auth's own answer to a wrong current password, which the session store reads. */
const invalidPassword = () =>
  new APIError("BAD_REQUEST", { message: "Invalid password", code: "INVALID_PASSWORD" });

/** The request's session ended while it ran (a reset, root ending its sessions): signed out. */
export const SESSION_ENDED = "SESSION_ENDED";
/** The password was written, then the request's session ended: changed, and signed out. */
export const CHANGED_SIGNED_OUT = "PASSWORD_CHANGED_SESSION_ENDED";
const sessionEnded = () =>
  new APIError("UNAUTHORIZED", { message: "Session ended", code: SESSION_ENDED });

/**
 * Change password (200), in place of Better Auth's `/change-password`: the new password is written
 * only while the account's password is still the one the request checked. Better Auth's route
 * checks, then writes in its transaction with nothing tying the write to the check, so it could
 * write over a reset that committed in between and keep its session. Here the check runs first,
 * outside any lock (argon2 is slow); then, holding the account's row as every password write does,
 * the password is written only where it still has the hash that was checked and the request's own
 * session still exists, and every other session of the account ends. If the session ended
 * meanwhile, the answer is signed out; if only the hash changed, a wrong current password; either
 * way nothing is written. If its session ends after the write, the change stands and the answer
 * says so (`CHANGED_SIGNED_OUT`), so identity's action still records it. The new session follows, and the session check (`databaseHooks`) keeps it only
 * while the password is the one just written. `SERVER_ONLY`: a 404 over HTTP; identity's action
 * calls it through `auth.api`, after its own validation and rate limit.
 */
export const changePasswordPlugin = (
  db: Db,
  dialect: DatabaseDialect,
  /** Tests only: runs once the password is written, before the new session (200). */
  onPasswordWritten?: () => Promise<void>,
) =>
  ({
    id: "ronne-change-password",
    endpoints: {
      ronneChangePassword: createAuthEndpoint(
        "/ronne/change-password",
        {
          method: "POST",
          body,
          use: [sensitiveSessionMiddleware],
          metadata: { SERVER_ONLY: true },
        },
        async (ctx) => {
          const { currentPassword, newPassword } = ctx.body;
          const { session, user } = ctx.context.session;
          // The rules identity's action checks first, kept here too: Better Auth's route had them.
          try {
            validatePassword(newPassword);
          } catch {
            throw new APIError("BAD_REQUEST", {
              message: "Invalid new password",
              code: "PASSWORD_INVALID",
            });
          }
          if ([...currentPassword].length > PASSWORD_MAX_LENGTH) throw invalidPassword();
          const account = await db
            .selectFrom("account")
            .select(["id", "password"])
            .where("user_id", "=", user.id)
            .where("provider_id", "=", CREDENTIAL_PROVIDER)
            .executeTakeFirst();
          const checked = account?.password;
          if (!account || !checked) throw invalidPassword();
          const matches = await ctx.context.password.verify({
            hash: checked,
            password: currentPassword,
          });
          if (!matches) throw invalidPassword();
          const next = await ctx.context.password.hash(newPassword);
          const written = await readCommittedTransaction(db, dialect).execute(async (trx) => {
            // Held, and still one that may have a session: disabling and erasing take this row
            // too, so they land wholly before the write (nothing written) or after it.
            const holder = await forUpdate(
              trx
                .selectFrom("user")
                .select("id")
                .where("id", "=", user.id)
                .where("disabled_at", "is", null)
                .where("erased_at", "is", null),
              dialect,
            ).executeTakeFirst();
            if (!holder) return "ended" as const;
            // The request's own session must still exist: a reset, or root ending the account's
            // sessions (Reset two-factor, disabling), ends this change too.
            const current = await trx
              .selectFrom("session")
              .select("id")
              .where("id", "=", session.id)
              .executeTakeFirst();
            if (!current) return "ended" as const;
            const updated = await trx
              .updateTable("account")
              .set({ password: next, updated_at: toDbDate(new Date(), dialect) })
              .where("id", "=", account.id)
              .where(exactEquals(dialect, "password", checked))
              .executeTakeFirst();
            if (Number(updated.numUpdatedRows) !== 1) return "changed" as const;
            // The new password hasn't been checked against Have I Been Pwned yet (196).
            await trx.deleteFrom("password_checks").where("user_id", "=", user.id).execute();
            // An open email change was proven with the old password (197): it starts again.
            await trx.deleteFrom("email_changes").where("user_id", "=", user.id).execute();
            // Every other session ends now; the request's own only once the new one is kept, so
            // the session check can tell if something ended it after this commit (a reset, root
            // ending the account's sessions) and refuse the new one.
            await trx
              .deleteFrom("session")
              .where("user_id", "=", user.id)
              .where("id", "!=", session.id)
              .execute();
            return "written" as const;
          });
          if (written === "ended") throw sessionEnded();
          if (written === "changed") throw invalidPassword();
          // The password is written now. The new session follows; the request's own ends either
          // way, kept or refused.
          await onPasswordWritten?.();
          let created: Awaited<ReturnType<typeof ctx.context.internalAdapter.createSession>>;
          try {
            created = await ctx.context.internalAdapter.createSession(user.id);
          } catch (error) {
            // Its session ended after the write (root ended the account's sessions, or disabled
            // it): the change stands, and is recorded. A reset that wrote after it is a
            // wrong current password instead: the reset's password is the account's.
            // Disabled or erased after the write: the before hook's refusal, a sign-in's 401.
            const ended =
              isAPIError(error) &&
              (error.body?.code === SESSION_ENDED ||
                error.body?.code === "INVALID_EMAIL_OR_PASSWORD");
            if (ended)
              throw new APIError("UNAUTHORIZED", {
                message: "Password changed, session ended",
                code: CHANGED_SIGNED_OUT,
              });
            throw error;
          } finally {
            await db.deleteFrom("session").where("id", "=", session.id).execute();
          }
          if (!created) throw new APIError("INTERNAL_SERVER_ERROR", { message: "No session" });
          await setSessionCookie(ctx, { session: created, user });
          return ctx.json({ token: created.token });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
