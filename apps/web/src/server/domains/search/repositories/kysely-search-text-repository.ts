import type { Kysely } from "kysely";
import { toDbBoolean, toDbDate } from "../../../db/dates";
import type { Database } from "../../../db/schema";
import { upsert } from "../../../db/upsert";
import type { DatabaseDialect } from "../../../db/url";
import type { SearchTextRepository } from "./search-text-repository";

export const kyselySearchTextRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
): SearchTextRepository => ({
  put: async (versionId, text, at) => {
    await upsert(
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
  },
});
