# 202 — System status page

> Milestone: M34 · Depends on: 101, 109, 129, 140 · Design: [MVP §14.4](../../../MVP/MVP.md#144-other-future-topics), [§15](../../../MVP/MVP.md#15-decision-log) (System monitoring) · Contracts: none changed

## Goal

Root can see how the instance is doing without leaving Ronne (owner, 2026-12-02). One page shows:
- the process and the machine it runs on
- the database, storage and the scheduled jobs
- live numbers that are enough to tell "slow", "full" or "stuck" apart

Today root has only two sources. The public health endpoint says ok or failed and nothing else (by
design, 101). OpenTelemetry sends its numbers to a collector that root may not have.

## Scope

**In:**
- **The page:** a new **Admin › System** page, for root only. It is a snapshot, read when the page
  opens and again on refresh, and it has five panels: Instance, Host, Database, Storage and Jobs.
- **Permission:** a new instance permission, `system.view`, for root only.
- **Storage:** an optional `usage()` on `StorageAdapter`. Local disk answers it with free and total
  space.
- **Database:** helpers per dialect for its version, size and migration level.

**Out** (and where it goes instead):
- **Other services:**
  - The services Ronne reaches (the proxy, scanners, mail, the collector, sign-in providers):
    [203](../203-service-probes/SPEC.md).
  - Docker's own container list: never. Ronne gets no Docker socket (156, decision 1).
- **History and charts:** [204](../204-system-history/SPEC.md).
- **Alerts and notifications:** out for the MVP (MVP §14.5). Operators alert from OpenTelemetry (101).
- **Any change to `GET /api/health`.** It stays public and says nothing more.
- **Acting on the system** (restarting, running a job now, clearing anything). The page only reads.

## Behaviour

### Who sees it

- `system.view` is root's alone, in `INSTANCE_PERMISSIONS`
  (`server/domains/identity/models/permissions.ts`).
- The page and its server action both call `requirePermission`. Anyone else gets a 404, as on
  `admin/settings`, so the page's existence isn't confirmed.
- **Two ways in, both root's alone:**
  - The **top bar** (139) gets a System link (owner, 2026-12-02). It's an icon button beside the
    notification bell, on every screen size, with the label "System status" as its `aria-label`
    and tooltip. It's marked current on `/admin/system`. It shows for `system.view` only, so
    nobody else sees a sign that the page exists.
  - The admin group of the sidebar (`components/app-shell/nav.ts`) also gets an entry, after
    Audit, so the page is found where the rest of Admin is.
- **The page has tabs** (`?tab=`, as Admin › Settings does): *Status*, the panels below and 203's
  services, and *History*, which 204 adds. Before 204 there is only *Status*, and no tab bar.

### The panels

Each panel is read on its own, with its own deadline of 2 seconds, and all five are read at once, so the page waits for the slowest and never more than 2 seconds. A panel
that fails or times out shows "Couldn't read this" with a stable code, and the others still show.
The server logs the reason (`system.panel_failed`, 100), never the page.

| Panel | What it shows | Where it comes from |
|---|---|---|
| Instance | Version, how it was started (Docker, npm package, from source), the OS service manager running it (systemd or launchd), Node.js version, uptime, process memory (RSS, heap used of heap size), CPU use since the last read, event-loop delay (p50, p99) | `package.json`, `runtimeOf()` (`server/runtime.ts`), systemd's `INVOCATION_ID` and launchd's `XPC_SERVICE_NAME` (the running service doesn't get `RONNE_SERVICE`, which only its setup script has), `process.*`, `perf_hooks.monitorEventLoopDelay` (one histogram started at boot, reset each read) |
| Host | Load averages, memory used and total, CPU count; inside a container, its memory and CPU limits, labelled "container limits" | `node:os`; cgroup v2 `memory.max`, `memory.current` and `cpu.max` when present (v1 isn't read) |
| Database | Dialect, server version, one round-trip latency, migrations applied (the newest one's name), size where the dialect tells it (SQLite: page count × page size; PostgreSQL: `pg_database_size`; MySQL/MariaDB: the sum over `information_schema.tables` for the schema) | `serverVersion` exported from `server/db/checks.ts`; a new `db/size.ts` helper per dialect; Kysely's migration table |
| Storage | Kind (local disk), whether it's writable (`check()`), free and total space, bytes of stored artifacts | `StorageAdapter.check()` and the new `usage()`; the sum of the `size` columns of stored artifacts in the database, never a walk of the disk |
| Jobs | Each scheduled job (`retention_purge`, `skill_scan`, `update_check`, `mail_outbox`): last run, how long it took, result, running now; a notice when `RONNE_JOBS=off` | `jobStatus()` (`server/jobs/run-job.ts`), as the Privacy tab already does (`retentionJobStatus`) |

Levels: each figure that has a threshold shows ok, warning (amber) or error (red), and only then
uses those colours (032). The thresholds are fixed in code, not settings:
- storage free under 10% is a warning, under 2% an error
- event-loop p99 over 200 ms is a warning
- a job whose last result failed is an error
- database latency over 500 ms is a warning

### Refreshing

- A Refresh button.
- While the tab is visible, the page also refreshes every 30 seconds, and it stops when the tab is
  hidden.
- The server action has a shared rate limit (109): 30 reads a minute per person, with the usual
  "Too many requests" message.

### What's never shown

- No database URL, credentials, environment values, secrets or keys.
- The storage folder's path is shown: root set it in setup and sees it in Admin › Settings already.
- Nothing about other people's sessions or tokens.

### Layering

- **UI:** `features/admin-system/` (`SystemPage.tsx`, one component per panel, `hooks.ts`, `types.ts`).
- **Domain:** `server/domains/operations/`:
  - `actions/system.ts` (`systemStatus(actor)`)
  - `services/system-status.ts` (gathers the panels behind small reader interfaces, so tests can
    give fakes)
  - `models/system-status.ts` (the panel types and levels)
- **Server action:** the page's server action in `features/admin-system/actions.ts` is a thin
  adapter (`serverAction`), as the Updates tab's is.
- **Text:** all of it in `messages/{en,pt-BR,fr-CA}/adminSystem.json`.

## Edge cases

- **SQLite on a read-only volume:** the database panel shows its size, and storage's `check()`
  fails on its own panel.
- **The size query is denied** (a MySQL user without `information_schema` rights): the size shows
  "Not reported". It is not an error.
- **No cgroup files** (macOS, Windows, bare Linux without limits): the container-limits row is left
  out, not shown as an error.
- **cgroup `max`** (no limit): "No limit".
- **`statfs` not available** (an old Windows filesystem): free space shows "Not reported".
- **Many replicas (M17):** the page shows the replica that answered, by host name and process id.
  [204](../204-system-history/SPEC.md) lists every replica.
- **A job never ran yet:** "Not run yet", with its first expected time.
- **Root opens the page during setup:** it can't. The app shell requires a set-up instance.

## Documentation

- **Running Ronne** (`operations`), section **Monitoring** (`operations#monitoring`), gets a new
  section, *The System page* (`operations#system-page`, written in ronne-web branch
  `docs/marketplace-202-system-status`). It covers:
  - who sees it
  - each panel and what its warnings mean
  - that it reads, never acts
  - that it doesn't replace the health endpoint or OpenTelemetry
  - what to do when storage is low or a job failed (links to backup, retention and the scan queue)
- The top bar's System link, in the section that describes the top bar (139), if it lists what
  the top bar holds.
- **Inline helpers:**
  - beside the page title: "What Ronne and its machine are doing now. Only root sees this page."
  - on the Host panel's container limits: "Docker's limits for this container, not the whole
    machine's."
- `apps/web/src/components/help/topics.ts` and ronne-web's `topics.ts` both get the new anchor.

## Acceptance criteria

- [x] `system.view` exists, is root's alone, and a test proves every other role and a moderator
      gets `notFound` from the page and a refusal from the action.
- [x] Root sees the System link in the top bar on desktop and on a phone, and it opens the page.
      Nobody else sees it (a component test per role, and the end-to-end test).
- [x] The page shows the five panels with the sources above. A panel that throws or times out
      shows its own error, and the other panels still render (a test with a hanging fake).
- [x] Nothing in the page's data holds a database URL, a password, an environment value or a token
      (a test runs the service against a configured instance and scans the result).
- [x] The database panel works on SQLite, PostgreSQL, MySQL and MariaDB (`*.db.test.ts` against
      the servers), and size is "Not reported" when the query is refused.
- [x] `localStorage().usage()` reports free and total space. A missing `usage()` shows
      "Not reported".
- [x] Refresh and the 30-second refresh work. The action is rate-limited through 109.
- [x] All text is in the three languages, and lint finds no raw text.
- [x] `GET /api/health`'s answers are unchanged (its tests pass untouched).
- [x] The Documentation and inline helpers listed above say what the feature does now.

## Open questions

- Should the Host panel show disk I/O or network throughput? Leave both out unless the owner wants
  them: they need `/proc` reads that differ per platform.
