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

## Task 5 — Contents in the index and the snippets

Witnessed: 2026-12-02 23:39 EST, by a fresh agent (adversarial). Commit: 51165678. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db and unit tests pass on SQLite, PostgreSQL 15, MySQL 8.4 and MariaDB 10.11 | no | confirmed | `vitest run --project db` on search.db.test.ts, catalogue-search.db.test.ts and search-index.db.test.ts → 37 passed on each of the 4 databases; minisearch-index.test.ts and snippet.test.ts → 24 passed |
| 2 | The builder joins `search_texts` on the listed version; an update reads text only for the items it re-indexes | no | confirmed | kysely-search-source-repository.ts's `leftJoin("search_texts")` reads only `created_at`; `contents()` runs per page. Probe `probe-update.db.test.ts` (a spy on `contents()`): the build asks for 3 version ids, an update after one new row for exactly 1, on 4 databases. Remark: no committed test covered it |
| 3 | The backfill's rows get picked up: a new row changes the fingerprint and the next update indexes it | no | confirmed | "indexes a version's text once its row arrives" passes on 4 databases. Mutation (fingerprint without `contentsKey`) → it and 6 API tests fail |
| 4 | A word only in a file finds the item | no | partly | Works for words split by spaces or punctuation. `WORD_SEPARATOR` and `WORD` don't split on `\t`: probe `probe-tabs.test.ts`, a Makefile `"test:\n\tgo test ./...\ndeploy:\n\tkubectl apply -f k8s\nvars\tregion\tzone"` → `go`, `region`, `zone` no hits; `kubectl` only through the typo allowance |
| 5 | Snippets give the path, ≤ 160 characters around the first match, marks as `[start, end)` offsets | no | partly | Probe `probe-snippet.test.ts` over 11 shapes → always ≤ 160, no lone surrogates, marks slice to the words. But after a tab the snippet has `marks: []`, `"a\r\n\r\n   needle\t\tb"` → null (the API drops the match); and a matched word over 158 characters gets `marks: []` (`probe-long.test.ts`) |
| 6 | `contents` ranks below the description; a name match above a file match, the snippet beside it | no | confirmed | The two ranking tests pass; mutation (`contents` first in `MATCH_FIELDS`) → both fail. Probe: 500 × `helm` in a file still below one `helm` in a description; prefix and one-typo queries match in contents |
| 7 | The API returns `{ field: "contents", path, snippet, marks }`; other matches stay field names; a stale file match is left out; no `matches` without `q` | no | confirmed | Probe `probe-leaks.db.test.ts` "API shape": `q=kubectl` → `{"field":"contents","path":"a<b>.md","snippet":"<img src=x onerror=alert(1)> beta-word kubectl","marks":[[39,46]]}` (plain text); `q=deploy` → `["name","description"]`; no `q` → no `matches`; text changed without a raise → `matches: []` |
| 8 | No snippet for an item the viewer can't open | no | confirmed | `probe-leaks.db.test.ts` on 4 databases, no revision raise in each: member removed, workspace made private, root's unnamed search after a move into another user's personal workspace, `workspace=lab` for root and for a non-member, the catalogue page in all four sorts → no leak. Mutation (no `inVisibleWorkspace` in `listedTexts`) → 2 tests fail |
| 9 | Listed version yanked or changed: the snippet only from the current listed version; the next update indexes the new row | no | confirmed | Probe "listed version changed": relisted to a version without the word or without a row → `matches: []`; none listed → gone; after a raise the new word finds `NEW.md`, the old word no longer finds the item |
| 10 | Db tests rerun 142's stale-index cases with contents | no | partly | Only the moved scope and a direct `snippetsOf` call; root and the personal workspace, the named workspace, the listed version gone, member removed and workspace made private hold in probes only |
| 11 | `RONNE_SEARCH_CONTENTS=off` leaves contents out of the index, rows still written, other fields unchanged | no | confirmed | "leaves contents out with RONNE_SEARCH_CONTENTS=off" passes on 4 databases, with `changed: 0` when a row arrives; mutation (ignore `options.contents`) → it fails |
| 12 | `RONNE_SEARCH_CONTENTS_MAX_KIB` bounds what the index holds | no | partly | `maxBytes` applies only when a row is written; `contents()` indexes every file of a row whole, so lowering the cap leaves rows written under a higher one as they were (read from the code) |

**Overall:** not met: words after a tab are neither indexed nor marked (4, 5), 142's stale cases are mostly not rerun with contents in committed tests (10), and the cap doesn't reach rows already written (12). Visibility, stale-index handling, ranking, the off switch and the API's shape hold on all four databases.

### Re-check after the fixes

Witnessed: 2026-12-03 00:14 EST, by a probe re-run. Commit: 62b6a88b. Machine: macOS 27.2.1, Node 26.13.1.

The fixes: words split on any white space (`\s`) in `WORD_SEPARATOR` and `WORD`; a match longer than a snippet is cut and marked; `capFiles` cuts each row to today's cap when the index reads it (SPEC "Settings for the operator"); the probes for rows 2, 8, 9 and 10 moved into `search.db.test.ts` and `catalogue-search.db.test.ts`, with tests for tabs, the long match and the cap.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | A word only in a file finds the item, after a tab too | yes | confirmed | `probe-tabs.test.ts` → passes: `go`, `kubectl`, `region`, `zone` each hit, with a mark |
| 5 | Snippets mark the words after a tab, and a match longer than a snippet | yes | confirmed | `probe-snippet.test.ts` → `TAB2 snippet … "marks":[[0,1]]`, no `NULL for "a\r\n…"` line (the two left are words that don't equal the terms, as before); `probe-long.test.ts` → `160 [[1,159]]` |
| 10 | 142's stale cases rerun with contents in committed tests | yes | confirmed | catalogue-search.db.test.ts "no file text from an index a step behind" (5 tests) and search.db.test.ts "reads text at an update only for the items it re-indexes" → 51 passed on PostgreSQL, MySQL and MariaDB, 89 on SQLite with the unit tests |
| 12 | The cap bounds what the index holds, for rows already written too | yes | confirmed | search.db.test.ts "indexes a row written under a higher cap only up to today's": `latecomer` past 8 KiB isn't found with an 8 KiB cap, and is without one |
| 2, 8, 9 | Still hold | yes | confirmed | `probe-leaks.db.test.ts` and `probe-update.db.test.ts` → 7 passed on SQLite, PostgreSQL, MySQL and MariaDB |

**Overall:** met.
