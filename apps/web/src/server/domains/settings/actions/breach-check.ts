import { getCurrentUser } from "../../identity/actions/session";
import { clientIp } from "../../identity/models/client-ip";
import { type AppAuth, getAppAuth } from "../../identity/repositories/auth-instance";
import { kyselySettingsRepository } from "../repositories/kysely-settings-repository";
import * as service from "../services/breach-check";

const deps = (app: AppAuth) => ({ repo: kyselySettingsRepository(app.db, app.dialect) });
const actor = async (headers: Headers, app: AppAuth) => ({
  user: await getCurrentUser(headers, app),
  ip: clientIp(headers, app.trustProxy),
});

/** Admin › Settings › Authentication: the range check's switch and when it last failed (196). */
export const adminBreachCheckSettings = async (headers: Headers, app: AppAuth = getAppAuth()) =>
  service.breachCheckSettings(deps(app), await actor(headers, app));

/** Root turns Have I Been Pwned's range check on or off (196). */
export const adminSetBreachCheckPolicy = async (
  headers: Headers,
  input: { enabled?: unknown },
  app: AppAuth = getAppAuth(),
) => service.setBreachCheckPolicy(deps(app), await actor(headers, app), input);
