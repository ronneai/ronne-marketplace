# 202 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. `[risky]` The permission.**
  - Add `system.view: ["root"]` to `INSTANCE_PERMISSIONS`.
  - Start the new `server/domains/operations/` domain: its folders arrive with their first files
    (`models`, `repositories` and `services` in task 2, `actions` and `exceptions` in task 3).
  - The architecture guard tests read the domains folder, so none lists domains to update.

  *Done when:* the permission tests show root alone has it, and every other role and a workspace
  admin is refused.

- [x] **2. The readers.** In `server/domains/operations/services/readers/`, one per panel, each
  returning its model or throwing:
  - Instance: `process.*`, `runtimeOf()`, the service manager (systemd's `INVOCATION_ID`, launchd's `XPC_SERVICE_NAME`), and an event-loop histogram started in
    `instrumentation.ts`'s `register()`.
  - Host: `node:os`, and cgroup v2 files read only when present.
  - Database:
    - export `serverVersion` from `server/db/checks.ts`
    - add `db/size.ts` with one query per dialect
    - read the migration level from Kysely's migration table
  - Storage:
    - add an optional `usage()` to `StorageAdapter`; the local adapter answers it with
      `fs.statfs` on the storage root, or its nearest existing parent
    - add a repository query summing the stored artifacts' `size` columns
  - Jobs: `jobStatus()` for each job named in `server/jobs/scheduler.ts`, and `RONNE_JOBS`.

  *Done when:* unit tests per reader with fakes, and `size.db.test.ts` on the three servers
  (`pnpm test:db:up`, only that file), including a refused size query giving "not reported".

- [ ] **3. `[risky]` The service and action.**
  - `systemStatus(actor)`:
    - calls `requirePermission(actor.user, "system.view")`
    - runs the readers in parallel, each with a 2-second deadline and the page's 4-second deadline
    - maps failures to stable codes and logs `system.panel_failed` (add it to `EventName`)
    - applies the fixed thresholds
  - The server action in `features/admin-system/actions.ts`, rate-limited through 109 (a new key,
    30 a minute).

  *Done when:*
  - A test with a hanging reader still returns the others.
  - A test refuses non-root users.
  - A test serialises the result of a fully configured instance and finds no URL credentials,
    environment values, secrets or tokens.

- [ ] **4. `[risky]` The page.**
  - `app/(app)/admin/system/page.tsx`: `notFound()` without `system.view`.
  - `features/admin-system/`: one component per panel, levels in the design tokens (amber and red
    only for warnings and errors), Refresh, and a 30-second refresh while the tab is visible.
  - A nav entry in the admin group.
  - The top bar's System link in `components/app-shell/AppShell.tsx`, beside `NotificationBell`,
    on every screen size. The (app) layout passes whether the person holds `system.view`, as it
    passes the nav counts. It is an icon button with an `aria-label`, current on
    `/admin/system`.
  - `messages/{en,pt-BR,fr-CA}/adminSystem.json`.

  *Done when:*
  - The component tests pass, including the top bar's link for each role.
  - The i18n key tests pass, and lint finds no raw text.
  - An end-to-end test shows root opens the page from the top bar's link and sees the panels,
    while a moderator sees no link and gets a 404.

- [ ] **5. Documentation.**
  - In a ronne-web worktree: *The System page* under Running Ronne › Monitoring, in three
    languages.
  - The `topics.ts` anchor in both repositories.
  - The two inline helpers in `Help.tsx`.

  *Done when:* the docs render tests pass, and every new helper's link lands on a real section.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.
