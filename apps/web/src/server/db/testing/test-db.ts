import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { decodeTime } from "ulid";
import { createDb, type Db } from "../create-db";
import { newId } from "../ids";
import { MIGRATION_LOCK_TABLE, MIGRATION_TABLE, migrateToLatest } from "../migrate";
import { type DatabaseDialect, parseDatabaseUrl } from "../url";

export type TestDb = {
  db: Db;
  dialect: DatabaseDialect;
  /** The database's URL, for code under test that opens its own connection. */
  url: string;
  cleanup: () => Promise<void>;
};

/** Migrations' own bookkeeping: never emptied. */
const KEPT = new Set([MIGRATION_TABLE, MIGRATION_LOCK_TABLE]);

/** Leftover test databases older than this are dropped when a run starts (interrupted runs). */
const STALE_MS = 2 * 60 * 60 * 1000;

/**
 * The run's id, set by the global setup (`startTestDbRun`). With it, a worker keeps its migrated
 * database from one test file to the next instead of migrating one per file: on CI's MySQL that
 * was about 4 seconds a file, 60% of the run. Without it (a script calling `createTestDb()`), each
 * file migrates its own, as before.
 */
const RUN_ENV = "RONNE_TEST_DB_RUN";
const PREFIX = "ronne_test_";
/** `ronne_test_<ULID>`: the ULID's time says when it was made (a run's databases share the run's). */
const ULID_LENGTH = 26;

const runId = () => process.env[RUN_ENV] || null;

/**
 * Where a worker leaves the name of its database, put back to just migrated, for its next file.
 * A file takes the name away while it uses the database, so one that stops halfway leaves none and
 * the next file migrates a new one; the run's teardown drops them all.
 */
const keptFile = (run: string) =>
  join(tmpdir(), "ronne-test-dbs", run, `worker-${process.env.VITEST_POOL_ID ?? process.pid}`);

/**
 * One migrated database per worker on a server (112): migrating a new database for every test
 * made MySQL's run three times PostgreSQL's (DDL is slow there). Each `createTestDb()` after the
 * first puts it back to just migrated: tables emptied, the rows the migrations inserted (such as
 * the `global` workspace) put back, and, if a test changed the schema, dropped and migrated again.
 * Each test gets a new connection pool, closed by its `cleanup()`, so nothing a test sets on a
 * connection reaches the next. After the file, `releaseSharedTestDb()` (`db-setup.ts`) puts it
 * back to just migrated for the worker's next file, so a worker migrates once per run, not once
 * per file; the run's teardown drops it.
 *
 * A test must end every transaction it starts: one left open holds its connection and locks, so
 * the next test gets a newly migrated database, and that one is left to the next run (a warning
 * names it).
 *
 * Two calls in one test file without `fresh: true` give the same database: the second empties it
 * and closes the first one's pool (a handle from `beforeAll` too). A test that needs two at once,
 * or one for the whole file, asks for `fresh: true`. A transaction a test leaves open for
 * ever still blocks the next reset, as it blocked the old drop: a bug in that test.
 */
type Shared = {
  name: string;
  url: string;
  dialect: DatabaseDialect;
  admin: Db;
  schema: string;
  tables: string[];
  baseline: { table: string; rows: Record<string, unknown>[] }[];
  /** The pools handed to tests and not closed yet: closed before the next reset and the drop. */
  pools: Set<Db>;
  /** A pool didn't close: a test left a transaction open, which holds its connection (and locks). */
  stuck?: boolean;
};

/** How long a pool gets to close before it counts as held by a transaction nobody ended. */
const CLOSE_MS = 2_000;

/** Closes a pool; false when it doesn't close in time, and it's left to itself. */
const closed = (pool: Db) =>
  Promise.race([
    pool.destroy().then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), CLOSE_MS).unref()),
  ]);
let shared: Shared | null = null;

/** Closes the pools tests left open on the shared database, the app's cached one included. */
const closePools = async (state: Shared) => {
  for (const pool of [...state.pools]) {
    state.pools.delete(pool);
    if (!(await closed(pool))) state.stuck = true;
  }
  // `getAppDb(url)` keeps one pool per URL on globalThis (db/instance.ts): code under test reaches
  // the shared database through it too, so it goes as well, and opens anew when next used.
  const cached = (globalThis as { __ronneDbPools?: Map<string, { db: Db }> }).__ronneDbPools;
  const app = cached?.get(state.url);
  if (app) {
    cached?.delete(state.url);
    if (!(await closed(app.db))) state.stuck = true;
  }
};

