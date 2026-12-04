# 205 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 3 — `search_state` and the lease

Witnessed: 2026-12-03 21:03 EST, by a fresh agent (adversarial). Commit: 72962b8e. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db tests pass on SQLite, PostgreSQL, MySQL and MariaDB | no | confirmed | `kysely-search-state-repository.db.test.ts` → 9 passed on each of the 4 databases |
| 2 | Migration 0054 creates `search_state` with the spec's columns and one row (`id` = 1, `builtin`), and migrating again does nothing | no | confirmed | 9 columns in `0054_search_state.ts`; probe `probe-0054.db.test.ts` (`migrateToLatest` twice) → exactly `[{id:1}]` on 4 databases |
| 3 | The migration survives a rerun of its `up()` | no | partly | Probe: `up()` on a migrated database → duplicate key on all 4 databases; the insert has no guard (`0019_workspaces.ts` has one). Matters when MySQL stops after its DDL, which commits at once, before the migration is recorded |
| 4 | The new column keeps restore's rule: every timestamp column, and only those, ends in `_at` | no | not met | `pnpm test:db:postgres src/server/backup/restore.db.test.ts -t "keeps the naming"` → `search_state.lease_until (timestamp with time zone): expected false to be true`; the same on MySQL and MariaDB (`datetime(3)`) |
| 5 | One holder takes the lease, renews it before it passes, and records what it indexed | no | confirmed | The test passes on 4 databases; probe at millisecond precision (start `…:00.999`, MySQL `datetime(3)`) → the expiry reads back exactly +30,000 ms; at +29,999 ms another holder is refused |
| 6 | Two processes taking it at once: exactly one wins, through separate connections | no | confirmed | Probes with 8 separate pools × 30 rounds, and 8 racers for an expired lease × 20 → one winner each round on PostgreSQL, MySQL and MariaDB; SQLite, 6 `tsx` processes on one file × 5 rounds → one winner, no errors. Mutation without `forUpdate` → the race test fails on PostgreSQL and MySQL, and the probe gets 8 winners of 8 |
| 7 | A holder that stops: another takes over once the lease passes, not before, from the recorded revision | no | confirmed | The tests pass on 4 databases; mutation `until <= now` → `until < now` → the boundary test fails |
| 8 | A holder that lost the lease can't record, renew or release | no | partly | Recording and renewing refused on 4 databases, also when recording at the moment of the takeover (2 pools × 30). But `releaseLease("A")` while `"a"` holds frees it on MySQL and MariaDB: compared in SQL, whose default collation ignores case and trailing spaces |
| 9 | Recording an error doesn't need the lease and keeps the kind only, cut to 32 characters | no | confirmed | `kysely-search-state-repository.ts`; the test passes on 4 databases |

**Overall:** not met: the lease holds under real concurrency on all four databases and a holder that lost it can't record, but `lease_until` breaks the `_at` rule restore depends on (4), `releaseLease` compares the holder in SQL (8), and 0054's insert has no guard (3).

### Re-check after the fixes

Witnessed: 2026-12-03 21:20 EST, by a probe re-run. Commit: 77516fb4, with the fixes below (committed with this record). Machine: macOS 27.2.1, Node 26.13.1.

The fixes: `lease_until` renamed `lease_expires_at` (as 105's `lock_expires_at`); `releaseLease` compares the holder on the locked row, in a write transaction; 0054 skips its insert when row 1 exists; tests for both (`kysely-search-state-repository.db.test.ts`, `0054_search_state.db.test.ts`). The dev database's 0054 was undone and applied again.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 3 | The migration survives a rerun of its `up()` | yes | confirmed | `probe-0054.db.test.ts` and `0054_search_state.db.test.ts` → pass on PostgreSQL, MySQL and MariaDB, and SQLite (one row) |
| 4 | Restore's `_at` rule holds | yes | confirmed | `src/server/backup/` with the lease and migration tests → 49 passed, 1 skipped on PostgreSQL, MySQL and MariaDB; 76 passed, 2 skipped on SQLite |
| 8 | Only the holder releases the lease, compared exactly | yes | confirmed | `probe-205.db.test.ts` → 7 passed on PostgreSQL, MySQL and MariaDB; `hostile.log`: `[mysql] after releaseLease("A") holder = a` |

**Overall:** met. A holder name past 64 characters is refused on PostgreSQL and MySQL and stored whole on SQLite: holder ids are made in task 5, which keeps them short.

