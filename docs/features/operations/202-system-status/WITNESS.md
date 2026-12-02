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
