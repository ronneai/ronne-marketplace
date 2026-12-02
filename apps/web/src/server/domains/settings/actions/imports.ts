import { getCurrentUser } from "../../identity/actions/session";
import { clientIp } from "../../identity/models/client-ip";
import { type AppAuth, getAppAuth } from "../../identity/repositories/auth-instance";
import { kyselySettingsRepository } from "../repositories/kysely-settings-repository";
import * as service from "../services/imports";

const deps = (app: AppAuth) => ({ repo: kyselySettingsRepository(app.db, app.dialect) });
const actor = async (headers: Headers, app: AppAuth) => ({
  user: await getCurrentUser(headers, app),
  ip: clientIp(headers, app.trustProxy),
});

/** Admin › Settings › Imports (154): the policy, root only. */
export const adminImportSettings = async (headers: Headers, app: AppAuth = getAppAuth()) =>
  service.importSettings(deps(app), await actor(headers, app));

/** Root saves the Imports settings. */
export const adminSetImportPolicy = async (
  headers: Headers,
  input: service.ImportSettingsInput,
  app: AppAuth = getAppAuth(),
) => service.setImportPolicy(deps(app), await actor(headers, app), input);
