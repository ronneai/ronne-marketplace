# 209 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 2 — The pause, and every place it applies

Witnessed: 2026-12-06 17:47 EST, by a fresh agent (adversarial). Commit: 04c2b50c. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | 20 wrong codes within 24 h pause the address for 24 h from the 20th; 19 don't, nor 20 over more than 24 h | yes | confirmed | `email-code.test.ts` → 15/15; 19 → none, 20 in exactly 24 h → paused until h48, 20 over 24.1 h → none |
| 2 | The task's database tests pass on all four databases | yes | confirmed | The 6 files on SQLite and `test-db.mjs postgres\|mysql\|mariadb` → all passed on each |
| 3 | 30 guesses at once let exactly 20 through, and the row lock is what does it | yes | confirmed | Race probe, 6 pools, 30 claims: PostgreSQL and MariaDB → ok 20; with `forUpdate` removed → ok 30 |
| 4 | Spellings of one address share one count | yes | confirmed | Case and whitespace variants give the same key; accented, full-width and zero-width spellings are refused by `signUpEmail` before any code |
| 5 | Sign-up and email change share one count | yes | confirmed | Both repositories use `kyselyEmailCodePauses` with the same secret and table; both code checks claim first |
| 6 | While paused, the sign-up form, resend, code page and Account › Email's request and code refuse: nothing sent, no code checked, no try spent; other addresses work | yes | confirmed | `sign-up.db.test.ts` and `email-change.db.test.ts`: a right code → `paused`, attempts unchanged, one mail only; another address ok |
| 7 | Right, spent and unchecked codes aren't counted; checked wrong ones are, an existing account's or a bot's too | yes | confirmed | Tests: right code after wrong ones keeps the count; `sign-up.ts:474-489` counts `ok` without a password hash as `wrong`; a database error releases the guess |
| 8 | Only the address's HMAC is stored, with times | yes | confirmed | HMAC-SHA256 under a key from `AUTH_SECRET`; the repository test finds no part of the address in the rows |
| 9 | The purge deletes ended rows, and erasure the account address's row | yes | confirmed | `retention-purge.db.test.ts` and `erase-user.db.test.ts` pass; every erase caller passes `authSecret` |
| 10 | The words for `paused` and `code_paused` exist in en, pt and fr and are shown | yes | confirmed | `auth`, `account` and `admin` messages in all three; the sign-up and Account › Email forms show them |

**Overall:** met. Remarks, none failing a claim: on a paused address, a sign-up since closed or blocked answers `paused` rather than `closed`; a failed release after a database error leaves the guess counted, erring towards pausing.
