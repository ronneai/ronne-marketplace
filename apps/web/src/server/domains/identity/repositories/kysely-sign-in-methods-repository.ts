import type { Kysely } from "kysely";
import { fromDbDate, toDbBoolean, toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { forUpdate, readCommittedTransaction } from "../../../db/locks";
import type { Database } from "../../../db/schema";
import type { DatabaseDialect } from "../../../db/url";
import { recordAudit } from "../../audit/actions/audit";
import { mailQueued, queueSecurityNotice } from "../../mail/services/notices";
import { kyselyIdentityRepository } from "./kysely-identity-repository";
import type { SignInMethodsRepository } from "./sign-in-methods-repository";

/** The credential account's provider, where Better Auth keeps the password. */
const CREDENTIAL_PROVIDER = "credential";

export const kyselySignInMethodsRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
  /** Inside a transaction: the notices it queued, handed on once it commits (189). */
  queued?: string[],
): SignInMethodsRepository => ({
  async hasPassword(userId) {
    const row = await db
      .selectFrom("account")
      .select("password as stored")
      .where("user_id", "=", userId)
      .where("provider_id", "=", CREDENTIAL_PROVIDER)
      .executeTakeFirst();
    return Boolean(row?.stored);
  },

  async linkedProviders(userId) {
    const rows = await db
      .selectFrom("account")
      .innerJoin("identity_providers", "identity_providers.id", "account.provider_id")
      .select([
        "account.provider_id",
        "account.created_at",
        "identity_providers.name",
        "identity_providers.preset",
        "identity_providers.enabled",
      ])
      .where("account.user_id", "=", userId)
      .orderBy("account.created_at")
      .execute();
    return rows.map((r) => ({
      providerId: r.provider_id,
      name: r.name,
      preset: r.preset,
      enabled: Boolean(r.enabled),
      linkedAt: fromDbDate(r.created_at),
    }));
  },

  async orphanLinks(userId) {
    const row = await db
      .selectFrom("account")
      .leftJoin("identity_providers", "identity_providers.id", "account.provider_id")
      .select((eb) => eb.fn.countAll<number | string>().as("n"))
      .where("account.user_id", "=", userId)
      .where("account.provider_id", "<>", CREDENTIAL_PROVIDER)
      .where("identity_providers.id", "is", null)
      .executeTakeFirst();
    return Number(row?.n ?? 0);
  },

  async enabledProviders() {
    const rows = await db
      .selectFrom("identity_providers")
      .select(["id", "name", "preset"])
      .where("enabled", "=", toDbBoolean(true, dialect))
      .orderBy("name")
      .execute();
    return rows.map((r) => ({ providerId: r.id, name: r.name, preset: r.preset }));
  },

  async findLinkedUser(providerId, subject) {
    const rows = await db
      .selectFrom("account")
      .select(["user_id", "account_id", "provider_id"])
      .where("provider_id", "=", providerId)
      .where("account_id", "=", subject)
      .execute();
    // `account_id` is text: MySQL compares it without case, and a subject is case-sensitive.
    return (
      rows.find((r) => r.account_id === subject && r.provider_id === providerId)?.user_id ?? null
    );
  },

  async linkAccount(userId, providerId, subject, now) {
    await db
      .insertInto("account")
      .values({
        id: newId(),
        account_id: subject,
        provider_id: providerId,
        user_id: userId,
        access_token: null,
        refresh_token: null,
        id_token: null,
        access_token_expires_at: null,
        refresh_token_expires_at: null,
        scope: null,
        password: null,
        created_at: toDbDate(now, dialect),
        updated_at: toDbDate(now, dialect),
      })
      .execute();
  },

  async unlink(userId, providerId) {
    // Never the password: that's the credential row, not a provider's.
    if (providerId === CREDENTIAL_PROVIDER) return false;
    const result = await db
      .deleteFrom("account")
      .where("user_id", "=", userId)
      .where("provider_id", "=", providerId)
      .executeTakeFirst();
    return Number(result.numDeletedRows) > 0;
  },

  async scimManaged(userId) {
    const row = await db
      .selectFrom("scim_users")
      .innerJoin("identity_providers", "identity_providers.id", "scim_users.provider_id")
      .select("scim_users.id")
      .where("scim_users.user_id", "=", userId)
      .where("scim_users.user_name", "is not", null)
      .where("identity_providers.scim_enabled_at", "is not", null)
      .executeTakeFirst();
    return row !== undefined;
  },

  setPassword: (userId, passwordHash, now) =>
    kyselyIdentityRepository(db, dialect).setPassword(userId, passwordHash, now),

  async sessionStartedAt(sessionId) {
    const row = await db
      .selectFrom("session")
      .select("created_at")
      .where("id", "=", sessionId)
      .executeTakeFirst();
    return row ? fromDbDate(row.created_at) : null;
  },

  async providerNames() {
    const rows = await db.selectFrom("identity_providers").select(["id", "name"]).execute();
    return Object.fromEntries(rows.map((r) => [r.id, r.name]));
  },

  async lockProvider(providerId) {
    await forUpdate(
      db.selectFrom("identity_providers").select("id").where("id", "=", providerId),
      dialect,
    ).execute();
  },

  async lockUser(userId) {
    await forUpdate(db.selectFrom("user").select("id").where("id", "=", userId), dialect).execute();
  },

  async queueSecurityNotice(userId, kind, at, provider) {
    const result = await queueSecurityNotice(db, dialect, { userId, kind, provider }, at);
    if (!result.queued) return;
    if (queued) queued.push(result.id);
    else mailQueued([result.id]);
  },

  async recordAudit(event, now) {
    await recordAudit(db, dialect, event, now);
  },

  transaction: async (work) => {
    const ids: string[] = queued ?? [];
    const result = await readCommittedTransaction(db, dialect).execute((trx) =>
      work(kyselySignInMethodsRepository(trx, dialect, ids)),
    );
    if (!queued) mailQueued(ids);
    return result;
  },
});
