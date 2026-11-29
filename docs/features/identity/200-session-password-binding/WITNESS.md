# 200 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — Decision

Witnessed: 2026-11-29 11:30 EST, by a fresh agent (blind). Commit: ffe814df + working-tree diff (docs/MVP/MVP.md, docs/features/identity/194-forgot-password-email/SPEC.md). Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | MVP.md §15 "Web sign-in" row says a session or access token a password check opens is kept only while that password is still the account's, naming 200 | no | confirmed | `git diff docs/MVP/MVP.md` → docs/MVP/MVP.md:1004 adds "A session or access token that a password check opens is kept only while that password is still the account's: checked once it's written, holding the account's row that every password write holds … (200, being built; owner, 2026-11-29)" |
| 2 | The MVP row matches 200's SPEC Goal and Scope "In": the check runs after the write while holding the account's row, covers two-factor's second step, and Change password writes only over the password it checked | no | confirmed | MVP.md:1004 has "checked once it's written, holding the account's row", "through two-factor's second step too" and "Change password writes only over the password it checked"; these match SPEC Goal and the In bullets "Two-factor's second step", "Change password" and "`rmk`'s password exchange" (access token) |
| 3 | The MVP row reflects Scope "Out": provider sign-ins are not covered | no | confirmed | MVP.md:1004 ends "a provider sign-in checks no password and isn't covered", which matches SPEC Out |
| 4 | 194's SPEC known limit says 200 closes it, consistent with 200's spec | no | confirmed | `git diff` of 194 SPEC.md:93-100 → "closed by [200](../200-session-password-binding/SPEC.md) (being built) … it then removes the sweep 100 ms after the commit"; drops the time-based wording 200's Decisions reject; the link resolves (docs:check green) |
| 5 | Nothing claims 200 is built | no | confirmed | MVP.md:1004 "(200, being built …)"; 194 SPEC.md:94 "(being built)"; README.md:329 and M32-open-sign-up-and-email.md:25 `specified`; 200 PLAN.md task 1 unticked. 194 SPEC.md:88-90 still describes the 100 ms sweep as current, correct since it is still in the code |
| 6 | No other MVP.md line contradicts 200's spec | no | confirmed | `grep -n -i "change password\|password change\|every session\|session.*password\|RESET_SETTLE\|last changed" docs/MVP/MVP.md` → only 520, 1004 and 1029; none says sessions survive a password change or uses a time-based rule |
| 7 | `pnpm witness:check` passes | no | confirmed | exit 0 |
| 8 | `pnpm docs:check` passes | no | confirmed | exit 0 |

**Overall:** met.

## Task 2 — The password fingerprint and the forced race

Witnessed: 2026-11-29 11:35 EST, by a fresh agent (blind). Commit: e6be18f7 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The fingerprint is HMAC-SHA256 of the stored hash, under an HKDF-SHA256 key from AUTH_SECRET with its own label, derived the same way as 194's flow token | no | confirmed | `password-fingerprint.ts:13` `hkdfSync("sha256", authSecret, Buffer.alloc(0), "password-fingerprint", 32)`, as `password-reset.ts:52`; `:22` `createHmac("sha256", key).update(storedHash)` → hex; no other code uses the label |
| 2 | Same hash and secret give the same value; any other hash or secret gives a different one (unit test) | no | confirmed | 3 files, 12 tests passed. Mutations: HKDF input fixed → "differs under another secret" fails; HMAC over `storedHash.slice(0,20)` → "differs for any other hash" and "equal values" fail |
| 3 | Fingerprints are compared in constant time | no | confirmed | `password-fingerprint.ts:26-29`: length, then `timingSafeEqual`; `checkedPassword` compares through `sameFingerprint` |
| 4 | The fingerprint is recorded only when a password check succeeds, in `emailAndPassword.password.verify` | no | confirmed | `better-auth.ts` verify `if (matches) recordPasswordCheck(...)`; mutation without `if (matches)` → "records nothing for a wrong password" fails |
| 5 | The store lives in memory for the request, is never shared between two requests, and is never logged or sent anywhere | no | confirmed | `password-checks.ts:12` AsyncLocalStorage, a new `Set` per run; no log, console or fetch in either module; mutation with one shared Set → "never shares a store" fails with 2 others |
| 6 | Every `auth.api` call runs in a store of its own (the `withPasswordChecks` wrapper) | no | partly | Behaviour holds (probe `zz-probe-wrapper.db.test.ts`: two concurrent sign-ins and a third each see only their own record), but with `return auth;` all 12 repository tests still pass |
| 7 | The wrapper doesn't break existing Better Auth use | no | confirmed | `vitest run src/server src/app src/components` (SQLite) → 415 files, 5169 passed, 27 skipped; `{...auth, api}` keeps `$context`; `signInEmail.path` kept through `Object.assign`; `tsc --noEmit`, `biome check` clean |
| 8 | The test hasher's `verify` can be paused after a successful check until released; `testAppAuth` takes a `hasher` option | no | confirmed | "holds a matching check until released" passes; mutation `void pause.gate` → fails; `test-auth.ts` passes `hasher` through |

