# 200 — Sessions tied to the password they were made with

> Milestone: M32 · Depends on: 194 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Web sign-in") · Standards: [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) (renewal after a password change), [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/) §5.1.1 (sessions end when the password changes)

## Goal

A password change, reset or root reset ends every session of the account (194, 128, 162), so whoever
knew the old password is out. That's true today except in a race, the known limit recorded in 194
(owner, 2026-11-23):

- Better Auth checks a password, then creates the session. A sign-in that read the old password
  before a reset committed gets a session written after it, so the reset's "end every session"
  misses it. 194 catches the common case with a second sweep 100 ms after the commit
  (`RESET_SETTLE_MS`), but a slow sign-in (argon2, a busy server) still gets through.
- With two-factor, the window is minutes, not milliseconds: the password is checked at the first
  step and the session is created at the second, up to 10 minutes later, after the reset ended
  everything.
- Another session's Change password that checked the old password writes its new password over the
  reset's, and gets a session.

200 closes it for the whole app with one rule: **a session or access token that a password check
opens is kept only while that password is still the account's.** It's checked once the session is
written, holding the account's row, the same row every password write holds. A check that loses the
race deletes what it made and fails like a wrong password.

## Scope

**In:**
- **The password a request checked.** When a password check succeeds (Better Auth's `verify`, or
  Ronne's own for `rmk`'s exchange), the request remembers which stored password it matched: an
  HMAC-SHA256 of the stored hash under a key derived from `AUTH_SECRET` (the *password
  fingerprint*). It lives in the request's memory (AsyncLocalStorage), is never logged, and is
  never sent anywhere.
- **The check where sessions are made.** In Better Auth's `session.create` hooks (`better-auth.ts`),
  for a session made by a request that checked a password:
  - *before* the insert, a quick check, so the common case leaves no row behind;
  - *after* the insert, the real check: the account's row is held (`SELECT … FOR UPDATE`, as
    `setPassword` does), its current password fingerprinted and compared with the one the request
    checked. On a mismatch, the session row is deleted, no cookie is set, and the sign-in fails
    with the same `INVALID_EMAIL_OR_PASSWORD` 401 as a wrong password.
  Holding the row makes the check wait for a reset that is running, and then see its new password;
  a reset that starts after the check deletes the session, which is already written. Either way no
  session survives.
- **Two-factor's second step.** The fingerprint from the first step is kept with the pending sign-in:
  a `verification` row `2fa-password-<identifier>` beside Better Auth's own `2fa-<identifier>` and
  `2fa-attempts-<identifier>`, holding only the fingerprint, expiring with them. The second step's
  session is checked against it as above. A challenge without one (made before 200 was deployed, or
  its row lost) fails, and the person signs in again.
- **Change password.** Its write is conditional: the new password is stored only if the account's
  password is still the one the request checked, in Better Auth's transaction and holding the
  account's row. Otherwise nothing changes and it fails as a wrong current password. Its new
  session is then checked against the password it wrote.
- **Sessions that replace the request's own** (Change password, turning two-factor on or off): they
  are kept only if the session the request was signed in with still exists once the new one is
  written. A reset that ended it ends the replacement too.
- **`rmk`'s password exchange** (`POST /api/v1/auth/token`, `exchangePasswordForToken`): the token is
  created in a transaction that holds the account's row and finds the password unchanged; else no
  token, and the answer is `invalid`, as for a wrong password.
- **Every password write holds the account's row.** `setPassword` already does (root's reset, 194's
  reset, `reset-root-password`); Better Auth's Change password gains it above. A test lists every
  place the `account.password` column is written and fails on a new one that doesn't.
- **194's stopgap goes.** The second sweep after a reset (`RESET_SETTLE_MS`) is removed, and so is
  the "Better Auth signed in but its session can't be found" throw it caused: a session the check
  deleted is a refused sign-in.

**Out:**
- **Sessions from a company or social provider** (106, 192, 193) check no password, so a password
  change doesn't concern them, beyond 194's ending every session at the reset. A provider sign-in at
  the very instant of a reset keeps its session: it proved a different credential.
- **Disabling or erasing an account** keeps its own check (`mayHaveSession`), unchanged.
- **Nothing on the screen changes**, and there's no setting.

