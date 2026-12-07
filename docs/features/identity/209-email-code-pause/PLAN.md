# 209 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. Decision.** MVP.md §15's "Self-registration" row says sign-up and email-change codes
  pause for an address after 20 wrong ones in a day; `docs/features/README.md`, M32's file and
  `domains.json` list 209.
  *Done when:* `pnpm docs:check` and `pnpm witness:check` pass.

- [x] **2. The pause, and every place it applies.** [risky]
  - Migration 0057: `email_code_pauses` (the address's HMAC, its wrong codes' times, `expires_at`)
    with the purge's index.
  - `emailCodePausedUntil` (models), and `kyselyEmailCodePauses`: `claim` counts a guess as wrong
    under the address's row lock unless the address is paused, `release` takes it back,
    `pausedUntil` reads it.
  - Sign-up (`requestSignUp`, `resendSignUpCode`, `enterSignUpCode`) and the email change
    (`requestEmailChange`, `confirmEmailChange`): a paused address gets no code and no check; a
    guess is claimed before its code is checked and released unless it was checked and wrong.
  - The purge deletes ended rows; erasure deletes the account's address's row.
  - Messages in en, pt and fr, and the audit log's words.
  *Done when:* the unit tests in `email-code.test.ts` and the db tests in
  `kysely-email-code-pauses.db.test.ts`, `sign-up.db.test.ts`, `email-change.db.test.ts`,
  `0057_email_code_pauses.db.test.ts`, `retention-purge.db.test.ts` and `erase-user.db.test.ts`
  pass on SQLite, PostgreSQL, MySQL and MariaDB, and the race test lets exactly 20 of 30 guesses
  through on each.

- [x] **3. The threat model.** §1 lists the new data; §4.2's row on taking an address says what
  209 does; §5's row on the missing pause is gone.
  *Done when:* `pnpm docs:check` passes.

- [x] **4. Documentation.** The website's account and security topics, in all three languages
  (`../ronne-web`, branch `docs/marketplace-209-email-code-pause`).
  *Done when:* ronne-web's pre-commit checks pass.

## Notes

- The pause is counted in its own table rather than 109's `rate_limits`: 109's windows are fixed
  (they start at the first hit), while 194's rule, which the owner asked for here, runs 24 hours
  from the 20th wrong code.
- A guess is claimed before the code is checked, not recorded after: recording after would let
  guesses racing at the 20th all be checked first.
- 2026-12-07: the row's insert before the lock wasn't retried on a deadlock; MariaDB failed the race test once in CI (#374). It now runs under `retryOnDeadlock`, as does the rate-limit store's (109), with a test that forces the deadlock ([race-tests-on-mysql.md](../../../knowledge/race-tests-on-mysql.md)).
