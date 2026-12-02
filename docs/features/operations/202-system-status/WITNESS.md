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

## Task 4 — The page

Witnessed: 2026-12-02 17:05 EST, by a fresh agent (adversarial). Commit: 2cb282bf + working-tree diff (`features/admin-system/`, `app/(app)/admin/system/page.tsx`, `adminSystem.json` ×3, `nav.ts`, `AppShell.tsx`, the layout and shell, `e2e/system.e2e.ts`). Machine: macOS 27.2.0, Node v26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The page calls `notFound()` without `system.view`: signed out, a moderator and any non-root get a 404 that doesn't confirm the page exists | no | confirmed | `page.tsx` reads `getCurrentUser`, then `if (!me \|\| !can(me, "system.view")) notFound()` before any read; `permissions.ts:28` is root's alone; the e2e moderator test got 404. Same pattern as the other Admin pages. A signed-out request wasn't tried live |
| 2 | The first render can't read around the rate limit, and a limit error doesn't crash the page | no | confirmed | The first read goes through `systemStatus(request)`, the same action and limiter; `toSystemRead` turns `SystemStatusLimitError` into `too_many` and the page shows a warning notice and no panels; other errors rethrow |
| 3 | One component per panel, each failing on its own | no | confirmed | `panels.tsx` and `PanelCard.tsx`: a failed panel shows "Couldn't read this" and a code word while the others render; the unit tests "shows a panel that couldn't be read…" and "shows the five panels" pass |
| 4 | Levels use tokens only, amber and red for warnings and errors, never colour alone | no | confirmed | `LevelBadge` renders `<Badge tone>` with the words "Warning" or "Problem" and nothing for ok; no raw colours; `SystemLink` uses the `accent`, `hairline`, `fg` and `focus` tokens |
| 5 | Nothing secret is rendered | no | confirmed | Every rendered field read: instance, host, database, storage (the folder path is allowed by the spec) and jobs hold no connection string or environment value |
| 6 | Refresh button, and a 30 s refresh only while the tab is visible, cleaned up on unmount | no | partly | `hooks.ts` is right by reading. **Gap:** no test covered the interval: removing the visibility guard, or the `clearInterval`, in a scratch copy left 15/15 passing |
| 7 | The action is rate limited and wrapped in `serverAction` | no | confirmed | `actions.ts`; the `src/server/http` and `src/app` guard tests pass |
| 8 | A nav entry in the Admin group, after Audit | no | confirmed | `nav.ts` adds `/admin/system` with `permission: "system.view"`, last in the group; the `navFor` and `groupNav` tests pass |
| 9 | The top-bar link is beside the bell, named "System status", `aria-current` on the page, shown for `system.view` only | no | partly | `AppShell.tsx` renders it before the bell, outside `lg:hidden`; the e2e root test saw it with `aria-current="page"`, the moderator saw none. **Gaps:** the shell test passed the prop by hand and nothing tested the per-role condition, nor `aria-current` on a sub-path |
| 10 | `adminSystem.json` in en, pt and fr, with matching keys and placeholders, and the namespace registered | no | confirmed | `src/i18n` tests pass; `shell.json` has `nav.system` in all three; `namespaces.ts` registers `adminSystem` |
| 11 | Lint finds no raw text; typecheck and the component tests pass | no | confirmed | `biome check` on the changed paths → no fixes; `pnpm typecheck` green; `vitest --project unit` on admin-system, components, i18n, app, http → 1157 passed, 1 failed in a test that read a file another process created and deleted during the run, and passed on its own rerun |
| 12 | The e2e test shows root opens the page from the top bar and sees the panels, and a moderator sees no link and gets a 404 | no | confirmed | `pnpm exec playwright test e2e/system.e2e.ts --project chromium` → 2 passed; the two new users are in `E2E_USERS`, `E2E_ROOTS` and `E2E_MODERATORS`; `/admin/system` is in the sweep list for root |

**Overall:** not met. Rows 6 and 9 are behaviour no test protected.

### Re-check 1

Witnessed: 2026-12-02 17:20 EST, by a probe re-run. Commit: 2cb282bf + working-tree diff. Machine: macOS 27.2.0, Node v26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 6 | The 30 s refresh runs only while the tab is visible and is cleaned up on unmount | no | confirmed | New `hooks.test.tsx` (fake timers, happy-dom): nothing is read before the first tick; a read every 30 s while visible; none while hidden; one at once when the tab is shown again (the page now does this, as the bell does); none after unmount. Mutation probes: removing the visibility guard fails "reads nothing on a tick while the tab is hidden"; removing the cleanup fails "reads at once when the tab is shown again…" and "stops reading once the page is gone"; the restored hook passes 8/8 |
| 9 | The link's per-role condition and its `aria-current` | no | confirmed | `canViewSystem` in `nav.ts` is what `loadShell` uses; the test gives it to root alone (a user, a moderator and an admin of a workspace, an owner of a personal workspace and nobody are refused). `SystemLink` is current on `/admin/system` and `/admin/system/history`, and not on `/admin/systematic`, `/admin/users` or `/`. `vitest run --project unit src/features/admin-system src/components/app-shell` → 89 passed |

**Overall:** met.

### Re-check 2

Witnessed: 2026-12-02 17:55 EST, by a probe re-run. Commit: 2cb282bf + working-tree diff. Machine: macOS 27.2.0, Node v26.

The owner asked for the page to follow a mock (a strip of four vital signs, icon headers, bars). A re-run of the changed surface only; the probes were not widened.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | Levels stay in tokens and in words after the redesign | no | confirmed | `Gauge` uses `bg-accent-strong`, `bg-warning` or `bg-error`, and carries its percentage in its `aria-label`; the vital signs repeat `LevelBadge`, so the page test counts four "Warning" badges and one "Problem" |
| 5 | Nothing secret is added | no | confirmed | The vital signs read only the panels' data; no new field is fetched |
| 11 | A new route segment doesn't break the telemetry allowlist | no | confirmed | `route-segments.test.ts` failed on `system` before; `ROUTE_SEGMENTS` now lists it, and the full unit run passes |
| 12 | The e2e and the phone sweep still pass | no | confirmed | `playwright test e2e/system.e2e.ts --project chromium` → 2 passed; `mobile-sweep … --project phone -g "as root"` → 3 passed (en, pt, fr) |

**Overall:** met.
