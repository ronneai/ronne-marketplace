import { loadConfig } from "../../../config";
import { isomorphicGitRemote } from "../../../git/isomorphic-git-remote";
import { parseAllowedHosts, type Resolver } from "../../../net/endpoint";
import { jsonGet } from "../../../net/json-get";
import { getCurrentUser } from "../../identity/actions/session";
import { clientIp } from "../../identity/models/client-ip";
import { type AppAuth, getAppAuth } from "../../identity/repositories/auth-instance";
import { systemResolver } from "../../scans/services/system-resolver";
import { kyselyGitRepositoryRepository } from "../repositories/kysely-git-repository-repository";
import * as service from "../services/git-repositories";

/**
 * Git repositories (152), for Admin › Settings › Git repositories and for 153 and 154. Thin: they
 * wire the dependencies; the service checks everything.
 */
const deps = ({ db, dialect }: AppAuth, resolve: Resolver = systemResolver()): service.GitDeps => {
  const config = loadConfig();
  return {
    repo: kyselyGitRepositoryRepository(db, dialect),
    authSecret: config.authSecret ?? null,
    allowedHosts: parseAllowedHosts(config.gitHosts),
    resolve,
    remote: (target) => isomorphicGitRemote(target),
    jsonGet: jsonGet(),
  };
};

const actor = async (headers: Headers, app: AppAuth): Promise<service.GitActor> => ({
  user: await getCurrentUser(headers, app),
  ip: clientIp(headers, app.trustProxy),
});

export const listGitRepositories = async (headers: Headers, app: AppAuth = getAppAuth()) =>
  service.listGitRepositories(deps(app), await actor(headers, app));

export const addGitRepository = async (
  headers: Headers,
  input: service.GitRepositoryInput,
  app: AppAuth = getAppAuth(),
) => service.addGitRepository(deps(app), await actor(headers, app), input);

export const updateGitRepository = async (
  headers: Headers,
  id: string,
  input: service.GitRepositoryInput,
  app: AppAuth = getAppAuth(),
) => service.updateGitRepository(deps(app), await actor(headers, app), id, input);

export const removeGitRepository = async (
  headers: Headers,
  id: string,
  app: AppAuth = getAppAuth(),
) => service.removeGitRepository(deps(app), await actor(headers, app), id);

/** Test connection (152): the form as it is, with the typed or the kept token. Root only. */
export const testGitConnection = async (
  headers: Headers,
  input: service.GitRepositoryInput,
  id: string | null,
  app: AppAuth = getAppAuth(),
) => service.testGitConnection(deps(app), await actor(headers, app), input, id);

/** The repository's visibility read from its host again (4b), for 153's job (no signed-in person). */
export const readGitVisibility = async (id: string, app: AppAuth = getAppAuth()) =>
  service.readGitVisibility(deps(app), id);

/** The git client for a repository, for 153's pushes and 154's imports (no signed-in person). */
export const gitRemoteFor = async (id: string, app: AppAuth = getAppAuth()) =>
  service.gitRemoteFor(deps(app), id);
