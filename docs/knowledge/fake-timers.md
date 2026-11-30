# Fake timers in database tests

**Don't fake `setTimeout` in a `*.db.test.ts` while the test talks to the database.** On
PostgreSQL, MySQL and MariaDB the drivers (`pg`, `mysql2`) use timers themselves: with Vitest's
fake timers on, a query waits on a clock that only moves when the test advances it, and a check
with a deadline (the health check's 3 seconds) fails or hangs. SQLite (`better-sqlite3`) uses no
timers, so the test passes locally and fails only on CI's database servers.

Seen in 101: `health.db.test.ts`'s "storage doesn't answer within 3 seconds" faked `setTimeout` to
skip the wait; on PostgreSQL and MariaDB the database's own check timed out first, and the endpoint
answered `database_unavailable`.

What to do instead:
- Let the real time pass when it's short (that test now takes 3 seconds).
- Or make the deadline injectable, so the test passes a small one.
- If timers must be faked, fake them only around code that doesn't touch the database.

Before committing a database test, run it on the servers (`pnpm test:db:up`, then
`pnpm test:db:postgres` / `:mysql` / `:mariadb -- <file>`), as CLAUDE.md says.

## Measured time: inject the clock, don't assert on real milliseconds

A test that checks how long code waits after measuring its own work fails on a busy machine: the
full suite runs files in parallel, with the database servers up, and the work can take longer than
the test's margin.

Seen in 194: "waits only what's left of the floor" (`password-reset.db.test.ts`) expected Forgot
password's wait to be over 300 ms of its 400 ms floor, so the request's own work had to finish in
100 ms; it failed now and then in the pre-commit hook, and passed alone.

What to do: give the code a clock to measure with (`PasswordResetDeps.clock`, `performance.now` by
default, as `now` is for dates), and let the test say how long the work took. The floor's test now
moves the clock 70 ms and expects a wait of exactly 330 ms, and none when the work runs past the
floor.
