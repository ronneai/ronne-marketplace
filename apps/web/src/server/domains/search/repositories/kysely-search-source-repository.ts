import { formatItemName, type ItemType } from "@ronneai/core";
import type { Kysely } from "kysely";
import { catalogueRevision } from "../../../db/catalogue-revision";
import { decodeJson } from "../../../db/json";
import type { Database } from "../../../db/schema";
import { fingerprintOf } from "../models/search";
import { capFiles, type SearchTextFile } from "../models/search-text";
import type { SearchSourceRepository } from "./search-source-repository";

/**
 * Every item with a listed version, whatever its workspace: who may find it is decided per search
 * (093, 114), and every hit is read again through the catalogue with the viewer (142, Decision 4).
 */
export const kyselySearchSourceRepository = (
  db: Kysely<Database>,
  options: { contents: boolean; maxBytes?: number } = { contents: true },
): SearchSourceRepository => ({
  revision: () => catalogueRevision(db),

  listedPage: async (after, size) => {
    let query = db
      .selectFrom("items")
      .innerJoin("scopes", "scopes.id", "items.scope_id")
      .innerJoin("workspaces", "workspaces.id", "scopes.workspace_id")
      .innerJoin("item_versions", "item_versions.id", "items.listed_version_id")
      .leftJoin("search_texts", "search_texts.version_id", "item_versions.id")
      .select([
        "search_texts.created_at as text_at",
        "items.id",
        "items.name",
        "items.type",
        "scopes.name as scope_name",
        "workspaces.id as workspace_id",
        "workspaces.name as workspace_name",
        "item_versions.id as version_id",
        "item_versions.description",
        "item_versions.keywords",
      ])
      .orderBy("items.id")
      .limit(size);
    if (after !== null) query = query.where("items.id", ">", after);
    const rows = await query.execute();
    if (rows.length === 0) return [];

    const aliases = new Map<string, string[]>();
    for (const row of await db
      .selectFrom("item_aliases")
      .select(["item_id", "name"])
      .where(
        "item_id",
        "in",
        rows.map((row) => row.id),
      )
      .orderBy("name")
      .execute())
      aliases.set(row.item_id, [...(aliases.get(row.item_id) ?? []), row.name]);

    return rows.map((row) => {
      const document = {
        id: row.id,
        name: formatItemName({
          workspace: row.workspace_name,
          scope: row.scope_name,
          name: row.name,
        }),
        aliases: aliases.get(row.id) ?? [],
        type: row.type as ItemType,
        description: row.description ?? "",
        keywords: row.keywords ? row.keywords.split(" ").filter(Boolean) : [],
        workspaceId: row.workspace_id,
      };
      // Whether the text is in, when contents are searched: a version the backfill reaches later
      // changes its fingerprint, so the next update indexes its contents (144).
      const contentsKey = options.contents ? String(row.text_at ?? "none") : null;
      return {
        ...document,
        versionId: row.version_id,
        fingerprint: fingerprintOf(document, row.version_id, contentsKey),
      };
    });
  },

  contents: async (versionIds) => {
    const found = new Map<string, string>();
    if (!options.contents || versionIds.length === 0) return found;
    const rows = await db
      .selectFrom("search_texts")
      .select(["version_id", "files"])
      .where("version_id", "in", versionIds)
      .execute();
    for (const row of rows)
      found.set(
        row.version_id,
        // Cut to today's cap: a row written under a higher one indexes no more than it allows.
        capFiles(decodeJson<SearchTextFile[]>(row.files) ?? [], options.maxBytes ?? Infinity)
          .map((file) => file.text)
          .join("\n"),
      );
    return found;
  },
});
