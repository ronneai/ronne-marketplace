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
- **The check where sessions are made.** In Better Auth's `session.create.after` hook
  (`better-auth.ts`), once the session is written, for a session made by a request that checked a
  password: the account's row is held (`SELECT … FOR UPDATE` in a READ COMMITTED transaction, as
  `setPassword` holds it), its current password fingerprinted and compared with the ones the request
  knows. On a mismatch, the session row is deleted in that transaction, no cookie is set, and the
  request fails (Behaviour). Holding the row makes the check wait for a reset that is running, and
  then see its new password; a reset that starts after the check deletes the session, which is
  already written. Either way no session survives. Better Auth runs the hook after its own
  transaction commits, so the check never waits on it. There's no check before the insert: for
  Change password it would read inside Better Auth's transaction (on SQLite's one connection, a
  wait for ever; [reads-inside-transactions.md](../../../knowledge/reads-inside-transactions.md)),
  and it would only spare a row deleted at once.
- **Two-factor's second step.** The fingerprint from the first step is kept with the pending sign-in:
  a `verification` row `2fa-password-<identifier>` beside Better Auth's own `2fa-<identifier>` and
  `2fa-attempts-<identifier>`, holding only the fingerprint, expiring with them. The second step's
  session is checked against it as above. A challenge without one (made before 200 was deployed, or
  its row lost) fails, and the person signs in again.
- **Change password.** Its write is conditional: the new password is stored only if the account's
  password is still the one the request checked. Better Auth's `/change-password` can't do that (its
  hooks can't hold the account's row, and on SQLite a read of ours inside its transaction would
  wait for ever), so Change password is Ronne's server-only endpoint `/ronne/change-password`
  (`better-auth-change-password.ts`), as the SSO session is (106). It checks the current password
  outside any lock, then, holding the account's row, writes the new one only while the request's
  own session still exists, the account isn't disabled or erased (they take the same row, so they
  land wholly before the write or after it), and the stored hash is still the one checked, and ends
  every other
  session of the account in that transaction. Its own session ends once the new one is kept, so the
  session check can see whether something ended it after the write: then the new one is refused
  too. If a reset wrote over it, the reset's password is the account's and the answer is a wrong
  current password. If only the sessions ended, or the account was disabled (root's Reset
  two-factor, disabling, a new secret; disabling refuses the new session before it's written),
  the change stands and is recorded as every change is (the audit row, the notice, the tokens
  revoked unless unticked, 128's hold cleared), and the person lands on sign-in with 194's "Your
  password is changed. Sign in with it." (owner, 2026-11-29). An account erased in that moment
  (103) has no password left and nothing more is recorded for it: the answer is signed out. Its
  own session ends either way. If the session ended meanwhile (a reset, root ending the
  account's sessions), nothing changes and the person is signed out; if only the password changed,
  nothing changes and it fails as a wrong current password. It checks the new password's rules
  itself too, as Better Auth's route did, though identity's action checks them first. Its new session is then checked against
  the password it wrote: a reset that lands after its write wins, and the changer gets no session
  and is told the current password was wrong.
- **Sessions that replace the request's own** (Change password, turning two-factor on or off): they
  are kept only if the session the request was signed in with still exists once the new one is
  written. A reset that ended it ends the replacement too.
- **`rmk`'s password exchange** (`POST /api/v1/auth/token`, `exchangePasswordForToken`): the token
  is made in its own transaction (`createToken`), which first holds the account's row and finds it
  not disabled or erased and its password still the hash the exchange checked (locking reads, so
  MySQL's REPEATABLE READ sees what committed before); else no token and no `access_token.created`
  row, and the answer is `invalid`, as for a wrong password.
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

A refused request fails as what it lost to would make it fail, and has no audit row of its own
beyond what that failure writes (the password change that won has one):

- a sign-in exactly like a wrong password: the same error, the same status, the same rate limit
  counted;
- two-factor's second step as the second step refuses an account it can't sign in (`refused`,
  105): the screen says what a wrong password says, and it's audited as `auth.two_factor_failed`
  with that reason. The first step already counted against the sign-in limit; the second counts
  nothing more;
- Change password like a wrong current password, or as signed out when its own session ended
  before its write; when the session ended after the write, the change stands and is recorded, and
  the person is sent to sign in with it;
- anything else made while signed in (turning two-factor on or off) like a session that has ended:
  the person is signed out, as the reset that won already made them.

## Edge cases

- **A reset that sets the same password again**: a new hash (a new salt), so a new fingerprint; the
  racing sign-in fails. It's the person's own new password, and they sign in again.
- **Two sign-ins at once, no password change**: both match the same hash and both are kept.
- **Change password racing Change password** in two sessions: the first write wins and ends every
  session; the second finds its own session gone and is signed out, writing nothing.
- **A reset landing after Change password's write**: the reset's password stands, every session
  ends, and Change password answers a wrong current password without its audit row; the reset has
  its own, and the person is emailed of it.
- **A reset during two-factor's second step**, after it read the pending row: the check after the
  insert catches it, as for a sign-in without two-factor.
- **SQLite** has one connection: the check opens its own transaction on the app's database, which
  is safe only because Better Auth runs the hook after its own transaction commits (Scope). Nothing
  in the check reads inside Better Auth's transaction
  ([reads-inside-transactions.md](../../../knowledge/reads-inside-transactions.md)).
- **A second step the check refuses has spent its code**: Better Auth uses up a backup code (or
  records a TOTP code as used) before it creates the session. The person lost to a password change
  they may not have made; the notice of that change tells them, and they sign in again.
- **Turning two-factor off when the session ended mid-way** (a reset between Ronne's own password
  check and the code's check): Better Auth, finding no session, looks for a sign-in's pending second
  step and answers `INVALID_TWO_FACTOR_COOKIE`; the two-factor store reads that as signed out, as
  for every other signed-in call.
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
  the session's insert leaves no session, a change committed between the insert and the check
  leaves no session, and with no change the session is kept.
- The race is forced in tests, not timed: a test hasher pauses `verify` while a reset, a root reset
  and a Change password run, on SQLite, PostgreSQL and MySQL.
- Two-factor: a reset between the first and second steps makes the second step fail; with no reset
  it signs in; a challenge without its `2fa-password-` row fails.
- Change password racing a reset leaves the reset's password and no session for the changer; two
  Change passwords at once leave exactly one written.
- `rmk`'s exchange racing a reset returns `invalid` and leaves no token.
- A refused sign-in returns the same error and status as a wrong password and counts against the
  same limit; a refused second step answers `refused`; turning two-factor on or off that loses the
  race answers as signed out.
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
- **Checked after the insert, holding the account's row**, and only then. A check before the
  insert leaves a gap between the check and the insert; holding the row after closes it against
  every write that holds the same row.
- **Better Auth's hooks for the sessions, Ronne's endpoint for Change password.** Its
  `session.create` hook gets the request's context and runs after its transaction commits, so the
  session check lives there. Change password's write couldn't be made conditional in a hook
  (task 4, against 1.7.27's source: `updateAccount` runs in Better Auth's transaction, where no
  hook can hold a row), so Change password moved to a server-only endpoint of Ronne's plugin, as the
  SSO session did (106). Better Auth's `/change-password` is left unused and isn't served.

## Open questions

None.
