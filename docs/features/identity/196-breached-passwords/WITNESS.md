# 196 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state (one adversarial pass). It's ticked only when its latest
adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here,
in the same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Tasks 4 and 5 — checkNewPassword, and every place a password is set

Witnessed: 2026-12-04 17:10 EST, by a fresh agent (adversarial). Commit: 6361f477 + working tree. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A listed password is refused whatever its case or width (NFKC, then lower case) | no | confirmed | `probe196.test.ts`: `ＰＡＳＳＷＯＲＤ１２３４`, `𝐩𝐚𝐬𝐬𝐰𝐨𝐫𝐝𝟏𝟐𝟑𝟒`, `ⓟⓐⓢⓢⓦⓞⓡⓓ①②③④` → `list`; dropping `.normalize("NFKC")` fails 2 tests, `.toLowerCase()` 4. Remark: a zero-width space, a soft hyphen or spaces at the ends got a listed password past the list |
| 2 | Repeats (unit up to 4), runs up and down with wrap, keyboard rows and shifted digits are refused | no | confirmed | Unit tests cover each; probe `ａａａ…` → list, `zyxwvutsrqpo` → pattern; removing `matchesPattern` fails 3 tests |
| 3 | Context words (host, service words, email, whole name and parts) match after trimming, alone or repeated | no | partly | Latin names match (`ACMERONNE2026`, `ＦＲＡＮＫＳＭＩＴＨ2024`, `Frank_Smith_2024`, `!!john1990!!` → context). Names with combining marks are split at the marks (`password-blocklist.ts:83`): `अमितअमितअमित2024` for `अमित शर्मा` and `İlkayİlkay2024` for `İlkay Gündoğan` → null |
| 4 | Near-misses pass | no | confirmed | `ronne is great fun 2026`, `frank-smith-rocks`, `acmeronne2026x`, `myrmkpassword!`, `a1b2c3d4e5f6g7`, `ronnesmith2026`, `ronne-2026-ronne` → null; the unit test's 11 near-misses pass |
| 5 | Have I Been Pwned: only the 5-hex prefix, `Add-Padding: true`, match found locally, count above 0 refuses, padding is clear, nothing identifying sent | no | confirmed | `breach-check.ts:57-63`: GET, `credentials: "omit"`, `redirect: "error"`, only `Add-Padding` and `User-Agent`. Stubbed fetch through the real actions saw only `https://api.pwnedpasswords.com/range/7FA32`; `:0`, `:-1`, `:abc` → clear; mutations (no padding, `>= 0`, 6-character prefix) each fail tests |
| 6 | A 3-second timeout, then fail open with a log event and a status record | no | confirmed | Real `fetch` against a local server stalling after headers (300 ms) → `unavailable` in 315 ms; with the setting on and a throwing fetch the user is created in 17 ms and `password_breach_check_failed_at` is set; making failures `found` fails 2 tests |
| 7 | A missing or damaged list refuses to start, naming the file | no | partly | `probe196c.test.ts` (1-entry list) → `commonPasswords()` throws naming `common-passwords.ts`, `register()` rejects. No repository test: `set.size < 0` leaves the 17 unit tests passing |
| 8 | No regex shape CodeQL flags, no slow input | no | confirmed | Regexes anchored or single-class (`password-blocklist.ts:45,58,66,90`), trim is a loop; 200 checks of 128 characters 6 ms, 100,000 characters 19 ms |
| 9 | Every place refuses a listed password | no | confirmed | `vitest --project db` on the 8 changed db test files (SQLite) → 166 passed; disabling the blocklist fails 9 tests across every place; web setup probed in `install.db.test.ts`: `Password1234`, `ROOTROOT2026!`, `localhostlocalhost` → `invalid` on `root.password` |
| 10 | The error code is the same at every place | no | confirmed | Every place throws `InvalidPasswordError("common")`, mapped per surface as its length rule is (`common`, `password_common`, `invalid` + field, the prompt's message) |
| 11 | Each place uses the context words it knows | no | partly | The forgot-password reset passes only `{ email }` (`password-reset.ts:571`): `ZeldaZelda2026` passes there; `reset-root-password` passes only `{ email }` (`reset-root.ts:83`, `root-account.ts:88`): `acmeronne2026` passes on `acme.ronne.dev` |
| 12 | A generated password is never checked | no | confirmed | `user-admin.ts:130` returns `generatePassword()` before the check; the db test with an always-throwing spy: create and reset without a typed password succeed, spy never called |
| 13 | No check runs inside a transaction | no | confirmed | Every call site checks before `repo.transaction` (`session.ts:220`, `sign-in-methods.ts:198`, `user-admin.ts:217,355`, `password-reset.ts:570`, `sign-up.ts:257`); the SQLite probe with the setting on finished in 17 ms |
| 14 | The terminal setup, `reset-root-password` and the web setup's root use only the offline check | no | confirmed | `root-account.ts:50,88`, `run-setup.ts:199`, `reset-root.ts:83` call `checkNewPasswordOffline`; Better Auth's own routes are behind `auth-http.ts`'s allowlist |
| 15 | The message is in all three languages in every form | no | partly | en, pt and fr keys for account, auth and errors; the web setup returns the refusal without `say` (`install.ts:373`), so `SetupForm` shows it in English in pt and fr |
| 16 | The call sites behave the same on PostgreSQL, MySQL and MariaDB | no | can't check here | The database servers weren't running |

**Overall:** not met: names with combining marks aren't context words, the forgot-password reset and `reset-root-password` leave out context words they know, the web setup's refusal is English only, and the servers weren't run.

### Re-check of rows 3 and 11

Witnessed: 2026-12-04 17:25 EST, by a fresh agent (adversarial). Commit: 6361f477 + working tree. Machine: macOS (Darwin 27.2.0), Node 26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 3 | Context words (host, service words, email, whole name and parts) match after trimming, alone or repeated | no | confirmed | `alphanumeric`, `trimNonLetters` (`LETTER`) and the name split keep `\p{M}`; probe `probe196c.test.ts`: Devanagari `अमितअमितअमित2024`, `शर्माशर्मा2024!`, `अमितशर्मा-2024`, Turkish `İlkayİlkay2024`, `GÜNDOĞAN2026!!`, NFD input, Bengali, Tamil, Thai, Vietnamese, Arabic and Hebrew with marks → context; near-misses (`अमितकोई-ऊँटबादल2024`, `Zelda-loves-pasta-2026`, `İlkay-rides-zebra-7`) → null. Remark: matching doesn't fold diacritics (`JoseJose2024` for José passes), which the spec doesn't ask |
| 11 | Each place uses the context words it knows | no | confirmed | Sign-up, Change password, Sign-in methods, admin Create and Reset, forgot-password reset (`accountById` now selects `name`), web and terminal setup and `reset-root-password` (root's name, and the host from `PUBLIC_URL` in the env or env file) each pass host, email and name; probe `probe196-reset.db.test.ts` (Ana, `marketplace.acme.com`): `AnaAna2026!!!`, `anaanaanaana1`, `marketplaceacme2026`, `acmeacme20262026` → `password_common`, `Ana-loves-tea-2026` accepted; `vitest --project db` on 5 files → 94 passed |

**Overall:** met: names with combining marks are context words, and every place passes the context words it knows.

### Re-check of rows 1, 7, 15 and 16

Witnessed: 2026-12-04 17:40 EST, by a probe re-run. Commit: 6361f477 + working tree. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A listed password is refused whatever its case or width | no | confirmed | The remark is closed: a typed password is compared without `\p{Cf}` characters and spaces at the ends (`typedKey`). `probe196.test.ts` → `password​1234`, `pass­word1234`, `password1234 `, ` password1234` → list; new unit test in `password-blocklist.test.ts` |
| 7 | A missing or damaged list refuses to start, naming the file | no | confirmed | New `password-blocklist-broken.test.ts` mocks a 1-entry list: `commonPasswords()` throws naming `common-passwords.ts`, and `register()` rejects → 2 passed; `probe196c.test.ts` passes |
| 15 | The message is in all three languages in every form | no | confirmed | `install.ts` sends `say: errors.password_common` for the blocklist's refusal, in `admin.setup.errors` in en, pt and fr; `install.db.test.ts` asserts it for `Password1234` and `localhostlocalhost` → 23 passed; `translations.test.tsx` lists the key → passed. The setup's hint no longer says length is all that matters |
| 16 | The call sites behave the same on PostgreSQL, MySQL and MariaDB | no | confirmed | `pnpm test:db:up`, then `pnpm test:db:{postgres,mysql,mariadb} --` the 11 changed db test files (the 8 above, plus `0055_password_checks`, `breached-sign-in`, `install`) → 206 passed on each |

**Overall:** met: every finding of the pass above is fixed, and the servers agree.
