import type { Kysely } from "kysely";
import { columnTypes } from "../column-types";
import type { DatabaseDialect } from "../url";
import type { AppMigration } from "./types";

/**
 * The fingerprint of an imported item's own files at the commit read (feature 201): the sha256 the
 * import source's listing keeps for each item too, so a source's page can say an imported item
 * *Changed at the source* only when that item's files did, not when anything else in the
 * repository moved. Null for imports made before it: they never show the state.
 */
export const itemImportFingerprints: AppMigration = (dialect: DatabaseDialect) => ({
  async up(db: Kysely<unknown>) {
    const t = columnTypes(dialect);
    await db.schema
      .alterTable("item_imports")
      .addColumn("source_fingerprint", t.string(64))
      .execute();
  },
});
