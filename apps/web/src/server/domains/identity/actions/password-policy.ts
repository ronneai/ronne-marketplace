import type { Db } from "../../../db/create-db";
import { toDbBoolean } from "../../../db/dates";
import { decodeJson } from "../../../db/json";
import type { DatabaseDialect } from "../../../db/url";
import type { PasswordSignInPolicy } from "../../settings/models/password-sign-in-policy";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { passwordSignInPolicy } from "../../settings/services/settings";
import { oidcPreset } from "../models/oidc-presets";
import type { AppAuth } from "../repositories/auth-instance";

/**
 * Who may sign in with a password now (106): root's setting, but *Root only* holds only while an
 * identity provider is on, so turning every provider off (or `disable-sso`) gives everyone their
 * password back. Read on every sign-in, so a change takes effect at once. Reads the settings
 * service directly, not its actions (which import this domain's session).
 */
export const effectivePasswordPolicy = (app: AppAuth): Promise<PasswordSignInPolicy> =>
  effectivePasswordPolicyIn(app.db, app.dialect);

/** The same, read through `db`, which may be a transaction (194's reset reads it in one). */
export const effectivePasswordPolicyIn = async (
  db: Db,
  dialect: DatabaseDialect,
): Promise<PasswordSignInPolicy> => {
  const stored = await passwordSignInPolicy({ repo: kyselySettingsRepository(db, dialect) });
  if (stored === "everyone") return stored;
  const enabled = await db
    .selectFrom("identity_providers")
    .select("id")
    .where("enabled", "=", toDbBoolean(true, dialect))
    .limit(1)
    .executeTakeFirst();
  return enabled ? "root_only" : "everyone";
};

/** Whether root may choose *Root only*: a provider is on and has passed its test (106). */
export const hasUsableProvider = async (app: AppAuth): Promise<boolean> => {
  const row = await app.db
    .selectFrom("identity_providers")
    .select("id")
    .where("enabled", "=", toDbBoolean(true, app.dialect))
    .where("tested_at", "is not", null)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
};

/** The providers people can sign in with, for the sign-in page's buttons: id and name only. */
export const signInProviders = async (
  app: AppAuth,
): Promise<{ id: string; name: string; preset: string }[]> =>
  app.db
    .selectFrom("identity_providers")
    .select(["id", "name", "preset"])
    .where("enabled", "=", toDbBoolean(true, app.dialect))
    .orderBy("name")
    .execute();

/**
 * The social providers that may create accounts (192), for the sign-up page's buttons: on, and
 * creating accounts by 191's rules for that way in. Company providers keep the sign-in page.
 */
export const signUpProviders = async (
  app: AppAuth,
): Promise<{ id: string; name: string; preset: string }[]> =>
  (
    await app.db
      .selectFrom("identity_providers")
      .select(["id", "name", "preset", "creates_accounts", "domains"])
      .where("enabled", "=", toDbBoolean(true, app.dialect))
      .orderBy("name")
      .execute()
  )
    // "Creates accounts" as the repository reads it: a row 191 hasn't written yet follows 106's
    // rule, its listed domains.
    .filter((p) =>
      p.creates_accounts === null
        ? decodeJson<string[]>(p.domains).length > 0
        : Boolean(p.creates_accounts),
    )
    .filter((p) => oidcPreset(p.preset).kind === "social")
    .map((p) => ({ id: p.id, name: p.name, preset: p.preset }));

/** How many people would lose their password sign-in under *Root only*: active, with a password, not root. */
export const passwordUsersAffected = async (app: AppAuth): Promise<number> => {
  const row = await app.db
    .selectFrom("user as u")
    .innerJoin("account as a", "a.user_id", "u.id")
    .select((eb) => eb.fn.count<number | string | bigint>("u.id").distinct().as("n"))
    .where("a.provider_id", "=", "credential")
    .where("a.password", "is not", null)
    .where("u.role", "<>", "root")
    .where("u.disabled_at", "is", null)
    .executeTakeFirstOrThrow();
  return Number(row.n);
};
