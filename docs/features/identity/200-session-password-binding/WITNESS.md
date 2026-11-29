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
