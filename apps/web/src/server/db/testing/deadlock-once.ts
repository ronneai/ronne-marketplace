import type { KyselyPlugin } from "kysely";
import type { Db } from "../create-db";

/**
 * `db` whose next `times` inserts into `table` fail as MariaDB's deadlock (1213) does, before they
 * reach the database: a race test's losing case, made to happen every run on every database
 * (docs/knowledge/race-tests-on-mysql.md). `thrown()` says how many it failed.
 */
export const deadlockOnInsert = (db: Db, table: string, times = 1) => {
  let thrown = 0;
  const plugin: KyselyPlugin = {
    transformQuery: ({ node }) => {
      const into =
        node.kind === "InsertQueryNode"
          ? (node as { into?: { table?: { identifier?: { name?: string } } } }).into?.table
              ?.identifier?.name
          : undefined;
      if (into === table && thrown < times) {
        thrown++;
        throw Object.assign(new Error("Deadlock found when trying to get lock"), {
          code: "ER_LOCK_DEADLOCK",
          errno: 1213,
        });
      }
      return node;
    },
    transformResult: async ({ result }) => result,
  };
  return { db: db.withPlugin(plugin) as Db, thrown: () => thrown };
};
