# 202 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state. A task is ticked only when its latest pass is met with every claim
confirmed. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — The permission

Witnessed: 2026-12-02 16:25 EST, by a fresh agent (adversarial). Commit: 26cd63a2 + working-tree diff (`permissions.ts`, `permissions.test.ts`). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `system.view` is in `INSTANCE_PERMISSIONS` and maps to `["root"]` only | no | confirmed | `permissions.ts:28` → `"system.view": ["root"]` in the `as const satisfies Record<string, readonly Role[]>` object; `Role` is `"root" \| "user"` (`models/user.ts:9`); not in `WORKSPACE_PERMISSIONS` |
| 2 | The permission tests pass and show root alone holds it | no | confirmed | `vitest run permissions.test.ts` → 12 passed; the test loops over every instance permission for each person, and the sorted list of all permissions now has `system.view` |
| 3 | The tests fail without the fix | no | confirmed | Mutated a scratch copy: `["root","user"]` → 4 tests fail (admin in A, moderator, user, non-member); `["user"]` → 5 fail (root too); key removed → the all-permissions list test fails |
| 4 | Every other role and a workspace admin are refused | no | confirmed | A probe of 15 cases passed: `can()` is false and `requirePermission` throws for a workspace admin, a personal-workspace admin, a user, `role` of `moderator`, `admin`, `auditor`, `ROOT`, `" root"`, `"root\u200b"`, a missing role, `["root"]`, an object whose `toString()` gives `"root"`, and `null`; a root with a `user` membership is allowed. The lookup is `readonly string[].includes(user.role)`, a strict comparison (`permissions.ts:102`) |
| 5 | Nothing else maps permissions in a way that needs the new key | no | confirmed | `INSTANCE_PERMISSIONS` and `InstancePermission` are used only in `permissions.ts` and its test; access tokens carry no scopes (`0001_identity.ts:87-99`), so a token acts as its user's role; a disabled user can't get a session or a token (`access-tokens.ts:252`, `session.ts:142`) |
| 6 | Architecture guard tests that list domains include `operations` | no | confirmed | No test names domains one by one: the guards in `log/message-for-people.test.ts:31,56` read `readdirSync("../domains")` and skip a domain with no `exceptions/errors.ts` |
| 7 | The `operations` domain folders | no | confirmed | Missing at the time of the pass: git doesn't track empty folders, and nothing needed them yet. The PLAN's bullet is reworded: they arrive with their first files in tasks 2 and 3 |
| 8 | The changed files pass lint and typecheck | no | confirmed | `biome check` on both files → no fixes; `tsc` showed one error, `AuthShell.tsx: Cannot find module './signin-bg.jpg'`, from the worktree having no `next-env.d.ts` (written by `next typegen`), not from this diff |

**Overall:** met.

Notes from the pass, for later tasks: when `operations/exceptions/errors.ts` is added (task 3), `message-for-people.test.ts` requires each class to declare `override readonly name: string = "<Name>"` and the base class to set `readonly [MESSAGE_FOR_PEOPLE] = true`.

## Task 3 — The service and action

