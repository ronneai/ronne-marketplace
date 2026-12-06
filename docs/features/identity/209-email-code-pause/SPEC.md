# 209 — Codes paused for an address after 20 wrong ones

> Milestone: M32 · Depends on: 190, 197, 109 · Design: [MVP §15, "Self-registration"](../../../MVP/MVP.md#15-decision-log) · Threat model: [§4.2](../../../security/threat-model.md)

## Goal

A sign-up or email-change code is 6 digits. Before this, one address could take about 15 guesses an
hour (5 tries on each of 3 codes), about 360 a day, with no end: someone who kept at it had about
0.25% a week of taking an address that has no account yet. Reset by email already pauses after 20
wrong codes a day (194). The owner asked for the same rule here before 0.8.0 (2026-12-06, from the
threat model's check).

## Scope

**In:**
- Sign-up codes (190) and email-change codes (197), counted together for one address.
- A pause on sending and on checking codes to that address.
- The pause's data: the purge, erasure, the audit log's words.

**Out:**
- Reset by email (194): it keeps its own per-account rule, `resetPaused`.
- Root's change of someone's email (197): it sends no code.
- The per-IP limits (190) don't change.

## Behaviour

- **Counted:** a code typed for a sign-up or an email change that is checked and wrong. For a
  sign-up whose address already has an account, or a bot's, any code is wrong, as before. Not
  counted: a right code, a code that was spent, expired or used already, and a try refused before
  its code was checked (the sign-up ended, sign-up closed, the domain blocked).
- **The pause:** once 20 wrong codes for one address fall within 24 hours, codes to that address
  pause for 24 hours from the 20th, however spread out the 20 were. That's 194's rule
  (`resetPaused`), here per address (`emailCodePausedUntil`, `identity/models/email-code.ts`).
- **While paused, for that address:**
  - Sign-up's form refuses it: *Too many wrong codes were typed for this address, so no code goes
    to it for a day. Try again tomorrow.* No code or email goes, and the audit records
    `auth.sign_up_requested` with outcome `paused`.
  - **Send a new code** on the sign-up's code page refuses with the code page's message: *Too many
    wrong codes were typed for this address. Codes for it are paused for a day: try again
    tomorrow.*
  - A code typed on the sign-up's code page isn't checked, even a right one, and its try isn't
    spent: the same message, and `auth.sign_up_code_failed` with reason `paused`.
  - Account › Email refuses a change to it (*… Try again tomorrow, or use another address.*), with
    `user.email_change_failed` reason `paused`; a code typed for a change to it isn't checked:
    *… try again tomorrow, or use another address.*, reason `code_paused`.
  - Signing in, and everything else, works as before. Other addresses aren't affected.
- **Telling the person:** the pause is said, unlike reset's silent one. It depends only on wrong
  codes typed for the address, never on whether it has an account, so saying it tells no one more
  than they typed; and a person who knows the right code needs to hear why it fails.
- **Races:** every guess is counted as wrong *before* its code is checked, under a row lock on the
  address's row, and taken back once it proves right or never reached a code. So guesses at once,
  on any number of replicas, are counted one after another and no more than 20 are checked in a
  pause's window.

## Data

`email_code_pauses` (migration 0057): one row per address.
- `id`: the address's HMAC, as `email_codes` keeps it (`emailHmac`, a key HKDF-derived from
  `AUTH_SECRET`); never the address.
- `wrong_times`: the times of its wrong codes in the past two days, as a JSON array; older ones are
  dropped on every write.
- `expires_at`: two days after the latest. The purge (102) deletes the row a day after that,
  counted in *Ended sign-ups, codes and challenges deleted*.
- Erasure (103) deletes the row of the erased account's address.
- The data download lists nothing: the row is the address's, not an account's, and holds only
  times.

## Edge cases

- **Someone pauses an address on purpose** by typing wrong codes for it: its sign-up and email
  change wait a day. As with reset (194), that's accepted; the person can still sign in, and root
  can change their email.
- **A sign-up for an address that has an account:** its codes count too, so the pause tells no one
  whether the address has an account.
- **The row deleted by the purge between a claim and its release:** nothing to take back.
- **A database error while a code is checked:** the guess is taken back.

## Documentation

- Website (`../ronne-web`, all three languages): **Your account** › creating an account, the bullets
  on the code page; **Your account** › changing your email, the paragraph on codes; **Security**,
  the sign-up bullet on codes.
- No inline helper changes: the messages say what happened.

## Acceptance criteria

- [ ] 20 wrong codes for an address within 24 hours pause its codes for 24 hours from the 20th; 19
  don't, nor 20 over more than 24 hours (unit tests, `email-code.test.ts`).
- [ ] While paused: sign-up's form, its resend and its code page, and Account › Email's request and
  code, each refuse with their message, send nothing, check no code and spend no try; other
  addresses work (`sign-up.db.test.ts`, `email-change.db.test.ts`).
- [ ] A right code, and a spent one, aren't counted (`sign-up.db.test.ts`,
  `email-change.db.test.ts`).
- [ ] 30 guesses at once on several connections let exactly 20 through, on SQLite, PostgreSQL,
  MySQL and MariaDB (`kysely-email-code-pauses.db.test.ts`).
- [ ] Only the address's HMAC is stored; the purge and erasure delete the rows
  (`kysely-email-code-pauses.db.test.ts`, `retention-purge.db.test.ts`, `erase-user.db.test.ts`).
- [ ] The audit log's words cover `paused` and `code_paused` in all three languages.
- [ ] The Documentation listed above says what the feature does now.

## Open questions

- None.
