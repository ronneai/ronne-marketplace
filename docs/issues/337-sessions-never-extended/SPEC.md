# #337 — A session made for a day is never extended, whatever the cookies say

> GitHub: [#337](https://github.com/ronneai/ronne-marketplace/issues/337) · Feature:
> [106](../../features/identity/106-oidc-sign-in/SPEC.md) · Reported by: a witness pass on 192

## Report

106's decision 12 says a provider's session lasts 24 hours and is never extended, so someone
disabled at the provider loses Ronne within a day, even without SCIM. Ronne kept that only through
Better Auth's signed `dont_remember` cookie: when a request carries the session cookie without it,
Better Auth's refresh (`getSession`) moves the session's expiry 30 days on (`SESSION_EXPIRES_IN`).
The person holding the session controls that cookie: deleting it turns a provider's session, or a
password one without *Remember me*, into a 30-day one. A witness reproduced it in a db test (a
provider session at +20 hours, read without the mark, was extended to 720 hours).

## Goal

The server decides whether a session may be extended, from the session itself: a provider's
session, and one opened without *Remember me*, ends at the expiry it was made with.

## Scope

- **In:** Better Auth's session refresh, for every kind of session.
- **Out:** sessions already extended before the fix (they keep their expiry; disabling the account
  ends them, as before); access tokens, which aren't sessions.

## Behaviour

- Better Auth makes a session without *Remember me* for a day (86 400 s), and one with it for 30
  days. A provider's (106, and 192's second step) is always made for a day. A session made to replace
  the one a request is signed in with keeps that one's expiry (106).
- **Whether a session may be extended is read from its row:** its expiry minus its creation, a day
  and a minute (the time between the two dates) or less, never; more, as before (`mayExtendSession`).
- **The refresh asks the row.** Better Auth's `session.update.before` hook gets the change but not the
  session, so it reads the session the request's signed session cookie names (the one `getSession`
  found). One that may not be extended keeps its expiry: the refresh writes only `updatedAt`, and the
  person stays signed in until the expiry it was made with. If no session is found, nothing is
  written (Better Auth then signs the request out, as for a session deleted meanwhile).
- The `dont_remember` cookie still keeps the browser's cookies session-only, as before; it no
  longer decides how long the session lasts on the server.

## Edge cases

- **A session that replaced one without *Remember me*** keeps its expiry, less than a day after it
  was made: never extended.
- **A session that replaced a remembered one** keeps that one's expiry. A remembered session in use
  is extended at every request a day after the last, so it has 29 days or more left when it's
  replaced: extended as before. One with a day or less left (not used for 29 days) would end at that
  expiry; signing in again fixes it.
- **The mark dropped between two-factor's two steps** of a password sign-in without *Remember me*:
  Better Auth's second step reads the mark when it makes the session, so it makes a 30-day one,
  extended as a remembered one (found by the witness). Nothing is gained: the person could have
  ticked *Remember me*. A provider's second step is capped at a day whatever the mark (192).
- **The browser drops the mark:** Better Auth then sends a 30-day session cookie, but the session
  on the server still ends at its expiry; the next request after it is signed out.

## Documentation

- The website's Authentication topic (`authentication.tsx`, en, pt and fr) loses its **Known limit**
  paragraph, which described this bug. Its "24 hours at most" stays true. No topic or section
  changes, so no helper or `topics.ts` changes.

## Acceptance criteria

1. A password session without *Remember me*, read without its `dont_remember` cookie after 20
   hours, keeps its expiry, and the request is still signed in.
2. A provider's session, read the same way, keeps its expiry on every read, and ends at it.
3. A session with *Remember me* is still extended to 30 days a day after its last extension.
4. Each holds on SQLite, PostgreSQL, MySQL and MariaDB; with the hook removed, 1 and 2 fail.
5. The website's Authentication topic no longer has the Known limit paragraph, in any language.

## Decisions

1. **The lifetime a session was made with decides, not a new column** (2026-12-04): Better Auth
   gives every session one of two lifetimes, so the row already says which it is. No migration,
   and the sessions open when the fix ships are covered at once.

## Open questions

None.
