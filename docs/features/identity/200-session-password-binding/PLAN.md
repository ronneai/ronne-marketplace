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

- [ ] **2. The password fingerprint and the forced race.** [risky]
  - `models/password-fingerprint.ts`: HMAC-SHA256 of a stored hash under a key derived from
    `AUTH_SECRET` (the same derivation 194's flow token uses, its own label), compared in constant
    time.
  - A request-scoped store (AsyncLocalStorage) of the fingerprint the request's password check
    matched, keyed by user ID, set in `emailAndPassword.password.verify` (`better-auth.ts`) only on
    success, and by Ronne's own check in the token exchange.
  - A test hasher whose `verify` can be paused, so tests run a password change between the check and
    the session's insert, and between the insert and the after check.
  - *Done when:* unit tests cover the fingerprint (same hash same value, any other hash or secret a
    different one) and the store (set only on success, never shared between two requests).

- [ ] **3. The check where sessions are made.** [risky]
  - `session.create.before`: a request with a checked password whose account's password is no
    longer that one is refused with `INVALID_EMAIL_OR_PASSWORD`.
  - `session.create.after`: holding the account's row, the same comparison, and for a session made
    while signed in, the request's own session still existing; on a mismatch, the session row
    deleted and the same refusal. Reads go through Better Auth's adapter for the hook (its
    transaction when there is one), never the outer `db`.
  - Two-factor: a `verification.create` hook writes `2fa-password-<identifier>` beside Better Auth's
    `2fa-<identifier>` with the request's fingerprint; the second step reads it from the signed
    two-factor cookie and checks against it; a challenge without it fails. Confirm each step against
    Better Auth 1.7.27's source (`plugins/two-factor/index.mjs`, `verify-two-factor.mjs`,
    `db/with-hooks.mjs`).
  - *Done when:* db tests on SQLite, PostgreSQL and MySQL cover the spec's table rows for sign-in,
    two-factor's second step and two-factor on and off: a reset, a root reset and a Change password
    forced before the insert and after it, each leaving no session, and no change leaving one; a
    refused sign-in has the wrong password's error, status and limit.

- [ ] **4. Change password, conditional.** [risky]
  - The new password is written only while the account's password is still the one checked, holding
    the account's row in Better Auth's transaction (an `account.update.before` hook on
    `/change-password`). If 1.7.27 can't do it there, Change password moves to a server-only endpoint
    of Ronne's plugin (`better-auth-sso-session.ts`'s way), and the spec says so.
  - A refused change is `wrong_password` in `services/session.ts`, and records nothing.
  - *Done when:* db tests cover Change password racing a reset (the reset's password stays, no
    session for the changer), two Change passwords at once (exactly one written), and a normal
    change unchanged.

- [ ] **5. `rmk`'s password exchange.** [risky]
  - `exchangePasswordForToken` creates the token in a transaction that holds the account's row and
    finds the password unchanged; else `invalid`, no token.
  - *Done when:* a db test races a reset against the exchange and finds `invalid` and no token, and
    the exchange's existing tests pass.

- [ ] **6. Every writer, and 194's stopgap.** [risky]
  - A test that finds every place `account.password` is written (Ronne's repositories and the Better
    Auth routes it calls) and checks each holds the account's row; it fails on an unlisted one.
  - Remove `RESET_SETTLE_MS`, the second sweep and the "Better Auth signed in but its session can't
    be found" throw; 194's notes and known limit updated.
  - *Done when:* the writers test passes, 194's db tests pass on the three databases, and
    `pnpm test:e2e` for the reset passes.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.
