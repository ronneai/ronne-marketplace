# #337 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it (one adversarial pass). The record lands here, in the same commit as the task. How it
works: [state-witness.md](../../knowledge/state-witness.md).

## Task 1 — The refresh asks the session's row

Witnessed: 2026-12-04 19:59 EST, by a fresh agent (adversarial). Commit: 2b5c47a6. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Criterion 1: a password session made without Remember me, read without its `dont_remember` cookie after 20 hours, keeps its expiry and the request stays signed in | no | confirmed | `session-extension.db.test.ts` passes on all 4 databases. P7: `handleAuthRequest` `GET /api/auth/get-session` with no query, `?disableCookieCache=true`, `?disableRefresh=false` and both → 200, same token, `expires_at` unchanged; a POST → 405 |
| 2 | Criterion 2: a provider's session (`ronneSsoSession`), read without the mark, keeps its expiry on every read and ends at it | no | confirmed | Repo tests 2 and 3 pass on all 4 databases. P9: `getCurrentUser` at +20 h → signed in, expiry unchanged. P11: an https baseURL (`__Secure-ronne.session_token`) → expiry unchanged |
| 3 | 192's social second step, the mark dropped before the second step, opens a session never extended that ends a day after it was made | no | confirmed | P5: `ronneSsoSession({twoFactor:true, provider:"github"})`, mark removed, `verifyTOTP` → lifetime 1.0000000116 days; 3 reads at +20 h, expiry unchanged; at +25 h → `null`. All 4 databases |
| 4 | A session made to replace a day session (Change password, two-factor on, off), the mark dropped, is never extended | no | confirmed | P1: lifetime 0.99999 days, expiry unchanged after a read at +20 h. P3: lifetimes 0.99999 and 0.9167 days, expiry unchanged, still signed in. All 4 databases |
| 5 | Remembered sessions are still extended to 30 days a day after the last extension, also after Change password and two-factor on/off replace them | no | confirmed | Repo test 4 passes on all 4 databases. P2: after Change password, aged 2 days, read → 29.99999 days left. P4: after two-factor on and off → 30 and 29.99999 days left |
| 6 | A cookie for another session, or two session cookies in one header, can't get a day session extended | no | confirmed | P6: a day session (+20 h) and a remembered one (+2 days) in one `cookie` header, both orders: the hook reads the same signed cookie as `getSession` (`better-auth.ts:276-279`, `session.mjs:42`); the day session's `expires_at` unchanged after both |
| 7 | Concurrent reads neither extend a day session nor sign anyone out | no | confirmed | P8: 20 parallel `getSession` (10 per session) → all returned a session; day session's expiry unchanged, remembered one > 29.9 days left. All 4 databases |
| 8 | A session that can't be found isn't extended (nothing is written) | no | partly | P10: `internalAdapter.updateSession(token, {expiresAt:+90d})` outside a request → `null`, row unchanged. But with `if (!row) return false` mutated to `if (!row) return;`, the repo tests still pass 5/5 |
| 9 | Criterion 4: everything holds on the 4 databases; with the hook removed, 1 and 2 fail | no | confirmed | 5/5 on each of the 4 URLs. Mutation (the hook returns at once): on SQLite and MariaDB, the two "never extends" tests fail, 2 failed / 3 passed; file restored (`cmp` OK) |
| 10 | The identity domain's tests pass | no | confirmed | `vitest run src/server/domains/identity` (SQLite) → 83 files, 1096 passed, 10 skipped. PostgreSQL and MySQL 8.4: `repositories/` plus `actions/session`, `two-factor-sign-in` and `sso` db tests → 12 files, 158 passed each |

**Overall:** not met: no session could be extended past the expiry it was made with, by any path, cookie combination or database tried, and remembered sessions are still extended; only row 8's test is missing.

Findings:

1. Test gap (row 8): no test that a session that can't be found isn't written.
2. Not in this task: a password sign-in without Remember me that goes through two-factor, with `ronne.dont_remember` dropped between the steps, gets a 30-day session (P12): Better Auth's `verifyTwoFactor` reads the mark when it makes the session. Made at 30 days, not extended, and the person could have ticked Remember me.

Probes: `/private/tmp/claude-501/s/179614107834/scratchpad/337-t1-adv/probe-337.db.test.ts` (P1–P12).

### Re-check of row 8

Witnessed: 2026-12-04 20:00 EST, by a probe re-run. Commit: 2b5c47a6 plus the test (the commit that ticks task 1). Machine: macOS (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A session that can't be found isn't extended (nothing is written) | no | confirmed | New test "writes no new expiry when it can't tell which session it is" (P10's case: `updateSession` outside a request → `null`, row unchanged) → `session-extension.db.test.ts` 6/6 on SQLite, PostgreSQL, MySQL and MariaDB. With `if (!row) return false` mutated to `if (!row) return;` → that test fails on SQLite (1 failed, 5 passed); restored |

**Overall:** met.

