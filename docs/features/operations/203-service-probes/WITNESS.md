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
