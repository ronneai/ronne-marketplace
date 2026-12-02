# M34 — System monitoring

> [All milestones](README.md) · [Features index](../README.md)

Root sees how the instance is doing without leaving Ronne (owner, 2026-12-02): the process and the
machine it runs on, the database, storage and the scheduled jobs, the services Ronne reaches, and
a week of history. Root only. Services are probed over the network from Ronne itself, never
through the Docker socket (156). History is kept in the database for 7 days, so it works with no
collector; OpenTelemetry (101) stays the way to send more to the operator's own tools. No alerts
(MVP §14.5). Build order: 202 → 203 → 204.

| ID | Feature | Depends on | Status |
|---|---|---|---|
| [202](../operations/202-system-status/SPEC.md) | System status page: Admin › System for root alone (`system.view`), opened from a System link in the top bar and from Admin in the sidebar, a snapshot read per panel with its own deadline: instance (version, runtime, memory, CPU, event-loop delay), host (load, memory, container limits), database (dialect, version, latency, migrations, size), storage (writable, free space, artifact bytes) and jobs; fixed warning levels, refresh every 30 s while visible, rate-limited, no secrets | 101, 109, 129, 140 | specified |
| [203](../operations/203-service-probes/SPEC.md) | Services Ronne reaches: a Services panel probing only what's configured (the public address's health, the scanner services, SMTP's greeting and `EHLO`, OIDC discovery, the collector's last export; the API mail providers by their outbox), with no credentials, no address from the request, the targets' own checks re-run before connecting, and stable error codes | 202, 101, 106, 156, 189 | specified |
| [204](../operations/204-system-history/SPEC.md) | System history and charts: an always-on aggregator per process, a per-replica `system_sample` job each minute into `system_samples` with a replica heartbeat, 7 days kept and purged by retention, and 1 h / 24 h / 7 d line charts with a line per replica and gaps as gaps | 202, 203, 102 | specified |
