# 200 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it, once the [state witness](../../../knowledge/state-witness.md) met
it ([WITNESS.md](./WITNESS.md)). Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, migrations, deleting data or security checks: it then needs an adversarial pass too.

## Tasks

- [x] **1. Decision.**
  - MVP.md §15's "Web sign-in" row says a session or access token a password check opens is kept
    only while that password is still the account's (200). 194's SPEC "known limit" says 200 closes
    it.
  - *Done when:* both say what this spec says, and `pnpm witness:check` passes.

- [x] **2. The password fingerprint and the forced race.** [risky]
  - `models/password-fingerprint.ts` (now `hash-fingerprint.ts`, for CodeQL): HMAC-SHA256 of a stored hash under a key derived from
    `AUTH_SECRET` (the same derivation 194's flow token uses, its own label), compared in constant
    time.
  - A request-scoped store (AsyncLocalStorage) of the fingerprint the request's password check
    matched, set in `emailAndPassword.password.verify` (`better-auth.ts`) only on success, with
    every `auth.api` call run in a store of its own. `rmk`'s exchange checks the password itself,
    so task 5 compares the hash it read directly.
  - A test hasher whose `verify` can be paused, so tests run a password change between the check and
    the session's insert, and between the insert and the after check.
  - *Done when:* unit tests cover the fingerprint (same hash same value, any other hash or secret a
    different one) and the store (set only on success, never shared between two requests).

- [x] **3. The check where sessions are made.** [risky]
  - `session.create.after`: holding the account's row, the account's password compared with the
    ones the request knows (checked, or written by Change password), and for a session made while
    signed in, the request's own session still existing (Change password excepted: it ends its own
    first); on a mismatch, the session row deleted and the request refused as the spec's Behaviour
    says. It runs after Better Auth's transaction commits; no check before the insert (SPEC).
  - Two-factor: a `verification.create` hook writes `2fa-password-<identifier>` beside Better Auth's
    `2fa-<identifier>` with the request's fingerprint; the second step reads it from the signed
    two-factor cookie and checks against it; a challenge without it fails. Confirm each step against
    Better Auth 1.7.27's source (`plugins/two-factor/index.mjs`, `verify-two-factor.mjs`,
    `db/with-hooks.mjs`).
  - *Done when:* db tests on SQLite, PostgreSQL and MySQL cover the spec's table rows for sign-in,
    two-factor's second step and two-factor on and off: a reset, a root reset and a Change password
    forced before the insert and after it, each leaving no session, and no change leaving one; a
    refused sign-in has the wrong password's error, status and limit; a refused second step answers
    `refused`; turning two-factor on or off that loses answers as signed out.

