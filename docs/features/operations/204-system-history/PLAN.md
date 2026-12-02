# 204 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [ ] **1. The aggregator.**
  - `server/domains/operations/services/aggregator.ts`: counters, plus fixed-bucket histograms for
    request and query times, read and reset per sample.
  - It is fed from 100's `apiRoute` wrapper, the proxy's request hook and 101's query hook point,
    with OpenTelemetry on or off.

  *Done when:* unit tests check the p95 against known inputs, a test with telemetry off shows it
  still counts, and a micro-benchmark test bounds the cost per request.

- [ ] **2. `[risky]` The migration.**
  - Add `system_samples` (primary key `(replica_id, at, metric)`, index on `at`) and
    `system_replicas`, in one migration for the three dialects.
  - Add the types to `db/types.ts`.

  *Done when:* `migrations.guard.test.ts` passes, and a `*.db.test.ts` inserts, replaces and reads
  on SQLite, PostgreSQL, MySQL and MariaDB.

- [ ] **3. The sampler job.**
  - `system_sample` runs every minute, per replica and without the shared lease.
  - It writes the metrics of the spec's table, 203's probe results and the replica heartbeat, and
    scales a gap after a lost sample.
  - It stops with `RONNE_JOBS=off`.

  *Done when:* the fake-clock tests show one row per metric per minute, that a retried minute
  replaces its row, the gap scaling, and that the metric names contain no route, user, item or
  address.

- [ ] **4. `[risky]` The purge and backups.**
  - The retention job (102) deletes samples older than 7 days, and replicas not seen for 7 days,
    in batches.
  - Check that backup and restore carry both tables.

  *Done when:* the retention `*.db.test.ts` passes on the servers, and the restore test passes
  with samples present.

- [ ] **5. The History section.**
  - The range reads bucket to 1 minute, 5 minutes or 1 hour, using the maximum for latencies and
    the sum for counts.
  - Add `components/ui/LineChart.tsx` (SVG, chart tokens, an accessible summary and a table view),
    built after reading the dataviz guidance.
  - Show one line per replica, up to 8, plus the replica list with the stale flag.
  - Add the messages in three languages.

  *Done when:* the component tests cover gaps, many replicas and an empty history, the i18n tests
  pass, and an end-to-end test shows root sees the charts.

- [ ] **6. Documentation.**
  - In ronne-web: the *History* part, and the line in Backups.
  - The inline helper.

  *Done when:* the docs render tests pass, and the helper's link lands on a real section.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.
