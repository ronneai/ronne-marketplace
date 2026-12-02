import { type Kysely, sql } from "kysely";
import { serverVersion } from "../../../db/checks";
import { MIGRATION_TABLE } from "../../../db/migrate";
import type { Database } from "../../../db/schema";
import { databaseSize } from "../../../db/size";
import type { DatabaseDialect } from "../../../db/url";
import { jobStatus } from "../../../jobs/run-job";
import type { SystemRepository } from "./system-repository";

export const kyselySystemRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
): SystemRepository => ({
  dialect,

  serverVersion: () => serverVersion(db, dialect),

  size: () => databaseSize(db as Kysely<unknown>, dialect),

  migrations: async () => {
    // Kysely's own table, outside the typed schema; the names sort in the order they ran.
    const { rows } = await sql<{ applied: unknown; latest: string | null }>`
      select count(*) as applied, max(name) as latest from ${sql.table(MIGRATION_TABLE)}
    `.execute(db);
    const row = rows[0];
    return { applied: Number(row?.applied ?? 0), latest: row?.latest ?? null };
  },

  publishedVersions: async () => {
    const row = await db
      .selectFrom("item_versions")
      .select((eb) => [
        eb.fn.countAll<string | number | bigint>().as("versions"),
        eb.fn.sum<string | number | bigint | null>("size").as("bytes"),
      ])
      .executeTakeFirst();
    return { versions: Number(row?.versions ?? 0), bytes: Number(row?.bytes ?? 0) };
  },

  jobStatus: (name) => jobStatus({ db, dialect }, name),
});