Witnessed: 2026-12-02 16:40 EST, by a fresh agent (adversarial). Commit: 31f0ba0e + working-tree diff (`operations/{actions,exceptions,services,models}`, `features/admin-system/`, `log/events.ts`). Machine: macOS 27.2.0, Node v26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `systemStatus` calls `requirePermission(actor.user, "system.view")` first; only root passes (a user, a workspace admin, a workspace moderator and a null user are refused) and nothing is read or counted before the check | no | confirmed | The check is the first line of the service's body, then the limiter, then the readers. The unit test covers the four refused cases and asserts the instance reader is never called. In a scratch copy, removing the check failed both tests; moving `limiter.consume` ahead of the check failed the rate-limit test |
| 2 | Each reader has its own 2-second deadline and runs in parallel; a hanging reader still returns the other panels | no | confirmed | `Promise.all` over `readPanel`, each with its own `setTimeout`. The never-resolving database reader gives `{ok:false,code:"timeout"}` and the other four panels `ok`. Deleting the timeout in scratch made the test hang to its 5 s limit |
| 3 | A reader that throws synchronously, rejects at once or rejects late gives no unhandled rejection and no stray error text; the code is stable | no | confirmed | `readPanel` wraps the reader in `Promise.resolve().then(load)` and `withDeadline` attaches `work.catch(() => {})`. A scratch probe with a database reader rejecting at 80 ms with a URL in its message (deadline 20 ms) gave `{ok:false,code:"timeout"}` and 0 `unhandledRejection` events after 200 ms. Adding the message to the failed result in scratch failed 2 tests |
| 4 | Failures are logged as `system.panel_failed` (in `EventName`); the page gets the code only | no | confirmed | `events.ts` has the entry (warn; `panel`, `code`, `err`). The run's log shows the event for the host, instance and database panels; the returned objects hold only `{ok:false,code}` and a test checks `10.0.0.5` is absent from the JSON |
| 5 | The thresholds are right at the boundaries (storage under 10% warning, under 2% error; event-loop p99 over 200 ms; failed job; database latency over 500 ms) | no | confirmed | `system-levels.ts` uses strict `<` and `>`; `system-levels.test.ts` and the service test pass. Boundary operators weren't mutated |
| 6 | The result of a fully configured instance holds no URL credentials, environment values, secrets or tokens | no | confirmed | `system-status.db.test.ts` stubs 7 secrets plus the machine's own secret-looking values, reads every panel for real and searches the JSON: 1 passed on SQLite, PostgreSQL, MySQL and MariaDB. Making the instance reader append `DATABASE_URL` in scratch failed it. Every field reviewed: `server` is the dialect and version, `lastResult.error` is `err.name`, cgroup values are numbers, only the storage path is a path |
| 7 | The rate limit is a new key, 30 a minute per person, and refused callers don't use root's allowance | no | confirmed | `system-limiter.ts`: name `system-status`, max 30, 60 s, key `system:<id>`, behind the permission check. Tests: the 31st read is refused with `retryAfterSeconds`; 40 attempts by a user don't affect root |
| 8 | The server action is wrapped in `serverAction`, exported from a `"use server"` file, reaches `requirePermission` through the service, and turns the limit error into a result | no | partly | `actions.ts` has `"use server"` and exports only `readSystemStatus = serverAction(...)`; the guard tests in `src/server/http`, `src/server/log` and `admin-system` pass. **Gap:** no test exercised `readSystemStatus`, `actions/system.ts` or the `too_many` mapping |
| 9 | The unit and db tests pass; lint and types are clean | no | confirmed | `vitest run --project unit` on operations, log, http and admin-system → 23 files, 282 passed; `--project db` on operations → 2 files, 6 passed; `biome check` → no fixes; `tsc --noEmit` → exit 0 |

**Overall:** not met. One gap (row 8) and one weak test (row 7's refused-callers test passed even if the limiter ran first, as it used another person's key).

### Re-check 1

Witnessed: 2026-12-02 16:42 EST, by a probe re-run. Commit: 31f0ba0e + working-tree diff. Machine: macOS 27.2.0, Node v26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 7 | Refused callers never consult the limit | no | confirmed | New test "never consults the limit for someone who is refused": a spy on `limiter.consume` is called 0 times for a user, a workspace admin and a null user. `vitest run --project unit src/server/domains/operations` → passed |
| 8 | The action's limit mapping, its rethrows and its wiring are tested | no | confirmed | The mapping moved into `features/admin-system/read.ts` (`toSystemRead`) and `read.test.ts` checks the status, `too_many` with `retryAfterSeconds: 12`, and that `ForbiddenError` and any other error go on. A new `actions/system.db.test.ts` runs the real action with a real session: root reads every panel, a user and an anonymous caller get `ForbiddenError`. `pnpm test:db:postgres`, `:mysql`, `:mariadb` on it → 2 passed each; SQLite → passed |
| 9 | The checks still pass | no | confirmed | `vitest run --project unit --project db src/features/admin-system src/server/domains/operations` → 7 files, 37 passed; `pnpm typecheck` → clean; `biome check --write` → no fixes left |

**Overall:** met.
