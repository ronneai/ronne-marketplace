# 144 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 2 — The `search_texts` migration

Witnessed: 2026-12-02 23:10 EST, by a fresh agent (adversarial). Commit: 7490d520. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The migration's db tests pass on SQLite | no | confirmed | `pnpm --filter @ronneai/web exec vitest run --project db src/server/db/migrations/0053_search_texts.db.test.ts src/server/db/migrate.db.test.ts src/server/db/dump.db.test.ts` → 3 files, 19 passed |
| 2 | …and on PostgreSQL 15, MySQL 8.4 and MariaDB 10.11 | no | confirmed | `pnpm test:db:up`, then `pnpm test:db:{postgres,mysql,mariadb}` with the same 3 files → 19 passed on each |
| 3 | `migrations.guard.test.ts` passes | no | confirmed | `vitest run src/server/db/migrations/migrations.guard.test.ts` → 54 passed. The FK is table-level (`addForeignKeyConstraint`, 0053_search_texts.ts:21), and `SHOW CREATE TABLE` on MySQL and MariaDB shows `CONSTRAINT search_texts_version_fk` |
| 4 | One migration creates `search_texts` with the six columns: `version_id` PK, `files` large text, `files_indexed`, `files_skipped`, `truncated` boolean, `created_at` timestamp | no | confirmed | probe `readSchema` per dialect. SQLite: varchar(26)/text/integer/integer/integer/text. PG: character varying/text/integer/integer/boolean/timestamptz. MySQL and MariaDB: varchar(26)/longtext/int/int/tinyint(1)/datetime(3), all utf8mb4. PK (`version_id`) on all four. Registered as `0053_search_texts` (migrations/index.ts:113); in schema.ts (`SearchTextTable`) and MVP.md's table list |
| 5 | The FK goes to `item_versions` with cascade on every dialect | no | confirmed | "goes with its version" passes on 4 DBs: `foreignKeys` shows CASCADE, and deleting the version removes the row. Mutation (cascade removed, MySQL) → that test fails. Probe: an insert, or an update, to a missing version id is refused on all 4 |
| 6 | `files` holds 512 KiB of text after worst-case JSON escaping on every dialect (past MySQL's 64 KB `text`) | no | confirmed | probe: 512 KiB of `\u0001` (6x escaped, over 3 MiB of JSON) and 128 Ki `🚀` (2 MiB UTF-8) round-trip byte for byte on SQLite, PG, MySQL and MariaDB. Mutation `t.longText()` → `t.text()` on MySQL → 3 tests fail with `Data too long for column 'files'` |
| 7 | `files` as JSON avoids PostgreSQL's NUL refusal; non-BMP text survives | no | confirmed | probe: a raw NUL in `files` → PG `invalid byte sequence for encoding "UTF8": 0x00` (SQLite and MySQL accept it). A JSON-escaped `\u0000`, a lone surrogate (`\ud800`) and a path `dir/é🚀.md` read back identical on all 4 |
| 8 | `truncated` is a boolean that round-trips true and false on each dialect | no | confirmed | probe and committed test: `toDbBoolean(true/false)` reads back as 1/0 on SQLite, PG (boolean), MySQL and MariaDB (tinyint(1)) |
| 9 | One row per version; text and counts required | no | confirmed | committed test: a duplicate `version_id` and a missing `files` are refused, on 4 DBs. `information_schema` shows NOT NULL for every non-PK column on PG and MySQL |
| 10 | Restore (099): `search_texts` is dumped like any table, and restored rows come back as they were | no | confirmed | scratch copy of `backup/restore.db.test.ts` seeded with 2 `search_texts` rows (one of 983,122 chars with `\u0001`, quotes, backslashes, `🚀`, an escaped NUL, truncated=1; one short, truncated=0): "restores a SQLite archive into an empty database of this kind" and "restores this kind's archive into a new SQLite file" pass on SQLite, PG, MySQL and MariaDB, with 2 rows and truncated `[1, 0]`. dump.ts reads tables by introspection, so it needs no table list |

**Overall:** met: every claim holds on SQLite, PostgreSQL 15, MySQL 8.4 and MariaDB 10.11, including a 3 MiB worst-case JSON row, NUL and non-BMP text, the cascade and a backup/restore round trip in both directions.

Remarks: on SQLite, a varchar primary key declared without `notNull()` accepts NULL; every primary key in the repository is declared that way, so it isn't 0053's (a guard for it would be a separate change). Row 6's worst case is now a test in `0053_search_texts.db.test.ts` (passing on all four databases); row 10 stays covered by the probe only.
