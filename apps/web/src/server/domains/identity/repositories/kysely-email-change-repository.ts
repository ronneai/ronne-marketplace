import type { Db } from "../../../db/create-db";
import { fromDbDate, toDbBoolean, toDbDate } from "../../../db/dates";
import { forUpdate, readCommittedTransaction } from "../../../db/locks";
import type { DatabaseDialect } from "../../../db/url";
import { mailQueued, queueAccountMail } from "../../mail/services/notices";
import { EMAIL_CHANGE_PURPOSE } from "../models/email-change";
import { oidcPreset } from "../models/oidc-presets";
import { createdVia } from "../models/user";
import type { EmailChangeRepository } from "./email-change-repository";
import { kyselyEmailCodePauses } from "./kysely-email-code-pauses";
import { kyselyEmailCodeRepository } from "./kysely-email-code-repository";
import { kyselyIdentityRepository } from "./kysely-identity-repository";
import { kyselyPasswordResetRepository } from "./kysely-password-reset-repository";

const CREDENTIAL_PROVIDER = "credential";

/**
 * The email change's storage (197). Every method works on the `db` it's given; `transaction` hands
 * `work` one on the transaction, whose emails (the change's own and the identity repository's
 * notices) go once it commits.
 */
export const kyselyEmailChangeRepository = (
  db: Db,
  dialect: DatabaseDialect,
  authSecret: string,
  /** Inside a transaction: the emails it queued, handed on once it commits (189). */
  queued?: string[],
): EmailChangeRepository => {
  const at = (date: Date) => toDbDate(date, dialect);
  const codes = kyselyEmailCodeRepository(db, dialect, authSecret);

  /** Ends the change's code: a replaced or ended change's code works no more. */
  const endCodeOf = async (changeId: string, now: Date) => {
    await db
      .updateTable("email_codes")
      .set({ consumed_at: at(now) })
      .where("purpose", "=", EMAIL_CHANGE_PURPOSE)
      .where("subject_id", "=", changeId)
      .where("consumed_at", "is", null)
      .execute();
  };

  return {
    identity: kyselyIdentityRepository(db, dialect, queued),

    async createdVia(userId) {
      const row = await db
        .selectFrom("user")
        .select("created_via")
        .where("id", "=", userId)
        .executeTakeFirst();
      return createdVia(row?.created_via);
    },

    async hasPassword(userId) {
      const row = await db
        .selectFrom("account")
        .select("password as stored")
        .where("user_id", "=", userId)
        .where("provider_id", "=", CREDENTIAL_PROVIDER)
        .executeTakeFirst();
      return Boolean(row?.stored);
    },

    async passwordHash(userId) {
      const row = await db
        .selectFrom("account")
        .select("password as stored")
        .where("user_id", "=", userId)
        .where("provider_id", "=", CREDENTIAL_PROVIDER)
        .executeTakeFirst();
      return row?.stored ?? null;
    },

    async emailOwner(userId) {
      // SCIM while it manages the account (108): a live row of a provider with SCIM on.
      const scim = await db
        .selectFrom("scim_users")
        .innerJoin("identity_providers", "identity_providers.id", "scim_users.provider_id")
        .select("identity_providers.name")
        .where("scim_users.user_id", "=", userId)
        .where("scim_users.user_name", "is not", null)
        .where("identity_providers.scim_enabled_at", "is not", null)
        .orderBy("identity_providers.name")
        .executeTakeFirst();
      if (scim) return { kind: "scim", provider: scim.name };
      // A company identity provider linked to the account (106); a social one (192) owns nothing.
      const links = await db
        .selectFrom("account")
        .innerJoin("identity_providers", "identity_providers.id", "account.provider_id")
        .select(["identity_providers.name", "identity_providers.preset"])
        .where("account.user_id", "=", userId)
        .orderBy("identity_providers.name")
        .execute();
      const company = links.find((link) => oidcPreset(link.preset).kind === "company");
      return company ? { kind: "company", provider: company.name } : null;
    },

    async lockUser(userId) {
      await forUpdate(
        db.selectFrom("user").select("id").where("id", "=", userId),
        dialect,
      ).execute();
    },

    async findAccount(email) {
      const row = await db
        .selectFrom("user")
        .select(["id", "email"])
        .where("email", "=", email)
        .executeTakeFirst();
      return row ?? null;
    },

    async currentEmail(userId) {
      const row = await db
        .selectFrom("user")
        .select("email")
        .where("id", "=", userId)
        .where("erased_at", "is", null)
        .executeTakeFirst();
      return row?.email ?? null;
    },

    async openChange(userId) {
      const row = await db
        .selectFrom("email_changes")
        .selectAll()
        .where("user_id", "=", userId)
        .executeTakeFirst();
      return row
        ? {
            id: row.id,
            newEmail: row.new_email,
            createdAt: fromDbDate(row.created_at),
            expiresAt: fromDbDate(row.expires_at),
          }
        : null;
    },

    async replaceChange(userId, change, now) {
      const before = await db
        .selectFrom("email_changes")
        .select("id")
        .where("user_id", "=", userId)
        .execute();
      for (const row of before) await endCodeOf(row.id, now);
      await db.deleteFrom("email_changes").where("user_id", "=", userId).execute();
      await db
        .insertInto("email_changes")
        .values({
          id: change.id,
          user_id: userId,
          new_email: change.newEmail,
          created_at: at(change.createdAt),
          expires_at: at(change.expiresAt),
        })
        .execute();
    },

    async endChange(userId, now) {
      const rows = await db
        .selectFrom("email_changes")
        .select("id")
        .where("user_id", "=", userId)
        .execute();
      for (const row of rows) await endCodeOf(row.id, now);
      await db.deleteFrom("email_changes").where("user_id", "=", userId).execute();
      return rows.length > 0;
    },

    issueCode: codes.issue,
    verifyCode: codes.verify,
    pauses: kyselyEmailCodePauses(db, dialect, authSecret),

    async queueMail(mail, now) {
      const result = await queueAccountMail(db, dialect, mail, now);
      if (!result.queued) return false;
      // In a transaction, sent once it commits; on its own, it has committed already.
      if (queued) queued.push(result.id);
      else mailQueued([result.id]);
      return true;
    },

    async setEmail(userId, email, verified, now) {
      await db
        .updateTable("user")
        .set({
          email,
          ...(verified ? { email_verified: toDbBoolean(true, dialect) } : {}),
          updated_at: at(now),
        })
        .where("id", "=", userId)
        .execute();
    },

    async endSessions(userId, keep) {
      let query = db.deleteFrom("session").where("user_id", "=", userId);
      if (keep) query = query.where("id", "<>", keep);
      const result = await query.executeTakeFirst();
      return Number(result.numDeletedRows);
    },

    async endResetFlows(userId, oldEmail, now) {
      const reset = kyselyPasswordResetRepository(db, dialect, authSecret);
      await reset.endFlowsOf(userId, now);
      // A code sent to the old address that no flow of the account holds yet (194 makes the
      // flow's account only once the code goes; every code to the address ends here).
      await reset.endCodesFor(oldEmail, now);
    },

    transaction: async (work) => {
      const ids: string[] = queued ?? [];
      const result = await readCommittedTransaction(db, dialect).execute((trx) =>
        work(kyselyEmailChangeRepository(trx, dialect, authSecret, ids)),
      );
      if (!queued) mailQueued(ids);
      return result;
    },
  };
};