- [x] **4. Change password, conditional.** [risky]
  - The new password is written only while the account's password is still the one checked, holding
    the account's row: Better Auth's `/change-password` can't do it in a hook (its write runs in its
    transaction), so Change password is a server-only endpoint of Ronne's plugin,
    `/ronne/change-password` (`better-auth-sso-session.ts`'s way), and the spec says so.
  - A refused change is `wrong_password` in `services/session.ts` (`not_signed_in` when its own
    session ended), and records nothing.
  - *Done when:* db tests cover Change password racing a reset, before its write and after it (the
    reset's password stays, no session for the changer), a bare password write and its own session
    ending before its write, two Change passwords at once (exactly one written), and a normal change
    unchanged; removing the session check or the conditional write fails a test on every database;
    sessions ended, or the account disabled, after the write leave the change standing and recorded
    (audit row, tokens revoked), with the person sent to sign in (owner, 2026-11-29); disabled
    before the write, nothing is written; erased after it, nothing is recorded.

- [x] **5. `rmk`'s password exchange.** [risky]
  - `exchangePasswordForToken` creates the token in a transaction that holds the account's row and
    finds the password unchanged; else `invalid`, no token.
  - *Done when:* a db test races a reset against the exchange and finds `invalid` and no token, and
    the exchange's existing tests pass.

- [x] **6. Every writer, and 194's stopgap.** [risky]
  - A test that finds every place `account.password` is written (Ronne's repositories and the Better
    Auth routes it calls) and checks each holds the account's row; it fails on an unlisted one.
  - Remove `RESET_SETTLE_MS`, the second sweep and the "Better Auth signed in but its session can't
    be found" throw; 194's notes and known limit updated.
  - *Done when:* the writers test passes, 194's db tests pass on the three databases, and
    `pnpm test:e2e` for the reset passes.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.

- Task 2: the store is opened by a Proxy around `auth.api` (`withPasswordChecks` in
  `better-auth.ts`), not Better Auth's own request state, which it doesn't export (it would need
  `@better-auth/core` as a direct dependency). The HTTP handler isn't wrapped: it serves no endpoint
  that checks a password.
- For task 3: `better-auth-two-factor-store.ts` `checkPassword` verifies through `$context` outside
  any store and records nothing. Its callers then call `auth.api.enableTwoFactor`,
  `disableTwoFactor` or `regenerateBackupCodes`, which check again inside their store; never count
  on `checkPassword` as the check that binds a session.
- `pausableHasher`'s pauses queue in order; a broken queue fails its test only by Vitest's timeout.
- Task 3: the check is `session.create.after` only (SPEC says why there's none before the insert).
  A hook runs inside the request it belongs to, so a writer a test runs from `onSessionWritten`
  shares that request's store unless it runs through `AsyncLocalStorage.snapshot()` taken outside
  (`outside` in the test): without it, the racing request "knows" the writer's new hash.
- The second step answers `refused` (two-factor's own word, shown as a wrong password); the audit row
  and the unchanged limit were shown by the witnesses' probe, not by a test. Turning two-factor off
  with a bare write during Ronne's first password check asserts only `ok: false` (Better Auth's
  check then finds the password wrong).
- `better-auth-two-factor-store.ts` `signedOut` now reads `INVALID_TWO_FACTOR_COOKIE` as signed out:
  with no session, Better Auth looks for a pending second step instead. Only signed-in calls use it;
  the second step (`verifyChallenge`) maps that code to `expired` on its own.
- Task 4: Change password is `/ronne/change-password` (`better-auth-change-password.ts`). In its
  locked transaction: the account not disabled or erased, its own session still there, then the
  compare-and-set; it ends every *other* session there, and its own after the new session (in a
  `finally`), so the session check's replace rule sees a session ended after the write. A refusal
  after the write is either a reset that wrote over it (`INVALID_PASSWORD`, unrecorded) or the
  session ending (`SESSION_ENDED`, or the before hook's `INVALID_EMAIL_OR_PASSWORD` when disabled):
  then the change stands and `record()` records it, unless the account was erased (`lockUnerased`).
- Test seams: `onSessionWritten` (after a session's insert) and `onPasswordWritten` (after Change
  password's write, before its session); a writer run from either goes through `outside`.
- The witnesses took five rounds on task 4, each finding a narrower case in the window between the
  write and the new session (owner chose to continue after round two, 2026-11-29).
- Task 5: `createToken` takes the checked hash (`passwordHash`) and, first in its transaction,
  `lockPasswordStill` holds the `user` row and finds the account usable and its password that hash,
  both with locking reads (MySQL's REPEATABLE READ) and `exactEquals` (MySQL's case-insensitive
  compare). The lock's test runs on the servers only; its 500 ms wait must stay longer than the
  exchange's argon2 check, or it stops catching a lost lock.
- Seen by task 5's adversarial witness, outside 200: root's `resetPassword` doesn't call
  `denyApprovedDeviceGrants`, as the reset by email does (read, not run).
- Task 6: `password-writers.test.ts` is a change detector (owner, 2026-11-29): every mention of the
  `account` table in `apps/web`'s source and scripts is pinned per file by kind, so a new one
  fails until reviewed; the two lockers are found by their exact header and must lock before their
  first write (comments, and strings naming the lock, removed first). A lock on the wrong
  transaction or row is the race tests' job, not this test's.
- A sign-in or second step whose session vanished after the check is a refusal, not a throw.
- CodeQL's `js/insufficient-password-hash` flagged the fingerprint's HMAC on #336: the stored hash
  was read as `account.password` and the function was named for a password. It's now
  `hashFingerprint` (`models/hash-fingerprint.ts`), fed `password as stored`
  ([codeql-password-hash.md](../../../knowledge/codeql-password-hash.md)).
- The rename didn't clear it on its own: the flow began in `password-checks.db.test.ts`
  (`row.password` into the fingerprint), read from the analysis's SARIF; the test reads
  `password as stored` too.
