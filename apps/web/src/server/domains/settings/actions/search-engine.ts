import { loadConfig } from "../../../config";
import { catalogueRevision } from "../../../db/catalogue-revision";
import type { Resolver } from "../../../net/endpoint";
import { getCurrentUser } from "../../identity/actions/session";
import { clientIp } from "../../identity/models/client-ip";
import { type AppAuth, getAppAuth } from "../../identity/repositories/auth-instance";
import { systemResolver } from "../../scans/services/system-resolver";
import { kyselySettingsRepository } from "../repositories/kysely-settings-repository";
import {
  type SearchEngineInput,
  type SearchEngineSetup,
  searchEngineSetup,
  setSearchEngine as setEngine,
  searchEngineSettings as shownSettings,
  storedSearchEngine,
} from "../services/search-engine-setup";

/** The search engine as it is now (205), credentials included: for the server's connectors only. */
export const searchEngineNow = async (app: AppAuth = getAppAuth()): Promise<SearchEngineSetup> => {
  const config = loadConfig();
  return searchEngineSetup({
    config: config.search,
    stored: await storedSearchEngine(kyselySettingsRepository(app.db, app.dialect)),
    authSecret: config.authSecret,
    instanceId: (await catalogueRevision(app.db)).instance,
  });
};

const actor = async (headers: Headers, app: AppAuth) => ({
  user: await getCurrentUser(headers, app),
  ip: clientIp(headers, app.trustProxy),
});

/** What the Search tab shows (205): root only, never a secret. */
export const searchEngineSettings = async (headers: Headers, app: AppAuth = getAppAuth()) =>
  shownSettings(await actor(headers, app), await searchEngineNow(app));

/** Root's search engine setup (205). Thin: the service checks everything. */
export const setSearchEngine = async (
  headers: Headers,
  value: SearchEngineInput,
  app: AppAuth = getAppAuth(),
  /** For tests: a resolver of their own. */
  resolve: Resolver = systemResolver(),
) => {
  const who = await actor(headers, app);
  return setEngine({ repo: kyselySettingsRepository(app.db, app.dialect) }, who, value, {
    setup: await searchEngineNow(app),
    authSecret: loadConfig().authSecret,
    instanceId: (await catalogueRevision(app.db)).instance,
    resolve,
  });
};
