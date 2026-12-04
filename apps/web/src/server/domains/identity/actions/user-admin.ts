import { loadConfig } from "../../../config";
import { mailReadiness } from "../../mail/services/mail-admin";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { readAccountRules } from "../../settings/services/account-rules";
import { clientIp } from "../models/client-ip";
import { requirePermission } from "../models/permissions";
import { argon2PasswordHasher } from "../repositories/argon2-password-hasher";
import { type AppAuth, getAppAuth } from "../repositories/auth-instance";
import type { UserPageQuery } from "../repositories/identity-repository";
import { kyselyEmailChangeRepository } from "../repositories/kysely-email-change-repository";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import * as service from "../services/user-admin";
import { passwordChecker } from "./password-check";
import { scimAccountStates } from "./scim-settings";
import { getCurrentUser } from "./session";

export type { NewUserInput, UserDetail, UsersPage } from "../services/user-admin";

/**
 * Entry points for /admin/users (feature 008). Thin: they find who's asking from the request, and
 * wire the dependencies. The services check the permission. `app` defaults to the running server.
 */
const deps = (app: AppAuth): service.UserAdminDeps => {
  const { db, dialect } = app;
  return {
    repo: kyselyIdentityRepository(db, dialect),
    hasher: argon2PasswordHasher,
    accountRules: () => readAccountRules(kyselySettingsRepository(db, dialect)),
    checkPassword: passwordChecker(app),
  };
};

/** The block list, for Create user's warning (191): root only. */
export const blockedDomainsForCreate = async (
  headers: Headers,
  app: AppAuth = getAppAuth(),
): Promise<string[]> => {
  requirePermission(await getCurrentUser(headers, app), "users.manage");
  const rules = await readAccountRules(kyselySettingsRepository(app.db, app.dialect));
  return rules.damaged ? [] : rules.blockedDomains;
};

const actor = async (headers: Headers, app: AppAuth): Promise<service.Actor> => {
  return { user: await getCurrentUser(headers, app), ip: clientIp(headers, app.trustProxy) };
};

export const adminListUsers = async (
  headers: Headers,
  query: Partial<UserPageQuery>,
  app: AppAuth = getAppAuth(),
) => {
  const page = await service.listUsers(deps(app), await actor(headers, app), query);
  // Each row's SCIM link (108), for the *Managed by* and *Deprovisioned by* badges.
  const states = await scimAccountStates(
    headers,
    page.users.map((u) => u.id),
    app,
  );
  return {
    ...page,
    users: page.users.map((u) => {
      const scim = states.get(u.id);
      return scim ? { ...u, scim } : u;
    }),
  };
};

/** One user for `/admin/users/<id>` (123), with their SCIM link like a row of the list. */
export const adminGetUser = async (
  headers: Headers,
  userId: string,
  app: AppAuth = getAppAuth(),
) => {
  const detail = await service.getUser(deps(app), await actor(headers, app), userId);
  const scim = (await scimAccountStates(headers, [userId], app)).get(userId);
  return { ...detail, user: scim ? { ...detail.user, scim } : detail.user };
};

export const adminCreateUser = async (
  headers: Headers,
  input: service.NewUserInput,
  app: AppAuth = getAppAuth(),
) => {
  return service.createUser(deps(app), await actor(headers, app), input);
};

export const adminChangeRole = async (
  headers: Headers,
  userId: string,
  role: string,
  app: AppAuth = getAppAuth(),
) => {
  return service.changeRole(deps(app), await actor(headers, app), userId, role);
};

export const adminDisableUser = async (
  headers: Headers,
  userId: string,
  app: AppAuth = getAppAuth(),
) => {
  return service.disableUser(deps(app), await actor(headers, app), userId);
};

export const adminEnableUser = async (
  headers: Headers,
  userId: string,
  app: AppAuth = getAppAuth(),
) => {
  return service.enableUser(deps(app), await actor(headers, app), userId);
};

export const adminResetPassword = async (
  headers: Headers,
  userId: string,
  password?: string,
  app: AppAuth = getAppAuth(),
  requireChange = true,
  scimConfirmed = false,
) => {
  return service.resetPassword(
    deps(app),
    await actor(headers, app),
    userId,
    password,
    requireChange,
    scimConfirmed,
  );
};

export const adminSetPasswordChange = async (
  headers: Headers,
  userId: string,
  required: boolean,
  app: AppAuth = getAppAuth(),
) => {
  return service.setPasswordChangeRequired(deps(app), await actor(headers, app), userId, required);
};

export const adminDisableImpact = async (
  headers: Headers,
  userId: string,
  app: AppAuth = getAppAuth(),
) => {
  return service.disableImpact(deps(app), await actor(headers, app), userId);
};

/**
 * Root changes someone's email (197), with a reason. The emails it queues are sealed with
 * AUTH_SECRET, so the repository is made here, only for this action.
 */
export const adminChangeUserEmail = async (
  headers: Headers,
  userId: string,
  input: { email: string; reason: string },
  app: AppAuth = getAppAuth(),
) => {
  const authSecret = loadConfig().authSecret;
  if (!authSecret) throw new Error("AUTH_SECRET isn't set");
  return service.changeUserEmail(
    {
      ...deps(app),
      emailChanges: kyselyEmailChangeRepository(app.db, app.dialect, authSecret),
      mailWorking: async () => {
        const mail = await mailReadiness(app.db, app.dialect);
        return mail.sending && mail.working;
      },
    },
    await actor(headers, app),
    userId,
    input,
  );
};

export const adminResetTwoFactor = async (
  headers: Headers,
  userId: string,
  app: AppAuth = getAppAuth(),
) => {
  return service.resetTwoFactor(deps(app), await actor(headers, app), userId);
};