## Behaviour

| Request | Password checked against | Kept when, once written and the account's row is held |
| --- | --- | --- |
| Sign-in, no two-factor | the stored hash it matched | the account's password is still that one |
| Sign-in, two-factor's second step | the first step's, from `2fa-password-<id>` | the same |
| Change password | the current one, and the write needs it unchanged | the account's password is the one it wrote, and the request's own session still exists |
| Turn two-factor on or off | the password typed to confirm | that password is unchanged, and the request's own session still exists |
| `rmk` password exchange | the stored hash it matched | the same, checked in the token's transaction |
| Provider sign-in, SSO session | none | not checked by 200 |

A refused request looks exactly like a wrong password: the same error, the same status, the same
rate limit counted, and no audit row of its own (the password change that won has one).

## Edge cases

- **A reset that sets the same password again**: a new hash (a new salt), so a new fingerprint; the
  racing sign-in fails. It's the person's own new password, and they sign in again.
- **Two sign-ins at once, no password change**: both match the same hash and both are kept.
- **Change password racing Change password** in two sessions: the first write wins; the second finds
  the password changed and fails as a wrong current password, writing nothing.
- **A reset during two-factor's second step**, after it read the pending row: the check after the
  insert catches it, as for a sign-in without two-factor.
- **SQLite** has one connection: every check runs through the transaction or the adapter Better Auth
  hands the hook, never the outer `db`
  ([reads-inside-transactions.md](../../../knowledge/reads-inside-transactions.md)).
- **`AUTH_SECRET` rotated**: fingerprints from before differ; a sign-in in flight at that instant
  fails once. Pending two-factor rows from before fail, and the person signs in again.

## Data

No new table and no migration. Two-factor gains one `verification` row per challenge
(`2fa-password-<identifier>`, the fingerprint only), deleted when the challenge is used, and
otherwise expired and purged with it (102's retention already covers `verification`). It holds no
user ID and nothing personal (a keyed HMAC of a hash), and it's gone within the challenge's
10 minutes, so erasure (103) and Your data (104) don't change.

## Documentation

None. Nothing a person sees or does changes: a sign-in that loses a race it couldn't have known about
fails as a wrong password, and the person signs in with the new one. No helper changes.

## Acceptance criteria

- A db test for each row of the table: a password change committed between the password check and
  the session's insert leaves no session (the before check), a change committed between the insert
  and the after check leaves no session (the after check), and with no change the session is kept.
- The race is forced in tests, not timed: a test hasher pauses `verify` while a reset, a root reset
  and a Change password run, on SQLite, PostgreSQL and MySQL.
- Two-factor: a reset between the first and second steps makes the second step fail; with no reset
  it signs in; a challenge without its `2fa-password-` row fails.
- Change password racing a reset leaves the reset's password and no session for the changer; two
  Change passwords at once leave exactly one written.
- `rmk`'s exchange racing a reset returns `invalid` and leaves no token.
- A refused sign-in returns the same error and status as a wrong password and counts against the
  same limit.
- The test listing every writer of `account.password` passes, and fails on an unlisted one.
- `RESET_SETTLE_MS` and the "can't be found" throw are gone, and 194's tests still pass.
- MVP §15's "Web sign-in" row and 194's known limit say the race is closed.

## Decisions

- **The stored hash is the password's version**, not a time. The milestone's row said "a session
  created after the account's password last changed", but comparing times can't close the race: a sign-in that read the old hash
  just before a reset records a time after the reset, so the time it holds must be when it *read* the
  hash, and Better Auth doesn't expose that. Every write makes a new hash, so the hash it matched is
  exact. A fingerprint of it, not the hash, is what's kept and compared, so the extra two-factor row
  holds nothing that could be cracked.
- **Checked after the insert, holding the account's row**, and before it only to spare a row. A
  check before the insert alone leaves a gap between the check and the insert; holding the row
  after closes it against every write that holds the same row.
- **Better Auth's hooks and transaction, not a fork of its routes.** Its `session.create` and
  `account.update` hooks get the request's context and run in its transaction. If the conditional
  write in Change password can't be done there (task 4 checks it against 1.7.27's source), Change
  password moves to a server-only endpoint of Ronne's plugin, as the SSO session did (106).

## Open questions

None.
