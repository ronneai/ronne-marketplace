# 203 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — The `Probe` interface and the HTTP probes

Witnessed: 2026-12-02 19:45 local, by a fresh agent (adversarial). Commit: 34bd2b13. Machine: macOS, Node v26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The probe tests pass | no | confirmed | `vitest run --project unit …/probes` → 27 passed |
| 2 | Public probe: `GET <PUBLIC_URL>/api/health`, no redirect, body shape checked | no | confirmed | `public-address.ts`: target built from origin and path; 301 test passes; 200 needs `{status:"ok",checks}`, 503 needs `{error:{code}}` |
| 3 | Scanner probe reuses `parseServiceUrl`, sends no key, accepts the service's 200 or the proxy's 403 key refusal | no | confirmed | Mutations: removing the `not_allowed` guard and loosening the `scanner` check each fail a test |
| 4 | OIDC probe reuses `checkIssuer` and requires a matching `issuer` | no | confirmed | Mutation: `same(...)` → `true` fails the "issuer differs" test |
| 5 | Done when 1: up, slow, refused, timeout, wrong answer, refused before connecting | no | partly | No slow test through a server; the plan's "resolves to a private range" isn't implemented: the checks of 156 and 106 are of shape only |
| 6 | Done when 2: no key, token, login or secret goes out | no | confirmed | "what goes out" test asserts the exact header set on all probes; adding a key header fails it |
| 7 | No SSRF by redirect or by a target from a request | no | confirmed | `ProbeConfig` is the only source; a 3xx is returned, its `Location` never visited |
| 8 | No body or exception message escapes | no | confirmed | `codeOfError` reads `.code` only; probes return `{ok, latencyMs}` or a code |
| 9 | No unbounded read or hang | no | partly | One timer and the signal cover the request, the body is capped at 64 KiB, but mutations of the cap and the 3 s default survived |
| 10 | Error codes are right | no | partly | `ECONNRESET` was mapped to `timeout` |

**Overall:** not met (findings 5, 9 and 10, and the plan's DNS claim).

### Re-check 1

Witnessed: 2026-12-02 19:58 local, by a probe re-run. Commit: 34bd2b13 + working-tree diff. Machine: macOS, Node v26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | A slow service is reported slow, and the DNS claim is true as worded | no | confirmed | New test: a fake server answering after 1.1 s gives state `slow`. SPEC (Safety) and PLAN reworded: only the mail host's check resolves and refuses a private address (task 2); the scanner and sign-in checks are of shape only by design, and `not_allowed` means the address no longer passes its own check. This narrows what the spec first promised: for the owner's eye |
| 9 | The body cap, the 3 s default deadline and the status guard are tested | no | confirmed | New tests: 70 KiB gets no body; fake timers show no timeout at 2,999 ms and one at 3,000 ms (a literal). Mutations rerun: cap to 1e12 → 1 test fails; deadline to 99,999,999 → 1 fails; dropping the 200/503 guard → 1 fails. A 502 in Ronne's error shape is `bad_status` (new test) |
| 10 | Error codes are right | no | confirmed | `ECONNRESET` removed from the `timeout` mapping, so it is `refused` |
| 11 | The checks still pass | no | confirmed | `vitest run --project unit …/probes` → 31 passed; `biome check` → no fixes left |

Left, not blocking: Node's environment-proxy option (`NODE_USE_ENV_PROXY`) could route a probe through a proxy; to mention in the docs (task 4).

**Overall:** met.

## Task 2 — Mail and the collector

Witnessed: 2026-12-02 19:50 EST, by a fresh agent (adversarial). Commit: d3d8e5bc. Machine: macOS (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's tests pass | no | confirmed | `vitest run --project unit --project db …/probes …/kysely-outbox-health …/failures` → 49 passed |
| 2 | The fake server sees `EHLO` and `QUIT` only | no | confirmed | Tests assert the exact list for STARTTLS, plain and TLS; a mutation adding `AUTH LOGIN` fails 3; a hostile server offering STARTTLS and AUTH still got only the two commands; the config has no user or password field |
| 3 | TLS on 465 is checked and can't be skipped | no | confirmed | Mutation `rejectUnauthorized:false` fails the untrusted-certificate test |
| 4 | A private name is refused before any connect, then connected by the checked addresses | no | partly | The check runs first and is tested; removing the pinned `lookup` kept every test green |
| 5 | Every probe ends within its deadline | no | partly | The socket phase is bounded; a resolver that never settles outlived the abort signal |
| 6 | No server reply text reaches the result | no | confirmed | A banner and a 554 containing "secret" gave `unexpected_answer` only; a 100 KB reply is cut at 8 KB; no logging in `smtp.ts` |
| 7 | The API mail kinds read the outbox from the database, counts only, no network | no | confirmed | `health()` runs two `countAll` queries and selects no address or body |
| 8 | The outbox tests use a test database, the same on every dialect | no | confirmed | SQLite, PostgreSQL, MySQL and MariaDB each 2/2; flipping `>` or dropping `sending` fails the test |
| 9 | The collector runs with telemetry on and off | no | partly | The off case tested the config flag, not 101's `started` state |
| 10 | The collector state is shared across module loads | no | confirmed | Kept on `globalThis`; no test loaded the module twice |

**Overall:** not met (rows 4, 5 and 9).

### Re-check 1

Witnessed: 2026-12-02 20:05 EST, by a probe re-run. Commit: d3d8e5bc + working-tree diff. Machine: macOS (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | The connection goes to the checked addresses | no | confirmed | New test: a name that doesn't resolve (`.invalid`) with a public address checked ends in a refusal or timeout, never `dns`. Mutation removing the pinned `lookup` → 1 test fails |
| 5 | The name lookup is inside the deadline and the signal | no | confirmed | `smtp.ts` races `checkSmtpHost` against the deadline and the signal. New test: a resolver that never settles gives `timeout` at 100 ms and at an abort after 50 ms |
| 9 | The collector's `started` state | no | confirmed | `config.collector` is the flag the config builder of task 3 sets from `exportStatus().started`; task 3 tests that mapping. The module-sharing row has a test that loads `failures.ts` twice with `vi.resetModules` and sees one state |
| 11 | The checks pass | no | confirmed | `vitest run --project unit …/probes …/failures` → 50 passed; `biome check` → no fixes |

**Overall:** met.
