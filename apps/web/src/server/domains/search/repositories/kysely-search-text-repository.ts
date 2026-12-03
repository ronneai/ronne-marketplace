import type { ItemType } from "@ronneai/core";
import type { Kysely } from "kysely";
import { bumpCatalogueRevision } from "../../../db/catalogue-revision";
import { toDbBoolean, toDbDate } from "../../../db/dates";
import { decodeJson } from "../../../db/json";
import { retryOnDeadlock } from "../../../db/locks";
import type { Database } from "../../../db/schema";
import { upsert } from "../../../db/upsert";
import type { DatabaseDialect } from "../../../db/url";
import type { SearchText } from "../models/search-text";
import type { SearchTextRepository } from "./search-text-repository";

const write = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
  versionId: string,
  text: SearchText,
  at: Date,
) =>
  upsert(
    db,
    dialect,
    "search_texts",
    {
      version_id: versionId,
      files: JSON.stringify(text.files),
      files_indexed: text.filesIndexed,
      files_skipped: text.filesSkipped,
      truncated: toDbBoolean(text.truncated, dialect),
      created_at: toDbDate(at, dialect),
    },
    ["version_id"],
    ["files", "files_indexed", "files_skipped", "truncated", "created_at"],
  ).execute();

export const kyselySearchTextRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
): SearchTextRepository => {
  const withoutText = () =>
    db
      .selectFrom("item_versions")
      .leftJoin("search_texts", "search_texts.version_id", "item_versions.id")
      .where("search_texts.version_id", "is", null);
  return {
    put: async (versionId, text, at) => {
      await write(db, dialect, versionId, text, at);
    },
    countWithoutText: async () => {
      const row = await withoutText()
        .select((eb) => eb.fn.countAll<number | string>().as("n"))
        .executeTakeFirst();
      return Number(row?.n ?? 0);
    },
    versionsWithoutText: async (limit) => {
      const rows = await withoutText()
        .innerJoin("items", "items.id", "item_versions.item_id")
        .select([
          "item_versions.id",
          "items.type",
          "item_versions.manifest",
          "item_versions.artifact_path",
          "item_versions.sha256",
        ])
        .orderBy("item_versions.id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        id: row.id,
        type: row.type as ItemType,
        manifest: decodeJson<Record<string, unknown>>(row.manifest) ?? {},
        artifactPath: row.artifact_path,
        sha256: row.sha256,
      }));
    },
    putBatch: async (rows, at) => {
      if (rows.length === 0) return;
      // Two processes backfilling at once write the same rows: run again on a deadlock.
      await retryOnDeadlock(() =>
        db.transaction().execute(async (trx) => {
          for (const row of rows) await write(trx, dialect, row.versionId, row.text, at);
          await bumpCatalogueRevision(trx);
        }),
      );
    },
  };
};