/** The URL of database `name` on the server of `baseUrl`. */
const urlOf = (baseUrl: string, name: string) => {
  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  return url.toString();
};

/**
 * A new, empty database on the server of `baseUrl`; `admin` (a pool on the server) drops it. A
 * run's shared ones are `ronne_test_<run>_<id>`, so its teardown finds them.
 */
const serverDb = async (baseUrl: string, dialect: DatabaseDialect, run: string | null = null) => {
  const id = newId().toLowerCase();
  const name = run ? `${PREFIX}${run}_${id.slice(-10)}` : `${PREFIX}${id}`;
  const admin = createDb(baseUrl).db;
  await sql`create database ${sql.id(name)}`.execute(admin);
  return { name, url: urlOf(baseUrl, name), dialect, admin };
};

/** The rows of a query as sorted JSON: a part of the schema's fingerprint. */
const rowsOf = async (db: Db, query: ReturnType<typeof sql>) =>
  ((await query.execute(db)).rows as Record<string, unknown>[])
    .map((row) => JSON.stringify(row))
    .sort();

/**
 * What a test mustn't have changed: every table and view with its columns, and the indexes,
 * constraints (foreign keys included) and triggers, and the database's own settings.
 */
const schemaOf = async (db: Db, dialect: DatabaseDialect) => {
  const tables = (await db.introspection.getTables())
    .map((t) => ({
      name: t.name,
      view: t.isView,
      columns: t.columns.map((c) => `${c.name}:${c.dataType}:${c.isNullable}`).sort(),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const extra =
    dialect === "postgres"
      ? {
          indexes: await rowsOf(
            db,
            sql`select indexname, indexdef from pg_indexes where schemaname = 'public'`,
          ),
          constraints: await rowsOf(
            db,
            sql`select conname, pg_get_constraintdef(oid) as def from pg_constraint where connamespace = 'public'::regnamespace`,
          ),
          triggers: await rowsOf(db, sql`select tgname from pg_trigger where not tgisinternal`),
          settings: await rowsOf(
            db,
            sql`select setconfig from pg_db_role_setting where setdatabase = (select oid from pg_database where datname = current_database())`,
          ),
        }
      : {
          indexes: await rowsOf(
            db,
            sql`select table_name, index_name, column_name, non_unique from information_schema.statistics where table_schema = database()`,
          ),
          constraints: await rowsOf(
            db,
            sql`select table_name, constraint_name, constraint_type from information_schema.table_constraints where table_schema = database()`,
          ),
          triggers: await rowsOf(
            db,
            sql`select trigger_name from information_schema.triggers where trigger_schema = database()`,
          ),
          settings: await rowsOf(
            db,
            sql`select default_character_set_name, default_collation_name from information_schema.schemata where schema_name = database()`,
          ),
        };
  return JSON.stringify({ tables, ...extra });
};

/**
 * What each test starts from, read from a database just migrated: its tables, the rows the
 * migrations left and the schema's fingerprint.
 */
const describeDb = async (
  created: Pick<Shared, "name" | "url" | "dialect" | "admin">,
  migrate: boolean,
): Promise<Shared> => {
  const { dialect } = created;
  const { db } = createDb(created.url);
  try {
    if (migrate) await migrateToLatest(db, dialect);
    const tables = (await db.introspection.getTables())
      .filter((t) => !t.isView && !KEPT.has(t.name))
      .map((t) => t.name);
    const baseline: Shared["baseline"] = [];
    for (const table of tables) {
      const rows = (await db
        .selectFrom(table as never)
        .selectAll()
        .execute()) as Record<string, unknown>[];
      if (rows.length > 0) baseline.push({ table, rows });
    }
    return { ...created, schema: await schemaOf(db, dialect), tables, baseline, pools: new Set() };
  } finally {
    await db.destroy();
  }
};

/** Migrated, with the rows the migrations left: what each test starts from. */
const prepare = async (baseUrl: string, dialect: DatabaseDialect): Promise<Shared> =>
  describeDb(await serverDb(baseUrl, dialect, runId()), true);

/**
 * The database this worker's last file left just migrated, if it left one: taken, so a file that
 * stops halfway can't hand a used database to the next.
 */
const takeKept = async (baseUrl: string, dialect: DatabaseDialect): Promise<Shared | null> => {
  const run = runId();
  if (!run) return null;
  let name: string;
  try {
    name = readFileSync(keptFile(run), "utf8").trim();
  } catch {
    return null;
  }
  rmSync(keptFile(run), { force: true });
  const admin = createDb(baseUrl).db;
  try {
    return await describeDb({ name, url: urlOf(baseUrl, name), dialect, admin }, false);
  } catch {
    // Gone (dropped by hand, say): a new one is migrated instead.
    await admin.destroy();
    return null;
  }
};

/**
 * Drops a leftover test database, even if something still holds a connection to it (PostgreSQL
 * refuses that otherwise; `with (force)` is in every supported version, 13 and later).
 */
const dropDatabase = (admin: Db, dialect: DatabaseDialect, name: string) =>
  dialect === "postgres"
    ? sql`drop database if exists ${sql.id(name)} with (force)`.execute(admin)
    : sql`drop database if exists ${sql.id(name)}`.execute(admin);

/**
 * Drops a shared database, after the pools tests left open on it, then its server pool; forced,
 * so a connection something else still holds (a transaction a test never ended) can't keep it.
 */
const drop = async (state: Shared) => {
  await closePools(state);
  if (state.stuck) {
    // Forcing it would end that connection under its pool, an error nothing here can catch: it's
    // left, and the next run's global setup drops it (dropStaleTestDbs).
    // Straight to stderr: Vitest hides a passing file's console output.
    process.stderr.write(
      `${state.name}: a test left a transaction open on it (await every transaction), so it's left for the next run to drop.\n`,
    );
    await state.admin.destroy();
    return;
  }
  try {
    // Plain first: PostgreSQL waits a few seconds for the connections just closed to go, where
    // forcing would end them under their pool and raise errors nothing catches.
    await sql`drop database if exists ${sql.id(state.name)}`.execute(state.admin);
  } catch (error) {
    // 55006: still in use by a connection nobody closed.
    if ((error as { code?: string }).code !== "55006") throw error;
    await dropDatabase(state.admin, state.dialect, state.name);
  }
  await state.admin.destroy();
};

/**
 * Back to just migrated, on a pool of its own that's closed after: every table emptied, the
 * migrations' rows put back. False when a test changed the schema: then it's migrated afresh.
 */
const reset = async (state: Shared): Promise<boolean> => {
  await closePools(state);
  // Its locks would hold the reset up: the next test gets a database of its own instead.
  if (state.stuck) return false;
  const { db } = createDb(state.url);
  try {
    if ((await schemaOf(db, state.dialect)) !== state.schema) return false;
    await db.connection().execute(async (connection) => {
      // Foreign keys aren't checked while tables are emptied and the rows go back in (the test
      // user is a superuser on PostgreSQL). `delete`, not `truncate`: on tables this small,
      // PostgreSQL's truncate took 179 ms a reset against 47 ms (it replaces every table's files).
      if (state.dialect === "postgres")
        await sql`set session_replication_role = replica`.execute(connection);
      else await sql`set foreign_key_checks = 0`.execute(connection);
      for (const table of state.tables) await sql`delete from ${sql.id(table)}`.execute(connection);
      for (const { table, rows } of state.baseline)
        await connection
          .insertInto(table as never)
          .values(rows as never)
          .execute();
    });
    return true;
  } finally {
    // The connection that turned checks off goes with the pool.
    await db.destroy();
  }
};

/** Drops this file's shared database, if one was made. */
const dropSharedTestDb = async () => {
  const done = shared;
  shared = null;
  if (done) await drop(done);
};

/**
 * After each file (`db-setup.ts`): during a run, the shared database is put back to just migrated
 * and left to this worker's next file; otherwise, or when it can't be put back, it's dropped.
 */
export const releaseSharedTestDb = async () => {
  const done = shared;
  shared = null;
  if (!done) return;
  const run = runId();
  if (run && (await reset(done))) {
    await done.admin.destroy();
    mkdirSync(join(keptFile(run), ".."), { recursive: true });
    writeFileSync(keptFile(run), done.name);
    return;
  }
  await drop(done);
};

/**
 * The global setup's start of a run, on a server: names the run, so workers keep their databases
 * across files. Returns the teardown, which drops every database of the run.
 */
export const startTestDbRun = (baseUrl = process.env.TEST_DATABASE_URL ?? "") => {
  if (!baseUrl || parseDatabaseUrl(baseUrl).dialect === "sqlite") return async () => {};
  const run = newId().toLowerCase();
  // Set before the workers start, so each one has it.
  process.env[RUN_ENV] = run;
  return async () => {
    const { dialect } = parseDatabaseUrl(baseUrl);
    const admin = createDb(baseUrl).db;
    try {
      // The workers are gone, so nothing holds a connection to these any more.
      for (const name of await testDbNames(admin, dialect))
        if (name.startsWith(`${PREFIX}${run}_`)) await dropDatabase(admin, dialect, name);
    } finally {
      await admin.destroy();
      rmSync(join(tmpdir(), "ronne-test-dbs", run), { recursive: true, force: true });
    }
  };
};

/** The names of the test databases on the server of `admin`. */
const testDbNames = async (admin: Db, dialect: DatabaseDialect) =>
  dialect === "postgres"
    ? (
        await sql<{
          name: string;
        }>`select datname as name from pg_database where datname like 'ronne_test_%'`.execute(admin)
      ).rows.map((r) => r.name)
    : (
        await sql<{
          name: string;
        }>`select schema_name as name from information_schema.schemata where schema_name like 'ronne_test_%'`.execute(
          admin,
        )
      ).rows.map((r) => r.name);

/**
 * Drops test databases left by runs that were interrupted (older than two hours, by the time in
 * their id), so they don't pile up on a server; the db project's global setup runs it.
 */
export const dropStaleTestDbs = async (baseUrl = process.env.TEST_DATABASE_URL ?? "") => {
  if (!baseUrl || parseDatabaseUrl(baseUrl).dialect === "sqlite") return;
  const { dialect } = parseDatabaseUrl(baseUrl);
  const admin = createDb(baseUrl).db;
  try {
    for (const name of await testDbNames(admin, dialect)) {
      let made: number;
      try {
        // A run's shared database carries the run's id first, then its own.
        made = decodeTime(name.slice(PREFIX.length, PREFIX.length + ULID_LENGTH).toUpperCase());
      } catch {
        continue;
      }
      if (Date.now() - made > STALE_MS) await dropDatabase(admin, dialect, name);
    }
  } finally {
    await admin.destroy();
  }
};

/**
 * A database for one test. Reads TEST_DATABASE_URL:
 * - unset: in-memory SQLite, new each time;
 * - `file:…`: a new SQLite file in a temp folder;
 * - MySQL or PostgreSQL: the file's shared database, migrated once and back to just migrated for
 *   each test; with `{ migrate: false }` or `{ fresh: true }`, a new database `ronne_test_<id>`
 *   of its own, dropped by `cleanup()`, so a test can hold two at once.
 */
export const createTestDb = async (
  options: { migrate?: boolean; fresh?: boolean } = {},
): Promise<TestDb> => {
  const baseUrl = process.env.TEST_DATABASE_URL || "file::memory:";
  const { dialect } = parseDatabaseUrl(baseUrl);
  const migrate = options.migrate ?? true;

  if (dialect !== "sqlite" && migrate && !options.fresh) {
    if (shared && !(await reset(shared))) await dropSharedTestDb();
    // A file's first test takes the database this worker's last file left just migrated.
    shared ??= (await takeKept(baseUrl, dialect)) ?? (await prepare(baseUrl, dialect));
    // A pool of its own for this test; the database stays for the next one.
    const { db } = createDb(shared.url);
    const pools = shared.pools;
    pools.add(db);
    return {
      db,
      dialect,
      url: shared.url,
      cleanup: async () => {
        if (pools.delete(db)) await db.destroy();
      },
    };
  }

  let created: TestDb;
  if (dialect === "sqlite") {
    if (baseUrl === "file::memory:") {
      const { db } = createDb(baseUrl);
      created = { db, dialect, url: baseUrl, cleanup: () => db.destroy() };
    } else {
      const dir = mkdtempSync(join(tmpdir(), "ronne-test-"));
      const fileUrl = `file:${join(dir, "test.db")}`;
      const { db } = createDb(fileUrl);
      created = {
        db,
        dialect,
        url: fileUrl,
        cleanup: async () => {
          await db.destroy();
          rmSync(dir, { recursive: true, force: true });
        },
      };
    }
  } else {
    const fresh = await serverDb(baseUrl, dialect);
    const { db } = createDb(fresh.url);
    created = {
      db,
      dialect,
      url: fresh.url,
      cleanup: async () => {
        await db.destroy();
        await sql`drop database if exists ${sql.id(fresh.name)}`.execute(fresh.admin);
        await fresh.admin.destroy();
      },
    };
  }

  if (migrate) await migrateToLatest(created.db, dialect);
  return created;
};
