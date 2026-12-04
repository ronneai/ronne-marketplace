import { normalizeWorkspaceName } from "@ronneai/core";
import type { Kysely } from "kysely";
import { decodeJson } from "../../../db/json";
import type { Database } from "../../../db/schema";
import type { DatabaseDialect } from "../../../db/url";
import type { Viewer } from "../../workspaces/models/viewer";
import { inListedWorkspace, inVisibleWorkspace } from "../../workspaces/repositories/visible";
import type { SearchTextFile } from "../models/search-text";
import type { SearchViewRepository } from "./search-view-repository";

/**
 * The search's two visibility checks (142, Decision 4), from the rules every list uses
 * (`visible.ts`): the workspaces passed to the engine, and the hits read again through the
 * catalogue with the same viewer, so an index a step behind can't show what the database wouldn't.
 */
export const kyselySearchViewRepository = (
  db: Kysely<Database>,
  _dialect: DatabaseDialect,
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

  visibleItemIds: async (ids, workspaceIds) => {
    if (ids.length === 0 || workspaceIds.length === 0) return new Set();
    // As the catalogue's own reads (`listed()`): a listed version, in a workspace the viewer sees;
    // and in one of the workspaces this search allows, so root's unnamed search leaves out an item
    // just moved into another user's personal workspace, and a named one keeps to that workspace.
    const rows = await db
      .selectFrom("items")
      .innerJoin("scopes", "scopes.id", "items.scope_id")
      .innerJoin("item_versions", "item_versions.id", "items.listed_version_id")
      .select("items.id")
      .where("items.id", "in", ids)
      .where("scopes.workspace_id", "in", workspaceIds)
      .where(inVisibleWorkspace(viewer, "scopes.workspace_id"))
      .execute();
    return new Set(rows.map((row) => row.id));
  },

  listedTexts: async (ids) => {
    const found = new Map<string, SearchTextFile[]>();
    if (ids.length === 0 || (!viewer.root && viewer.workspaceIds.length === 0)) return found;
    const rows = await db
      .selectFrom("items")
      .innerJoin("scopes", "scopes.id", "items.scope_id")
      .innerJoin("search_texts", "search_texts.version_id", "items.listed_version_id")
      .select(["items.id", "search_texts.files"])
      .where("items.id", "in", ids)
      .where(inVisibleWorkspace(viewer, "scopes.workspace_id"))
      .execute();
    for (const row of rows) found.set(row.id, decodeJson<SearchTextFile[]>(row.files) ?? []);
    return found;
  },
});
