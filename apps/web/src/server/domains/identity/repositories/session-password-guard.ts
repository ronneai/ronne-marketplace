import type { Db } from "../../../db/create-db";
import { forUpdate, readCommittedTransaction } from "../../../db/locks";
import type { DatabaseDialect } from "../../../db/url";
import { hashFingerprint } from "../models/hash-fingerprint";

/** The credential account's provider, where Better Auth keeps the password. */
const CREDENTIAL_PROVIDER = "credential";

/** What a new session must still match once it's written (200). */
export type SessionBinding = {
  userId: string;
  sessionId: string;
  /**
   * Whether the request knew this stored password (it checked it, or wrote it), from its
   * fingerprint; null when the session was opened without a password and the password isn't
   * compared.
   */
  knows: ((fingerprint: string) => boolean) | null;
  /** The session the request was signed in with, which the new one replaces; null when none. */
  replaces: string | null;
};

/**
 * Keeps a session just written only while what opened it still holds (200): the account's password
 * is one the request knew, and the session it replaces still exists. It runs holding the account's
 * row, the row every password write holds, so a reset running now is waited for and its new
 * password seen, and one that starts later finds this session written and ends it. On a mismatch
 * the session is deleted in the same transaction. Returns `kept`, or what didn't hold: the
 * `password`, or the `session` it replaces.
 */
export const keepSession = async (
  db: Db,
  dialect: DatabaseDialect,
  authSecret: string,
  binding: SessionBinding,
): Promise<"kept" | "password" | "session"> =>
  readCommittedTransaction(db, dialect).execute(async (trx) => {
    await forUpdate(
      trx.selectFrom("user").select("id").where("id", "=", binding.userId),
      dialect,
    ).execute();
    const holds = async (): Promise<"kept" | "password" | "session"> => {
      if (binding.knows) {
        const account = await trx
          .selectFrom("account")
          // Read as `stored`: argon2 output, never a password (docs/knowledge/codeql-password-hash.md).
          .select("password as stored")
          .where("user_id", "=", binding.userId)
          .where("provider_id", "=", CREDENTIAL_PROVIDER)
          .executeTakeFirst();
        if (!account?.stored) return "password";
        if (!binding.knows(hashFingerprint(authSecret, account.stored))) return "password";
      }
      if (binding.replaces) {
        const current = await trx
          .selectFrom("session")
          .select("id")
          .where("id", "=", binding.replaces)
          .executeTakeFirst();
        if (!current) return "session";
      }
      return "kept";
    };
    const outcome = await holds();
    if (outcome !== "kept")
      await trx.deleteFrom("session").where("id", "=", binding.sessionId).execute();
    return outcome;
  });
