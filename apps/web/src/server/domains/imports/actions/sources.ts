import { type AppAuth, getAppAuth } from "../../identity/repositories/auth-instance";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { kyselySourceListingRepository } from "../repositories/kysely-source-listing-repository";
import type { ImportActor } from "../services/imports";
import * as service from "../services/sources";
import { actorOf, importDeps } from "./imports";

/** 154's import dependencies, with import sources' listings (201). */
const deps = async (app: AppAuth, user: ImportActor["user"]): Promise<service.SourceDeps> => ({
  ...(await importDeps(app, user)),
  listings: kyselySourceListingRepository(app.db, app.dialect),
});

/** Sources (`/sources`): root's read repositories with their last read and counts (201). */
export const sourcesPage = async (headers: Headers, app: AppAuth = getAppAuth()) => {
  const actor = await actorOf(headers, app);
  return service.sourcesPage(await deps(app, actor.user), actor);
};

/** A source (`/sources/<id>`): its items as last read, filtered, searched and paged (201). */
export const sourcePage = async (
  headers: Headers,
  repositoryId: string,
  query: service.SourceQuery,
  app: AppAuth = getAppAuth(),
) => {
  const actor = await actorOf(headers, app);
  return service.sourcePage(await deps(app, actor.user), actor, repositoryId, query);
};

/** Refresh: reads the source again, one of the person's 60 looks an hour (201). */
export const refreshSource = async (
  headers: Headers,
  repositoryId: string,
  app: AppAuth = getAppAuth(),
) => {
  const actor = await actorOf(headers, app);
  return service.refreshSource(await deps(app, actor.user), actor, repositoryId);
};

/** Import… from a source: the items `/import` opens with, each checked again (201). */
export const sourceHandoff = async (
  headers: Headers,
  repositoryId: string,
  keys: readonly string[],
  app: AppAuth = getAppAuth(),
) => {
  const actor = await actorOf(headers, app);
  return service.sourceHandoff(await deps(app, actor.user), actor, repositoryId, keys);
};

/** Whether the sidebar shows Sources (201) to the signed-in user: reads the import settings only. */
export const mayBrowseSources = async (user: ImportActor["user"], app: AppAuth = getAppAuth()) =>
  service.mayBrowseSources(
    { settings: kyselySettingsRepository(app.db, app.dialect) },
    { user, ip: null },
  );
