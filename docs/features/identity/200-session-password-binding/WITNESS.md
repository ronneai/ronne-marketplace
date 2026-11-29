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

## Task 3 — The check where sessions are made

Witnessed: 2026-11-29 12:15 EST, by a fresh agent (blind). Commit: eb47000d + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db test passes on SQLite, PostgreSQL, MySQL (and MariaDB) | no | confirmed | `vitest run …/session-password-binding.db.test.ts`, `pnpm test:db:postgres` / `:mysql` / `:mariadb` → 18 passed on each |
| 2 | Sign-in: a reset by email, a root reset and another session's Change password forced before the insert leave no session | no | confirmed | `pausableHasher` pauses `verify`, the writer runs, no new session ids; mutation `holds()` always true → all 4 "between the check and the insert" fail; refusing without deleting → the same 4 fail |
| 3 | Sign-in: the same writers forced after the insert, before the check, leave no session | no | confirmed | `onSessionWritten` runs the writer outside the request's store; mutation `holds()` true → all 4 "between the insert and the check" fail; `raced` row gone |
| 4 | Sign-in with no change keeps its session | no | confirmed | "keeps the session when nothing changed" → ok, 1 session, under every mutation |
| 5 | A refused sign-in has the wrong password's error, status and limit | no | confirmed | `invalidCredentials()` 401 `INVALID_EMAIL_OR_PASSWORD`; test compares with a wrong password (`toEqual`) and the next attempt is `rate_limited` at `max: 1` |
| 6 | Two-factor second step: the first step's fingerprint is kept in `2fa-password-<id>`, spent on use, and a missing row fails | no | confirmed | one row `^[0-9a-f]{64}$`, 0 after success, missing row → not ok; mutation `knows = () => true` in the verify branch → 4 tests fail; `expiresAt: verification.expiresAt` |
| 7 | Two-factor second step: tests cover a reset, a root reset and a Change password before and after the insert, and no change | no | partly | Code holds (probe P1, P2: refused, no session, 12/12 on three databases), but the tests have no Change password case and no after-the-insert case; the step answers `refused`, not a wrong password's answer |
| 8 | Two-factor on or off: the same writers before and after the insert leave no session, no change keeps one, losing answers signed out | no | partly | Only two cases tested. Probes P4, P3 `SECOND=1`, P5 hold; **P3 without `SECOND`** (writer during Ronne's `checkPassword`) throws `APIError: Invalid two factor cookie` instead of `not_signed_in` |
| 9 | The check holds the same row every password write holds, at READ COMMITTED, after Better Auth's transaction commits | no | confirmed | `readCommittedTransaction` + `forUpdate` on `user`; `setPassword` locks the same row; `with-hooks.mjs:33-34` queues `create.after` with `queueAfterTransactionHook`. Lock not shown by a mutation |
| 10 | A replacing session is kept only if the one it replaces still exists (Change password excepted) | no | confirmed | `replaces = current && path !== "/change-password"`; mutation `replaces = null` → "the session it replaces ended meanwhile" fails |
| 11 | SQLite edge case: never the outer `db` | no | partly | `keepSession(db, …)` opens its own transaction on the outer `db`; safe after the commit, but contradicts the Edge cases line |
| 12 | Other edge cases (same-password reset, two sign-ins at once, `AUTH_SECRET` rotated) | no | can't check here | out of budget |
| 13 | Data: no new table or migration; the extra row holds only the fingerprint and expires with the challenge | no | confirmed | no migration; `value: known.join(",")`; the challenge's `expiresAt` |

**Overall:** not met: tests miss cases the *Done when* lists (rows 7, 8), turning two-factor off throws when the reset lands during its first password check (row 8), and the SQLite edge case contradicts the code (row 11).

Witnessed: 2026-11-29 11:52 EST, by a fresh agent (adversarial). Commit: eb47000d + working-tree diff (uncommitted). Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Sign-in: four writers between the check and the insert leave no new session, `invalid_credentials` | no | confirmed | 18/18 on SQLite, PG, MySQL, MariaDB; mutation skipping the comparison → 14 of 18 fail |
| 2 | Sign-in: the four writers between the insert and the check leave the raced session deleted | no | confirmed | same runs; the same mutation fails them |
| 3 | No change keeps the session; a sign-in sent with a session cookie is still refused as a sign-in | no | confirmed | probe P1 → `invalid_credentials` on three databases |
| 4 | A refused sign-in has a wrong password's error, status and limit | no | confirmed | `toEqual` a wrong password, then `rate_limited`; same `auth.sign_in_failed` row |
| 5 | Second step: reset, root reset and Change password, before and after the insert | no | partly | Not tested: Change password between the steps, anything after the insert. Probes P3, P4 hold on three databases; mutation `knows = () => true` → 4 of 18 fail |
| 6 | Pending row: fingerprint only, expires with `2fa-<id>`, spent on use, not made for `2fa-attempts-`, `trust-device-` or its own rows | no | confirmed | P7: identical `expires_at` on three databases; `isTwoFactorChallenge` excludes both prefixes |
| 7 | Second step refused like a wrong password | no | partly | P8, P9 → `refused`, shown with a wrong password's words, audited `auth.two_factor_failed` `reason:"refused"`, counts nothing on the login limit; no test |
| 8 | On or off losing answers as signed out; tests cover the writers before and after | no | partly | Only two cases tested; P6 holds; **P6a** (root reset after `checkPassword`, before `checkCode`) throws `Invalid two factor cookie` on three databases |
| 9 | The after hook can't be skipped or its error swallowed | no | confirmed | `queueAfterTransactionHook` runs at once outside a transaction; only Change password wraps in `runWithTransaction`, whose pending hooks rethrow after commit; no `cookieCache` |
| 10 | Legitimate flows still work | no | confirmed | P2 Change password ok, 1 session; two-factor and SSO tests 133/133 |
| 11 | `recordPasswordWrite` doesn't let a request know a password it didn't check or write | no | confirmed | only hashes the request produced can match; Change password over a reset is task 4 |
| 12 | SQLite: never the outer `db` | no | partly | the code uses the outer `db` after the commit; the Edge cases line says the opposite |

**Overall:** not met: coverage incomplete for the second step and for turning two-factor on or off, and turning it off throws during a reset instead of answering as signed out.

### Re-check 1 (blind): rows 7, 8, 11, 12 and the diff

Witnessed: 2026-11-29 12:05 EST, by a fresh agent (blind). Commit: eb47000d + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db test passes on SQLite, PostgreSQL, MySQL and MariaDB | no | confirmed | 42 passed on each |
| 7 | Second step: the four writers between the steps or between the insert and the check are refused with `refused` and leave no session; no change signs in; a missing pending row is refused | no | confirmed | 8 writer cases plus the two others; mutation `knows = () => true` → 9 failed / 33 passed; probe R4 → one `auth.two_factor_failed` row `{"method":"backup_code","reason":"refused"}` |
| 8 | On and off: the session-ending writers before and after the insert answer `not_signed_in` and leave no session; no change works | no | confirmed | Off: 4 writers × 3 moments + no change; on: 3 writers × 2 moments + replaced session ended + no change. P3 without `SECOND` → `not_signed_in` on SQLite, PG, MySQL (threw before). Reverting the `signedOut` fix → the 3 "during its first password check" tests fail. `verifyChallenge` doesn't use `signedOut` |
| 11 | SQLite edge case: own transaction on the app's database, safe because it runs after Better Auth's commit | no | confirmed | SPEC now says so; `readCommittedTransaction(db, …)`; `with-hooks.mjs:33-34`; 42 SQLite tests finish |
| 12 | Same-password reset refuses the racing sign-in; two sign-ins at once both kept; a non-matching pending fingerprint is refused | no | confirmed | `recheck-probe.db.test.ts` 4/4: R1 `invalid_credentials`; R2 both ok, 2 sessions; R3 `refused` (stands in for a rotated `AUTH_SECRET`) |

**Overall:** met. Remark: Behaviour's opening said a refused request has no audit row of its own, while the second step writes `auth.two_factor_failed`; reworded after this pass ("beyond what that failure writes").

### Re-check 1 (adversarial): rows 5, 7, 8, 12 and the `signedOut` change

Witnessed: 2026-11-29 12:04 EST, by a fresh agent (adversarial). Commit: eb47000d + working-tree diff (uncommitted). Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | Second step: four writers between the steps and after the insert answer `refused`, no new session; no change signs in | no | confirmed | 42/42 on four databases; P3, P4 → `refused` on three |
| 7 | The second step answers `refused`, audited `auth.two_factor_failed`, counting nothing more on the limit | no | confirmed | P9 (max 2): first step, refused second step, then the new password's sign-in allowed; last audit row `auth.two_factor_failed` `reason:"refused"`; shown by the probe, not a test |
| 8 | Turning on or off that loses answers as signed out, for every listed writer and moment | no | confirmed | 42/42; P6a now `not_signed_in` on three databases; `signedOut`'s new term set to `false` → 3 of 42 fail |
| 12 | SQLite: SPEC edge case matches the code | no | confirmed | rewritten line matches `session-password-guard.ts`; only `update-user.mjs:173` runs `runWithTransaction`, its after-hooks after commit |
| 13 | The `signedOut` change can't turn a real wrong code or a second-step case into "signed out" | no | confirmed | `verifyChallenge` maps `INVALID_TWO_FACTOR_COOKIE` to `expired` through `CHALLENGE_REFUSALS`; every `signedOut` caller checks the wrong-code codes first; with a live session Better Auth never takes the cookie path; two-factor tests 85/85 |
| 14 | The spent-code edge case is true | no | confirmed | P3, P8, P9: `codes[0]` spent before the refusal; `valid()` creates the session after the code is used |

**Overall:** met. Weak spot noted: turning off with a bare write during the first check asserts only `ok: false`.

## Task 4 — Change password, conditional

Witnessed: 2026-11-29 12:18 EST, by a fresh agent (blind). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Change password is a server-only endpoint `/ronne/change-password`, registered in `better-auth.ts`, called by the session store | no | confirmed | `better-auth-change-password.ts:47-58` (`sensitiveSessionMiddleware`, `SERVER_ONLY`); registered before `nextCookies()`; `better-auth-session-store.ts:72`; `auth.handler(POST …/ronne/change-password)` → 404; `auth-http.ts:16` allows only `/get-session`, `/ok` |
| 2 | Written only while the stored hash is the one checked, holding the account's row; every session ends in that transaction | no | confirmed | `readCommittedTransaction`, `forUpdate(user)`, `UPDATE … WHERE exactEquals(password, checked)`; mutation without the condition → SQLite 3 fail, MySQL 2 fail |
| 3 | Racing a reset before its write → `wrong_password`, reset's password stays, no session for the changer | no | confirmed | 6/6 on SQLite, PG, MySQL, MariaDB |
| 4 | A reset after the write, before the session check → `wrong_password`, no session | no | confirmed | mutation (session check skipped for `/ronne/change-password`) → both fail with `{ ok: true }` |
| 5 | Two Change passwords at once → exactly one written | no | confirmed | passes on all 4. Remark: without the conditional write it still passes on MySQL |
| 6 | A normal change is unchanged | no | confirmed | mutation (path removed from `CHANGE_PASSWORD_PATHS`) → 4 fail |
| 7 | A refused change is `wrong_password` | no | confirmed | `session.ts:224-225`; store maps `INVALID_PASSWORD` to false |
| 8 | A refused change records nothing | no | confirmed | probe: 0 `user.password_changed` rows after every refused race, 1 after two-at-once, on SQLite, PG, MySQL |
| 9 | SPEC says Change password moved to Ronne's endpoint and why | no | confirmed | Scope, the new edge case and Decisions match the code |

**Overall:** met. Remark: the endpoint doesn't check password length itself (its caller does).

Witnessed: 2026-11-29 12:22 EST, by a fresh agent (adversarial). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Racing a reset before its write writes nothing, keeps the reset's password, leaves no session | no | confirmed | 6/6 on four databases; mutation without the condition → both fail on SQLite and MySQL; P9 (case change of the stored hash) → `wrong_password` on PG, MySQL, MariaDB |
| 2 | A reset after the write leaves no session, answers a wrong current password, writes no audit row | no | confirmed | mutation (path dropped) → both fail; P7 → 0 audit rows, 0 sessions on four databases |
| 3 | Two Change passwords at once: exactly one written, and the test shows it | no | partly | without the compare-and-set the test still passes on MySQL and MariaDB (the session check alone gives 1 ok, 1 wrong) |
| 4 | A normal change is unchanged | no | confirmed | 22 other db files calling `changePassword(` pass on PG and MySQL (364 each); full web suite 7186 passed; P8 NFC/CRLF kept as typed |
| 5 | `/ronne/change-password` is server-only, and Better Auth's `/change-password` isn't served | no | confirmed | P2 → 404 for every spelling through `handleAuthRequest`; `auth.handler` direct: Ronne's 404 (`SERVER_ONLY`), Better Auth's 200, so the allowlist is its only guard; nothing calls `auth.api.changePassword` |
| 6 | The replacement session never outlives the old one | no | confirmed | P3: equal `expires_at` on four databases |
| 7 | No session, or a wrong current password: refused, nothing written | no | confirmed | P6 `not_signed_in`; P4 `wrong_password` |
| 8 | Kept only when … the request's own session still exists | no | not met | P1: verify paused, every session deleted with no password change (Reset two-factor), released → `{"ok":true}` and a session for the changer, on four databases |
| 9 | What Better Auth's route checked and Ronne's doesn't | no | confirmed | Remark: no min/max length in the endpoint; P5 accepted 2 characters directly; the service validates first |

**Overall:** not met: the two-at-once test is blind on MySQL and MariaDB (row 3), and Change password keeps a new session when its own session ended mid-change (row 8).

### Re-check 1 (blind): rows 2, 3, 5, 7 and the spec

Witnessed: 2026-11-29 12:28 EST, by a fresh agent (blind). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | Holding the account's row, the new password is written only while the request's own session still exists and the stored hash is still the one checked | no | confirmed | `better-auth-change-password.ts:95-118`; mutation (session check removed) → 4 fail on all four databases; mutation (conditional write removed) → "only the password changed" fails on all four |
| 3 | Resets before the write → `not_signed_in`; after → `wrong_password`; bare write → `wrong_password`; sessions ended, password kept → `not_signed_in` | no | confirmed | SQLite 18 files, 282 passed; race file 8 passed on PG, MySQL, MariaDB |
| 5 | Two at once: first ok, second `not_signed_in`, one password written | no | confirmed | passes on all four; the session-check mutation fails it on all four; 1 `user.password_changed` row |
| 7 | A refusal is `wrong_password`, or `not_signed_in` when its session ended, and records nothing | no | confirmed | `SESSION_ENDED` → `"signed_out"` → `not_signed_in` before `record()`; probe: 0 audit rows after every refused case, 9/9 on SQLite, PG, MySQL |
| 9 | SPEC and PLAN describe the session-ended refusal, the endpoint's checks and the two-at-once outcome | no | confirmed | diffed; all match the code |
| 10 | The endpoint checks the new password's rules and the current password's length itself | no | confirmed | direct calls: `"a"` and 300 characters → `PASSWORD_INVALID`; 5000-character current → `INVALID_PASSWORD`; 20 `é` → ok |

**Overall:** met.

### Re-check 1 (adversarial): rows 3, 8 and 9

Witnessed: 2026-11-29 12:28 EST, by a fresh agent (adversarial). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 3 | Two at once: exactly one written, and the tests catch a missing guard on every dialect | no | confirmed | 8/8 on four databases; compare-and-set mutation → 1 fails on SQLite, MySQL, MariaDB; session-check mutation → 4 fail on MariaDB; P11 double submit → one ok, one `not_signed_in` |
| 8 | The new session is kept only while the request's own session still exists | no | partly | P1 closed (`not_signed_in`, 0 sessions on four databases). **P10**: every session deleted, no password change, between the write's commit and `createSession` → `{"ok":true}`, 1 session, on four databases (`replaces = null` for Change password) |
| 9 | The endpoint enforces the length rules itself | no | confirmed | P5: 2 and 10,000 characters → `PASSWORD_INVALID` on four databases |

**Overall:** not met: P10 (row 8).

### Re-check 2 (blind): the split session delete, the replace rule, `keepSession`'s outcome

Witnessed: 2026-11-29 12:34 EST, by a fresh agent (blind). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 11 | A normal change still leaves exactly one session: others end in the transaction, the request's own once the new one is kept | no | confirmed | `better-auth-change-password.ts:115-119`, `:126`; mutation (the delete at 126 removed) → `expected 2 to be 1` on SQLite and MySQL |
| 12 | Ronne's route follows the replace rule, so a session that ended after the write refuses the new one | no | confirmed | `better-auth.ts:219`; the two new tests pass; the old exemption put back → both fail on SQLite and MySQL |
| 13 | `keepSession` returns `kept`, `password` or `session`; Change password answers `INVALID_PASSWORD` only for `password` | no | confirmed | mutation (`INVALID_PASSWORD` for every refusal) → the two new tests fail on SQLite and MySQL |
| 14 | The earlier race cases answer as before | no | confirmed | SQLite 15 files, 117 passed; race file 10 passed on MySQL and PG |
| 15 | SPEC's Change password bullet describes the split delete and the refusal after the write | no | confirmed | SPEC.md 57-60 matches the code |

**Overall:** met. Remark: a password write that ends no sessions, landing after Change password's write and before the check, leaves the changer's old session (probe3, SQLite and MySQL); no writer in the app does that today.

### Re-check 2 (adversarial): row 8, and what the diff touches

Witnessed: 2026-11-29 12:34 EST, by a fresh agent (adversarial). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | Change password keeps its new session only while the request's own session still exists | no | confirmed | P10 → `not_signed_in`, 0 sessions on four databases; P1 → the same; exempting the route again → the two new tests fail on MariaDB |
| 8a | A change refused as signed out after its write leaves the account as a refused change should | no | not met | P10 on MySQL and SQLite: `not_signed_in`, but the new password is stored and signs in, with no `user.password_changed` row, no notice, no token revocation, 128's hold not cleared |
| 3 | Two at once: exactly one written | no | confirmed | P11 → one ok, one `wrong_password` (compare-and-set), 1 session, on four databases |
| 9 | The diff touches nothing else | no | confirmed | P3 expiry equal on four; 55 passed on SQLite, 52 on PG, MySQL, MariaDB |

**Overall:** not met: row 8a. Two re-checks done: the owner decides the next step (state-witness.md).

The owner chose another round after re-check 2 (2026-11-29): a change whose session ends after its write stands and is recorded.

### Re-check 3 (blind): a change whose session ended after its write; the old session in `finally`

Witnessed: 2026-11-29 12:41 EST, by a fresh agent (blind). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 16 | Only the sessions end after the write: the change stands, recorded, `{ ok: true, signedOut: true }` | no | confirmed | race file 11 on SQLite and MySQL; mutation (return before `record()`) → the 2 new tests fail on both; probe4 "sessions" → 1 audit row, 0 sessions on SQLite, MySQL, PG |
| 17 | The action sends `signedOut` to `/sign-in?reset=done` | no | confirmed | `features/account/actions.ts:26-27`; `account.test.tsx` passes |
| 18 | A reset writing over the change still answers `wrong_password` | no | confirmed | the after-write reset tests pass on SQLite and MySQL |
| 19 | The old session ends whether the new one is kept or refused | no | confirmed | `finally`; probe3 → 0 sessions (1 in re-check 2) |
| 20 | Disabling after the write leaves the change standing and recorded | no | not met | probe4 "disable" (between commit and `createSession`): throws `Invalid email or password`, new password stored, 0 `user.password_changed` rows, on SQLite, MySQL, PG |
| 21 | SPEC and PLAN match the code | no | partly | all but disabling, per row 20 |

**Overall:** not met: row 20.

### Re-check 3 (adversarial): row 8a, and what the diff touches

Witnessed: 2026-11-29 12:41 EST, by a fresh agent (adversarial). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8a | Session ends after the write: the change stands and is recorded | no | confirmed | P10b → `{ok, signedOut}`, 0 sessions, 0 live tokens, 1 audit row on four databases; mutation of the conversion → both new tests fail. The notice is read in `record()`, not seen (no mail in the probe) |
| 8b | No refused change leaves its password written without a record | no | partly | P12/P13 (disabled after the write, before `createSession`) → throws, password stored, no audit row, on four databases |
| 8c | No recorded change that didn't stand | no | confirmed | password checked before the session in `keepSession`; after-write reset tests pass on four |
| 8 | Own session must exist; double submit | no | confirmed | P1, P11 on four databases |
| 9 | The diff touches nothing else | no | confirmed | SQLite 53 passed; PG, MySQL, MariaDB 31 each |

**Overall:** not met: row 8b.

### Re-check 4 (blind): row 20, and the diff

Witnessed: 2026-11-29 12:46 EST, by a fresh agent (blind). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 20 | Disabling after the write leaves the change standing and recorded, the person sent to sign in | no | confirmed | probe4 "disable" → `{ok, signedOut}`, 1 `user.password_changed`, new password stored, 0 sessions on SQLite, MySQL, PG; mapping removed → the new test fails on SQLite and MySQL |
| 22 | Disabled or erased before the write: nothing written, `not_signed_in` | no | confirmed | `FOR UPDATE` filters on `disabled_at`/`erased_at`; both filters removed → "marked disabled" fails on SQLite and MySQL |
| 23 | The seam is for tests only and runs between the commit and `createSession` | no | confirmed | passed only when given; called after the transaction, before the `try` |
| 24 | The earlier cases still answer as before | no | confirmed | race file 15 on SQLite, MySQL, PG |
| 21 | SPEC and PLAN match the code | no | confirmed | SPEC 57-64, PLAN 59-61 |

**Overall:** met.

### Re-check 4 (adversarial): row 8b, and what the diff touches

Witnessed: 2026-11-29 12:46 EST, by a fresh agent (adversarial). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8b | No refused change leaves its password written without a record | no | confirmed | P12 (`adminDisableUser` after the write), P13 (flag only), P15 (`erased_at` flag only) → recorded, on four databases; the lock's `disabled_at` filter removed → "marked disabled" fails on MariaDB |
| 8d | Erasing in the same window: no recorded change that didn't stand | no | partly | P14 (`adminEraseUser` in `onPasswordWritten`) → `ok, signedOut` and a `user.password_changed` row by the erased user after `user.erased`, with `queueSecurityNotice` on the erased row, on four databases |
| 9 | The diff touches nothing else | no | confirmed | 18 on SQLite; race file 15 on PG, MySQL, MariaDB |

**Overall:** not met: row 8d.

### Re-check 5 (blind): an account erased right after the write

Witnessed: 2026-11-29 12:51 EST, by a fresh agent (blind). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 25 | Erased right after the write: nothing recorded, `not_signed_in` | no | confirmed | `record()` locks with `lockUnerased` first and returns false; `FOR UPDATE … WHERE erased_at is null`; the new test passes on SQLite (17 files, 287) and MySQL (16); `lockUnerased` always true → it fails on both |
| 26 | A normal change still records exactly once | no | confirmed | probe5 (count = 1 on "as before") on SQLite and MySQL |
| 27 | The interface change type-checks across the app | no | confirmed | `tsc --noEmit` clean; implemented only in the Kysely repository |
| 28 | SPEC and PLAN match | no | confirmed | SPEC 67-69, PLAN 61 |

**Overall:** met.

### Re-check 5 (adversarial): row 8d, and this diff only

Witnessed: 2026-11-29 12:51 EST, by a fresh agent (adversarial). Commit: 2c67eb2c + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8d | Erasing right after the write records nothing (no audit row, notice, token step or 128 hold), `not_signed_in` | no | confirmed | P14 (`adminEraseUser` in `onPasswordWritten`) → `not_signed_in`, no account row, 0 sessions, 0 live tokens, 0 outbox rows, audit ends at `user.erased`, on four databases; the check removed → the test fails on MySQL |
| 8b | No regression for disabling after the write | no | confirmed | P12, P13 → `{ok, signedOut}`, one `user.password_changed`, on four databases |
| 9 | The diff touches nothing else | no | confirmed | 36 on SQLite; race file 16 on PG, MySQL, MariaDB. P15 (`erased_at` flag alone, a state erasure never leaves) → nothing recorded; noted only |

**Overall:** met.

## Task 5 — `rmk`'s password exchange

Witnessed: 2026-11-29 13:04 EST, by a fresh agent (blind). Commit: 9b6da313 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A db test races a reset against the exchange and finds `invalid`, no token and no `access_token.created` row | no | confirmed | `token-exchange-race.db.test.ts`; whole web suite on SQLite 581 files, 7203 passed; 16 exchange files 175 passed on PG, MySQL, MariaDB; `lockPasswordStill` always true → the 3 reset cases fail |
| 2 | The exchange's existing tests pass | no | confirmed | the 16 files calling `exchangePasswordForToken`/`exchangePassword(` pass on four databases |
| 3 | The token is made in `createToken`'s transaction only while the account isn't disabled or erased and its password is the hash checked | no | confirmed | `access-tokens.ts:96-100`, `token-exchange.ts:169-184`, `kysely-token-repository.ts:133-155`; dropping the `disabled_at` filter → "disabling" fails |
| 4 | That transaction holds the account's row (locking reads) | no | partly | probe (uncommitted password update held while the exchange runs) → `invalid`, 0 tokens on PG, MySQL, MariaDB; without `forUpdate` the probe fails on PG and MySQL, but the task's test still passes 5/5 |

**Overall:** not met: no test fails without the lock (row 4).

Witnessed: 2026-11-29 12:58 EST, by a fresh agent (adversarial). Commit: 9b6da313 + working-tree diff (uncommitted). Machine: macOS (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A db test races a reset against the exchange: `invalid`, no token | no | confirmed | 5/5 on four databases; not passing `found.passwordHash` → 4 fail |
| 2 | The exchange's existing tests pass | no | confirmed | `api-v1`, `device-grants` + race 42/42 on four; `access-tokens`, `token-policy`, `device-api` 35/35 on SQLite; `tsc` clean |
| 3 | The token's transaction holds the account's row and checks disabled, erased and the hash | no | confirmed | probe A (reset holding the row, uncommitted) → waits, `invalid`, 0 tokens on PG, MySQL, MariaDB; probe C (erase during the check) → invalid on four |
| 4 | Locking reads, for MySQL's REPEATABLE READ | no | confirmed | both `forUpdate` dropped → probe A gets a token on MySQL and PG; probe B leaves it live |
| 5 | The hash compare is exact | no | confirmed | probe D (one letter's case flipped) → invalid on four; plain `=` → MySQL and MariaDB hand out a token |
| 6 | The committed tests cover rows 3-5 | no | not met | with either mutation, the race test still passes 5/5 on MySQL and PG |
| 7 | A refusal answers like a wrong password, audit row included | no | confirmed | probe F: identical `auth.sign_in_failed` rows and answers |
| 8 | A reset just after the token's transaction commits still revokes the token | no | confirmed | probe B: token revoked on four; a reset by email with "keep my tokens" keeps it, by design |
| 9 | Normal exchanges still work | no | confirmed | probe E (Unicode/CRLF password, upper-case email, name collisions), probe G (5 at once) on four |
| 10 | No other path checks a password and then makes a token without this check | no | confirmed | only the web form (session), the device grant (no password) and this exchange call `createToken`/`createWithFreeName` |

**Overall:** not met: row 6. Also noted, outside task 5: root's `resetPassword` doesn't call `denyApprovedDeviceGrants`, which the reset by email does (read, not run).

### Re-check 1 (blind): row 4

Witnessed: 2026-11-29 13:07 EST, by a fresh agent (blind). Commit: 9b6da313 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | The token's transaction holds the account's row, and a test fails without the lock | no | confirmed | unmutated: SQLite 6 passed, 1 skipped (servers only); PG, MySQL, MariaDB 7/7. Both `forUpdate` removed → "waits for a reset holding the account's row" fails on PG, MySQL, MariaDB. Plain `=` → the letter-case test fails on MySQL and MariaDB |

**Overall:** met.

### Re-check 1 (adversarial): row 6

Witnessed: 2026-11-29 13:06 EST, by a fresh agent (adversarial). Commit: 9b6da313 + working-tree diff (uncommitted). Machine: macOS (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 6 | The committed tests cover the locking reads and the exact compare | no | confirmed | SQLite 6 + 1 skipped, servers 7/7; without `forUpdate` the lock test fails on PG, MySQL, MariaDB; plain `=` → the letter-case test fails on MySQL and MariaDB |

**Overall:** met. Remark: if the password check ever took longer than the lock test's 500 ms wait, the test would pass without catching a lost lock (not a flake).

## Task 6 — Every writer, and 194's stopgap

Witnessed: 2026-11-29 13:24 EST, by a fresh agent (blind). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The writers test passes | no | confirmed | 3 passed |
| 2 | It fails on an unlisted writer of `account.password` | no | partly | SSO `linkAccount` changed to set a password → fails; raw `sql` and `updateTable("account as a")` writers pass; `apps/web/scripts/` isn't scanned |
| 3 | Every real writer today is listed and holds the user row | no | confirmed | `setPassword` (`forUpdate`, called inside transactions), `insertUser` (new account), `changePasswordPlugin` (`forUpdate`), SSO `linkAccount` (`password: null`); removing `setPassword`'s lock fails test 2 |
| 4 | No call goes through Better Auth's own password endpoints | no | confirmed | none found; HTTP serves `/get-session`, `/ok`; adding `auth.api.resetPassword(...)` fails test 3 |
| 5 | `RESET_SETTLE_MS`, the sweep and `deleteSessionsUpTo` are removed | no | confirmed | `git diff`; grep → only docs |
| 6 | The "session can't be found" throws are now refusals | no | partly | the code changed; no test covers it (the old throw back → 194's files, change-password-race, two-factor-sign-in all pass on SQLite and PG) |
| 7 | 194's db tests pass on SQLite | no | confirmed | 4 files, 75 passed, 6 skipped |
| 8 | 194's db tests pass on PostgreSQL, MySQL and MariaDB | no | confirmed | 81 passed on each |
| 9 | The reset's e2e passes | no | can't check here | not run (another witness ran alongside) |
| 10 | 194's SPEC is updated | no | confirmed | `194/SPEC.md:88-99` |
| 11 | 194's PLAN notes are updated | no | partly | the new note is there, but `:118-124` still describe the sweep and the throw as current |

**Overall:** not met: rows 2, 6, 9, 11.

Witnessed: 2026-11-29 13:36 EST, by a fresh agent (adversarial). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The writers test passes | no | confirmed | 3 passed |
| 2 | Today's listed writers are every real write of `account.password` | no | confirmed | grep of `apps/web/src`, `apps/web/scripts`, `scripts/`, `packages/*/src`; Better Auth's `updatePassword` only in its unused reset/set-password and admin routes |
| 3 | The test fails on an unlisted writer | no | not met | probes pass all 3 tests: a shorthand `password` after another field, `.set(patch)`, raw `sql`, `account as a`, `(auth.api as any)["resetPassword"]`, `const { setPassword } = auth.api`, any writer under `apps/web/scripts/` |
| 4 | It checks each listed writer holds the account's row | no | partly | removing the lock fails test 2, but moving `setPassword`'s lock below the write passes |
| 5 | Better Auth's own password endpoints are banned | no | confirmed | `auth.api.setPassword(…)` fails test 3; the routes Ronne calls write no password |
| 6 | The sweep and `deleteSessionsUpTo` are removed | no | confirmed | `git diff`; grep |
| 7 | The throws are gone, and such a sign-in is refused | no | confirmed | the code; remark: no test reaches the session store's branch |
| 8 | 194's db tests pass on the three databases | no | confirmed | 15, 24, 29 passed on each (one MariaDB run hit a core rebuild, passed on rerun) |
| 9 | Without the sweep, a sign-in racing `completeReset` gets no session | no | confirmed | an added `expect(...ok).toBe(false)` passes on PG, MySQL, MariaDB; `keepSession` always kept → fails on PG and MySQL |
| 10 | A two-factor second step racing a reset is refused | no | confirmed | 42 passed on four databases |
| 11 | 194's SPEC and PLAN are updated | no | confirmed | `git diff` |
| 12 | The reset's e2e passes | no | can't check here | told not to run Playwright |

**Overall:** not met: rows 3 and 4.

### Re-check 1 (blind): rows 2, 6, 9 and 11

Witnessed: 2026-11-29 13:30 EST, by a fresh agent (blind). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | The writers test fails on an unlisted writer | no | partly | raw `sql` and `account as a` now fail it; still passing: `upsert(db, dialect, "account", …)` (the repo's helper, used by 6 repositories), a table name in a const, `"public.account"`, a computed endpoint name |
| 6 | The "session can't be found" throws are refusals, each tested | no | confirmed | each throw put back fails its new test (session store unit; second step db on SQLite and PG); binding test 43 passed on four databases |
| 9 | The reset's e2e passes | no | confirmed | `next build` → 0; `playwright test e2e/forgot-password.e2e.ts --project chromium` → 2 passed |
| 11 | 194's PLAN notes are updated | no | confirmed | `:118` and `:122` marked superseded; the new note at the end |

**Overall:** not met: row 2 (`upsert`).

### Re-check 1 (adversarial): rows 3, 4 and the diff

Witnessed: 2026-11-29 13:31 EST, by a fresh agent (adversarial). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 3 | The writers test finds every write to `account` | no | not met | last pass's probes now fail; still passing: a const table name, `sql.table("account")`, `sql.id("account")`, `"public.account"`, `const a = auth.api; a.setPassword`, `Reflect.get(auth.api, "setPassword")`, `internalAdapter.linkAccount`/`createAccount` with a password, `adapter.update({ model: "account" })`, an `internalAdapter` alias |
| 4 | It checks each listed writer holds the row before it writes | no | not met | a non-async `overwritePassword: (…) => db.updateTable("account")…` after `setPassword` is credited to `setPassword` and passes; a lock in a comment counts; a lock on `trx` with the write on `db`, or on another user's row, passes |
| D1 | A sign-in whose session vanished after the check is refused | no | confirmed | the throw back fails the new unit test |
| D2 | A second step whose session vanished after the check is refused | no | confirmed | the throw back fails the new db test; 43 passed on four databases |
| D3 | The three test files pass | no | confirmed | 50 passed |

**Overall:** not met: rows 3 and 4.

### Re-check 2 (blind): row 2

Witnessed: 2026-11-29 13:34 EST, by a fresh agent (blind). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | The writers test fails on an unlisted writer | no | partly | in a file not in `FILES`: `upsert(…"account"…)`, a const name, `"public.account"`, a backtick name → fail. Inside a listed file (`kysely-identity-repository.ts`, `kysely-sso-repository.ts`): the same `upsert` line and a const-name writer → 4/4 pass, though the header says any form fails |

**Overall:** not met: row 2.

### Re-check 2 (adversarial): rows 3 and 4

Witnessed: 2026-11-29 13:36 EST, by a fresh agent (adversarial). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 3 | The writers test finds every write to `account` | no | partly | the const name and `sql.table` now fail; not scanned: `src/features/**`, `src/app/**` (a writer or an `auth.api` alias there passes); nothing outside `src/server` writes `account` today |
| 4 | Each listed writer holds the row before it writes | no | not met | credited to `setPassword` and passing: an arrow property with a return type, a generic arrow, a callback; a decoy `setPassword: (` in a type moves `startOf`, so another function's lock counts. Only a run can catch a lock on the wrong transaction or row; the race tests cover that |

**Overall:** not met: rows 3 and 4. Two re-checks done: the owner decides (state-witness.md).

The owner chose a change detector after re-check 2 (2026-11-29): every mention of the table pinned per file, one more short re-check.

### Re-check 3 (blind): row 2

Witnessed: 2026-11-29 13:39 EST, by a fresh agent (blind). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | The writers test fails on an unlisted writer, and its header says what it does | no | partly | `upsert(…"account"…)` and a const-name writer in `kysely-identity-repository.ts` or `kysely-sso-repository.ts` → "is pinned" fails (4 cases); the header's "a word in a message" is wrong: prose like `"Delete this account from the list"` isn't counted |

**Overall:** not met: wording only.

### Re-check 3 (adversarial): rows 3 and 4

Witnessed: 2026-11-29 13:41 EST, by a fresh agent (adversarial). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 3 | The writers test fails on an unlisted write | no | partly | an extra mention fails; a writer in `src/app/api/` fails; a comment's mention swapped for a writer in `scim-user-repository.ts` keeps the count and passes. `/change-password` added to `HTTP_ENDPOINTS` passes this test but fails `better-auth-http.db.test.ts` |
| 4 | Each listed writer holds the row before its first write | no | partly | the lock removed fails; the lock removed and spelled out in a template string passes |

**Overall:** not met: deliberate dodges (a swapped mention, a lock in a string).

### Re-check 4 (blind): row 2

Witnessed: 2026-11-29 13:42 EST, by a fresh agent (blind). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | The writers test fails on an unlisted writer, and its header says what it does | no | confirmed | 3 passed; a read swapped to `updateTable("account")` fails "is pinned"; a comment `// see "account" here` fails it (as `text`); prose `"Delete this account from the list"` is not counted, as the header says |

**Overall:** met. Cosmetic header points (a long line, "raw SQL" twice) fixed after this pass, wording only.

### Re-check 4 (adversarial): the two re-check 3 findings

Witnessed: 2026-11-29 13:42 EST, by a fresh agent (adversarial). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 3 | A comment's mention swapped for a writer now fails | no | confirmed | the scim swap → "is pinned" fails |
| 4 | A lock that is only text in a string no longer counts | no | partly | the one-line string fails; the same template literal across two lines passes |

**Overall:** not met: row 4 (a multi-line template literal).

### Re-check 5 (adversarial): the lock in a string

Witnessed: 2026-11-29 13:42 EST, by a fresh agent (adversarial). Commit: 6f2e6aa4 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | Text that only names the lock, in a one-line or multi-line string, doesn't count | no | confirmed | both probes → "holds the account's row before the first write" fails |

**Overall:** met. The reset's e2e (first pass row 12) was confirmed by the blind re-check 1 (row 9: 2 passed after a build).

## Follow-up — the fingerprint renamed for CodeQL (#336)

Witnessed: 2026-11-29 14:06 EST, by a fresh agent (blind). Commit: d9151389 + working-tree diff (uncommitted). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | No value named `password` reaches `createHmac` through `hashFingerprint` | no | confirmed | 3 call sites: `better-auth.ts:166` (`hash` from `hasher.hash(typed)`), `:173` (`hash`; `password` goes only to `hasher.verify`), `session-password-guard.ts:47,52` (`password as stored`, `account.stored`); the parameter is `storedHash` |
| 2 | CodeQL's alert at `hash-fingerprint.ts:22` clears | no | can't check here | CodeQL runs only on GitHub; checked on #336 after the push |
| 3 | Behaviour unchanged, the HKDF label kept | no | confirmed | `git diff HEAD -M`: 2 lines of `hash-fingerprint.ts` (comment, export name); label `"password-fingerprint"` unchanged |
| 4 | The named tests pass on SQLite | no | confirmed | 5 files, 59 passed |
| 5 | No stale reference to the old names | no | confirmed | 4 intended hits (PLAN's "now `hash-fingerprint.ts`", the note's history, the HKDF label) |
| 6 | The knowledge note is accurate | no | confirmed | against 194's record of #334 and the code |
| 7 | The note is listed, the PLAN note is there, the checks pass | no | confirmed | `README.md:40-41`; `PLAN.md:126-129`; `docs:check`, `witness:check` exit 0 |

**Overall:** met for everything checkable here; row 2 is read on GitHub. Remark: `verify`'s `({ hash, password })` keeps `password` beside `hash`, reaching only argon2.
