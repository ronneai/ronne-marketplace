import { normalizeWorkspaceName } from "@ronneai/core";
import type { Kysely } from "kysely";
import type { Database } from "../../../db/schema";
import type { DatabaseDialect } from "../../../db/url";
import { kyselyCatalogueRepository } from "../../items/repositories/kysely-catalogue-repository";
import type { Viewer } from "../../workspaces/models/viewer";
import { inListedWorkspace, inVisibleWorkspace } from "../../workspaces/repositories/visible";
import type { SearchViewRepository } from "./search-view-repository";

/**
 * The search's two visibility checks (142, Decision 4), from the rules every list uses
 * (`visible.ts`): the workspaces passed to the engine, and the hits read again through the
 * catalogue with the same viewer, so an index a step behind can't show what the database wouldn't.
 */
export const kyselySearchViewRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
  viewer: Viewer,
): SearchViewRepository => ({
  allowedWorkspaceIds: async (workspace) => {
    if (!viewer.root && viewer.workspaceIds.length === 0) return [];
    let query = db
      .selectFrom("workspaces")
      .select(["workspaces.id", "workspaces.name"])
      .where(inVisibleWorkspace(viewer, "workspaces.id"));
    const name = workspace === null ? "" : normalizeWorkspaceName(workspace);
    query = name
      ? query.where("workspaces.name", "=", name)
      : query.where(inListedWorkspace(viewer, "workspaces.id"));
    const rows = await query.execute();
    // Byte for byte: MySQL's collation would match a name in another case or with trailing spaces.
    return rows.filter((row) => !name || row.name === name).map((row) => row.id);
  },

  visibleItemIds: async (ids) =>
    new Set(
      (await kyselyCatalogueRepository(db, dialect, viewer).byIds(ids)).map((entry) => entry.id),
    ),
});
