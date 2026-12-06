import { loadConfig } from "../../../config";
import { isomorphicGitRemote } from "../../../git/isomorphic-git-remote";
import { parseAllowedHosts } from "../../../net/endpoint";
import { createRateLimiter } from "../../../rate-limit/rate-limiter";
import { defaultDataPath } from "../../../runtime";
import { instanceStorage } from "../../../storage";
import { kyselyGitRepositoryRepository } from "../../git/repositories/kysely-git-repository-repository";
import { getCurrentUser } from "../../identity/actions/session";
import { clientIp } from "../../identity/models/client-ip";
import { type AppAuth, getAppAuth } from "../../identity/repositories/auth-instance";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { kyselySubmissionRepository } from "../../submissions/repositories/kysely-submission-repository";
import { viewerOf } from "../../workspaces/actions/viewer";
import * as service from "../services/imports";

/** 20 imports a person an hour (154), counted in the instance's database as uploads are (037). */
export const IMPORTS_PER_HOUR = 20;
/** Previews fetch the repository too: 60 a person an hour, counted apart from the imports. */
export const PREVIEWS_PER_HOUR = 60;

export const importDeps = async (
  app: AppAuth,
  user: service.ImportActor["user"],
): Promise<service.ImportDeps> => {
  const config = loadConfig();
  const limiter = createRateLimiter({
    store: app.rateLimits,
    name: "imports",
    max: IMPORTS_PER_HOUR,
    windowMs: 60 * 60_000,
  });
  const previewLimiter = createRateLimiter({
    store: app.rateLimits,
    name: "import-previews",
    max: PREVIEWS_PER_HOUR,
    windowMs: 60 * 60_000,
  });
  return {
    settings: kyselySettingsRepository(app.db, app.dialect),
    drafts: { repo: kyselySubmissionRepository(app.db, app.dialect, await viewerOf(user, app)) },
    git: {
      repo: kyselyGitRepositoryRepository(app.db, app.dialect),
      authSecret: config.authSecret ?? null,
      remote: (target) => isomorphicGitRemote(target),
      httpHosts: parseAllowedHosts(config.gitHttpHosts),
    },
    // The folder the start script cleans (`prepareStart`'s data directory).
    dataDir: defaultDataPath(""),
    storage: instanceStorage,
    limiter: { consume: (userId) => limiter.consume([`user:${userId}`]) },
    previewLimiter: { consume: (userId) => previewLimiter.consume([`user:${userId}`]) },
  };
};

export const actorOf = async (headers: Headers, app: AppAuth): Promise<service.ImportActor> => ({
  user: await getCurrentUser(headers, app),
  ip: clientIp(headers, app.trustProxy),
});

export const previewImport = async (
  headers: Headers,
  input: service.ImportSourceInput,
  app: AppAuth = getAppAuth(),
) => {
  const actor = await actorOf(headers, app);
  return service.previewImport(await importDeps(app, actor.user), actor, input);
};

export const importItems = async (
  headers: Headers,
  input: service.ImportItemsInput,
  app: AppAuth = getAppAuth(),
) => {
  const actor = await actorOf(headers, app);
  return service.importItems(await importDeps(app, actor.user), actor, input);
};

/**
 * What the import page needs (154): whether imports are on and this person may import somewhere,
 * whether they're root (permission notes are root's), and the repositories root linked for
 * reading (152), by name, for a private source.
 */
export const importPage = async (headers: Headers, app: AppAuth = getAppAuth()) => {
  const actor = await actorOf(headers, app);
  return service.importPage(await importDeps(app, actor.user), actor);
};

/** Root withdraws the permission note that applies to an imported submission (154). */
export const withdrawImportPermission = async (
  headers: Headers,
  submissionId: string,
  app: AppAuth = getAppAuth(),
) => {
  const actor = await actorOf(headers, app);
  return service.withdrawImportPermission(await importDeps(app, actor.user), actor, submissionId);
};

/** A permission note's proof (154), for root and the item's moderators only. */
export const importPermissionProof = async (
  headers: Headers,
  submissionId: string,
  app: AppAuth = getAppAuth(),
) => {
  const actor = await actorOf(headers, app);
  return service.importPermissionProof(await importDeps(app, actor.user), actor, submissionId);
};