**Overall:** not met: no test fails when the `withPasswordChecks` wrapper is removed (row 6).

Witnessed: 2026-11-29 11:38 EST, by a fresh agent (adversarial). Commit: e6be18f7 + working-tree diff (uncommitted). Machine: macOS (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The same hash under the same secret gives the same fingerprint (64 hex) | no | confirmed | 3 files, 12 passed; `password-fingerprint.test.ts:8-11` |
| 2 | Any other hash or secret gives a different fingerprint, and the fingerprint never contains the hash | no | confirmed | Mutation: key from `"fixed"` → "differs under another secret" fails |
| 3 | The key is HKDF-SHA256 from AUTH_SECRET with its own label, separate from the other derivations | no | confirmed | `password-fingerprint.ts:13`, info `"password-fingerprint"`; every other `hkdfSync` and INFO label in the app differs |
| 4 | Fingerprints are compared in constant time | no | confirmed | `password-fingerprint.ts:25-29`; only the length can leak, always 64 hex |
| 5 | The store is set only when the check succeeds | no | confirmed | `better-auth.ts:104`; mutation recording unconditionally → "records nothing for a wrong password" fails |
| 6 | The store is never shared between two requests | no | confirmed | Mutation with one shared Set → unit and db tests fail. Probe `probe2-200-adv.db.test.ts`: A paused after its check while B signed in, then 5 sign-ins at once on 2 users, store logged in `session.create.before` → every session saw only its own fingerprint |
| 7 | Every `auth.api` call runs in a store of its own, and a test covers it | no | partly | Behaviour holds (probe2), but mutation `return auth;` → all 12 tests still pass: the db test wraps its call in an outer `runWithPasswordChecks` |
| 8 | The Proxy keeps the endpoints' properties and `this`, and spies still work | no | confirmed | Mutation dropping `Object.assign(call, value)` → `better-auth-http.db.test.ts` fails (reads `.path`); `two-factor-sign-in.db.test.ts` (spies on `auth.api`) and `better-auth-http.db.test.ts` → 36 passed |
| 9 | No path verifies a password outside `auth.api` and then opens a session from it | no | confirmed | `auth-http.ts:16` serves only `/get-session` and `/ok`. `better-auth-two-factor-store.ts:230` `checkPassword` verifies outside any store, but its callers then call `auth.api.enableTwoFactor`, `disableTwoFactor` or `regenerateBackupCodes`, which check again inside their own store; task 3 must not count on `checkPassword` |
| 10 | The fingerprint lives only in memory, is never logged and never sent anywhere | no | confirmed | `passwordFingerprint` and `recordPasswordCheck` used only at `better-auth.ts:104` and `password-checks.ts:19`; no logger call, cookie or row |
| 11 | The test hasher's `verify` can be paused after a successful check and released | no | confirmed | Mutation removing `await pause.gate` → fails. Quirk: a second `pauseNextVerify()` replaces the first, whose `reached` never resolves |

**Overall:** not met: no test fails when the `withPasswordChecks` Proxy is removed (row 7).

### Re-check 1 (blind): row 6 and the diff since the last pass

Witnessed: 2026-11-29 11:40 EST, by a fresh agent (blind). Commit: e6be18f7 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 6 | Every `auth.api` call runs in a store of its own (the `withPasswordChecks` wrapper), and a test covers it | no | confirmed | 3 task files → 13 passed. "runs each auth.api call in a store of its own, empty when it starts" reads the store from inside `verify` and expects `[[], [], []]`. Mutation `return auth;` → that test fails; one shared module-level Set → it fails with "never shares a store…" and "records nothing for a wrong password" |
| 9 | `passwordChecksForTests()` returns a copy of the current store, or null outside one, and nothing outside tests uses it | no | confirmed | `password-checks.ts:34-37`; grep outside tests → only its definition; `biome check` clean |
| 10 | `pausableHasher` queues pauses, taken in order, one per matching check | no | confirmed | "takes two pauses in order" passes; mutations `pop()` and clearing the queue each fail it |

**Overall:** met.

### Re-check 1 (adversarial): rows 7 and 11, and the diff

Witnessed: 2026-11-29 11:41 EST, by a fresh agent (adversarial). Commit: e6be18f7 + working-tree diff (uncommitted). Machine: macOS (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 7 | Every `auth.api` call runs in a store of its own, and a test covers it | no | confirmed | 13 passed unmutated. Mutations (a) `auth` unwrapped, (b) one store shared by every call, (c) one store per auth instance → each fails the new test, (b) and (c) with others |
| 11 | The test hasher's pauses are taken in order, one per matching check | no | confirmed | `pending.push` / `shift()`; probe `-t twice` → `PAUSE p1`; mutations "last replaces the others" and `pop()` fail "takes two pauses in order" (by timeout) |
| 12 | (diff) `passwordChecksForTests()` gives a copy of the store, or null outside one, and only tests use it | no | confirmed | `password-checks.ts:34-37`; no caller outside tests; `biome check` clean |

**Overall:** met.
