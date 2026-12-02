# 204 — System history and charts

> Milestone: M34 · Depends on: 202, 203, 102 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) (System monitoring) · Contracts: none changed

## Goal

Root sees how the instance behaved over the last hour, day and week, not only now: request rate
and latency, errors, database time, memory, event-loop delay, free storage, job failures and the
services' state (owner, 2026-12-02). Ronne keeps a short history itself, so this works with no
collector. OpenTelemetry (101) stays the way to keep more, longer, in the operator's own tools.

## Scope

**In:**
- An **always-on aggregator in each process**: a few counters and histograms of request and query
  timings. It is independent of OpenTelemetry.
- A **sampler job**, `system_sample`, that runs every minute in each replica. It writes one row per
  metric to a new `system_samples` table, and the replica's heartbeat to `system_replicas`.
- **Retention:** 7 days. The retention job (102) purges older samples.
- **A History tab** on Admin › System (202's `?tab=history`), with a range of 1 h, 24 h or 7 d. It has a line chart
  per metric, and a replica list with when each last reported.

**Out** (and where it goes instead):
- **Alerts, thresholds root sets, notifications:** out for the MVP (MVP §14.5). Use OpenTelemetry.
- **Per-route, per-user or per-item breakdowns:** never. Low cardinality only, the same rule as 101.
- **Root choosing the retention or the interval:** fixed in this version. It's a planned row if
  asked for.
- **Exporting the samples:** OpenTelemetry already exports the same signals.

## Behaviour

### What's sampled

Each minute the sampler reads, and then resets, the process's aggregator. It writes these metrics,
each a number:

| Metric | Unit | From |
|---|---|---|
| `http.requests` | requests per minute | the aggregator, fed by 100's `apiRoute` wrapper and the proxy's request hook |
| `http.p95` | ms | the same, a fixed-bucket histogram (no per-route keys) |
| `http.errors_5xx` | requests per minute | the same |
| `db.p95` | ms | the aggregator, fed from the query hook 101 already has (`hooks()`): the hook point is shared, and the aggregator doesn't need OpenTelemetry on |
| `process.rss` | bytes | `process.memoryUsage()` |
| `eventloop.p99` | ms | 202's histogram |
| `storage.free` | bytes | 202's `usage()`, when reported |
| `jobs.failed` | count in the minute | job results recorded since the last sample |
| `service.<kind>.up` | 1 or 0 | 203's probes (one per configured kind, at most one probe per minute per replica) |

- **The aggregator's cost** is a few integer updates per request and query. There are no
  allocations per request beyond what 100's wrapper already makes, and a test bounds it.
- **Pages** rendered by Next.js outside `apiRoute` are counted by the proxy's request hook, by
  status only.

### Storage

- **Two tables, in one migration that works on all three dialects:**
  - `system_samples`: `replica_id` (text), `at` (the minute, as the app's dates are stored),
    `metric` (text), `value` (double).
    - Primary key `(replica_id, at, metric)`, so a retried sample replaces and never doubles.
    - An index on `at`, for the purge and the range reads.
  - `system_replicas`: `replica_id`, `host_name`, `pid`, `version`, `started_at`, `last_seen_at`.
- **The replica id** is chosen at start: the host name and a random suffix, kept in memory. A
  restart is a new replica, and the old one ages out.
- **Size:** at 9 + services metrics a minute, one replica writes about 15 rows a minute. That is
  about 150,000 rows in 7 days, small on all three databases. With M17's replicas it's that times
  the replicas.
- **The purge:** the retention job (102) deletes `system_samples` older than 7 days, and replicas
  not seen for 7 days, in batches as it does for its other tables.

### The History tab

- **Range:** 1 h shows each minute. 24 h and 7 d are bucketed in the query, to 5 minutes and to
  1 hour, as the maximum of each bucket for latencies and the sum for counts.
- **Charts:** a small line chart per metric. They are drawn with SVG and the chart tokens (no chart
  library, as `UsageCard` is drawn today), from a shared `components/ui/LineChart.tsx`. Each chart
  has an accessible summary (min, max, latest) and a table view for screen readers.
- **Replicas:** with more than one, the charts show one line per replica (up to 8, then the total),
  and the replica list flags one whose `last_seen_at` is more than 3 minutes old.
- **Gaps:** no samples for a stretch (the process was down) show as a gap, never as zero.

### Jobs and replicas

- The sampler runs under the scheduler like the other jobs, but **per replica**: each process
  samples itself, so it doesn't take the shared lease.
- `RONNE_JOBS=off` stops it. The tab then says history isn't being recorded, and why.

## Edge cases

- **The database is down:** the sample is lost. The aggregator keeps counting, and the next
  sample covers the whole time since the last write, scaled to per-minute, with the gap shown.
- **A clock jump:** samples are keyed by the minute. A duplicate minute replaces the earlier row.
- **SQLite and writes every minute:** one small transaction a minute, measured in a test, with no
  effect on WAL growth worth noting.
- **Backups (099):** both tables are backed up and restored like every other table. The backup
  dumps every table, and a skip list would add risk for little gain: 7 days of samples is small. On
  a restored instance, the old replicas show as stopped until the purge removes them.
- **Erasing a user (103):** nothing to erase. No personal data is sampled.

## Documentation

- **Running Ronne › Monitoring**, *The System page*, gets a *History* part, for the tab. It covers:
  - what each chart means and its unit
  - that 7 days are kept and then purged
  - that nothing personal is recorded
  - that the 7 days of history go into backups with everything else
  - that it stops with `RONNE_JOBS=off`
  - that OpenTelemetry is the way to keep longer history
- **Backups** (`operations#backups`): a line that the archive also holds the last 7 days of system
  history.
- **Inline helper** on the History tab's heading: "Sampled each minute by every running copy of Ronne,
  kept for 7 days."

## Acceptance criteria

- [ ] The migration runs on SQLite, PostgreSQL, MySQL and MariaDB. The guard test and
      `*.db.test.ts` pass on the servers.
- [ ] The sampler writes one row per metric per minute per replica, and a retry doesn't double
      (a test with a fake clock).
- [ ] The aggregator works with OpenTelemetry off, and its per-request cost is bounded (a test).
- [ ] The retention job deletes samples and replicas older than 7 days, in batches.
- [ ] Backup and restore carry both tables on the three dialects, and the restore test still passes.
- [ ] The charts show 1 h, 24 h and 7 d, with gaps as gaps, a line per replica, and a table view.
- [ ] No sample holds a route, user, item, address or name (a test lists the metric names).
- [ ] The Documentation and inline helpers listed above say what the feature does now.

## Open questions

- Should root be able to turn history off on a busy instance? Not in this version. It costs one
  small write a minute per replica.
