import { type Kysely, sql } from "kysely";
import type { DatabaseDialect } from "./url";

/**
 * The database's size in bytes, for Admin › System (202), or null when the database won't say
 * (a MySQL user without rights on `information_schema` sees no rows). SQLite: its pages; PostgreSQL:
 * `pg_database_size`; MySQL and MariaDB: the data and indexes of the schema's tables.
 */
export const databaseSize = async (
  db: Kysely<unknown>,
  dialect: DatabaseDialect,
): Promise<number | null> => {
  const query =
    dialect === "sqlite"
      ? sql<{
          size: unknown;
        }>`select page_count * page_size as size from pragma_page_count(), pragma_page_size()`
      : dialect === "postgres"
        ? sql<{ size: unknown }>`select pg_database_size(current_database()) as size`
        : sql<{
            size: unknown;
          }>`select sum(data_length + index_length) as size from information_schema.tables where table_schema = database()`;
  const { rows } = await query.execute(db);
  const value = rows[0]?.size;
  if (value === null || value === undefined) return null;
  const size = Number(value);
  return Number.isFinite(size) && size >= 0 ? size : null;
};
