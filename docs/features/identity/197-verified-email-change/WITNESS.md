# 197 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state (one adversarial pass). It's ticked only when its latest
adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here,
in the same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).


## Task 2 — The table

Witnessed: 2026-12-04 17:44 EST, by a fresh agent (adversarial). Commit: 6a6aca7b + working tree (0056_email_changes.ts, its .db.test.ts, migrations/index.ts, schema.ts). Machine: macOS 27.2.1, Node 24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The migration's db test passes on SQLite | no | confirmed | `vitest run --project db src/server/db/migrations/0056_email_changes.db.test.ts` in a scratch copy → 3 passed |
| 2 | The migration's db test passes on PostgreSQL | no | can't check here | No database server was started for the pass; needs `pnpm test:db:postgres -- <file>` |
| 3 | The migration's db test passes on MySQL (and MariaDB) | no | can't check here | Same as row 2: needs `pnpm test:db:mysql` and `:mariadb` with the 0056 file |
| 4 | Columns are the spec's Data section: `id` ULID primary key, `user_id`, `new_email`, `created_at`, `expires_at`, all not null | no | confirmed | `0056_email_changes.ts`: `id` is `t.id()` (varchar(26)) with `primaryKey`, the other four `notNull`; the probe's inserts with a null `new_email` and a null `expires_at` are refused |
| 5 | At most one row per account (`user_id` unique) | no | confirmed | A second change for the same user is refused; two users hold one each; delete, then insert again, works. Mutation: removing `.unique()` → "holds one open change per account" fails |
| 6 | `user_id` is a foreign key to `user`, with cascade | no | confirmed | Deleting the user removes the row; an unknown `user_id` is refused (SQLite enforces foreign keys). Mutation: removing `onDelete("cascade")` → the cascade test fails |
| 7 | `new_email` holds every address 190 and 106 accept | no | confirmed | `varchar(254)`; sign-up takes at most 254 (`sign-up.ts:129`); the probe stores and reads back a 254-character address unchanged (SQLite doesn't enforce length, so this matters on the servers) |
| 8 | The purge's index on `expires_at` exists, and its name clashes with no other migration | no | confirmed | The probe finds `email_changes_expires_idx` on SQLite; `grep` finds it and `email_changes_user_id_fk` in no other migration. The task's own test doesn't check the index |
| 9 | The migration runs again after a full or a partial run (MySQL commits each DDL statement) | no | partly | SQLite: `up()` again after a full run is fine, and after dropping only the index it makes it again. The index is guarded with `mysqlHasIndex` (`table_schema = database()`), as in 0046; not run on MySQL or PostgreSQL here |
| 10 | It is registered last, in order | no | confirmed | The probe: the last key is `0056_email_changes` and the keys are sorted. Mutation: unregistering it → 2 tests fail |
| 11 | `schema.ts` matches the migration | no | confirmed | `EmailChangeTable` has `id`, `user_id`, `new_email` as strings and the two times as `Timestamp`, in `Database`; `tsc --noEmit -p apps/web/tsconfig.json` → no errors |
| 12 | Code that lists every table (backup, restore, verify, dump, the test-database reset, migrate) still passes | no | confirmed | They read the tables from the database (`introspect.ts`). `vitest run --project db` on dump, migrate, test-db, backup restore/verify/run-backup and 0055 → 66 passed, 2 skipped (SQLite). Retention, erasure and Your data are tasks 6–7 |

**Overall:** not met: everything checkable on SQLite holds; rows 2, 3 and 9 need the database servers.

### Re-check on the servers

Witnessed: 2026-12-04 18:20 EST, by a probe re-run. Commit: 6a6aca7b + working tree. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | The migration's db test passes on PostgreSQL | no | confirmed | The witness's two notes are now in the task's own test (the index, `up()` again after a full run and after dropping only the index, a 254-character address). `pnpm test:db:up`, then `pnpm test:db:postgres -- src/server/db/migrations/0056_email_changes.db.test.ts` → 5 passed |
| 3 | The migration's db test passes on MySQL and MariaDB | no | confirmed | The same with `pnpm test:db:mysql` and `pnpm test:db:mariadb` → 5 passed on each; SQLite → 5 passed |
| 9 | The migration runs again after a full or a partial run | no | confirmed | The rerun test drops `email_changes_expires_idx` (`on email_changes` on MySQL and MariaDB), runs `up()` again and finds the index back, on all four databases (rows 2–3) |

**Overall:** met: the rows the pass couldn't check hold on PostgreSQL, MySQL and MariaDB.
