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

## Task 6 — The check at sign-in

Witnessed: 2026-12-04 17:29 EST, by a fresh agent (adversarial). Commit: 2decdf4e + working tree. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Migration 0055 adds `password_checks` (`user_id` PK, FK cascade, `checked_at`) and a nullable `user.password_change_reason` | no | confirmed | `vitest run --project db …/0055_password_checks.db.test.ts` with the task's other files → 44 passed; `0055_password_checks.ts:36-48`: PK, `onDelete("cascade")`, `t.string(16)` nullable, `hasColumn` guard |
| 2 | Web sign-in with a right listed password holds the account with reason `breached`, and the session lands on the hold | no | confirmed | `actions/breached-sign-in.db.test.ts` passes; removing the `signInCheck` call in `services/session.ts` → 6 tests fail; probe P7: fullwidth `Ｐａｓｓｗｏｒｄ１２３４` held too |
| 3 | `POST /api/v1/auth/token` holds the same way; the token is refused (403 `password_change_required`) but for `/me` | no | confirmed | Removing the call in `token-exchange.ts:167` fails "holds an rmk login too…"; `authenticateToken` → `passwordChangeRequired: true`; `require-token.ts:79`; probe P10: two-factor account via the API held, then `two_factor_required` |
| 4 | The check runs only after a right password | no | confirmed | `session.ts:174` and `token-exchange.ts:153` return before it; probe P4: `Password12345`, `password1234` → nothing held, no event |
| 5 | Order against approval pending (190), root only (106), disabled (103) and two-factor (105), on web and API | no | confirmed | Probes P2 and P3: approval pending, disabled and root only → refused on both paths, nothing held, no event; two-factor held before the second step on both |
| 6 | Have I Been Pwned is asked at most once a day per account | no | confirmed | `breached-sign-in.ts:56`; mutations `if (true)` → 2 tests fail, `>=` → `>` → 1 fails; 1 fetch for 2 sign-ins, URL only the 5-character prefix |
| 7 | `password_checks` is cleared on every password change and on erasure, and tested | no | partly | Code clears it in `setPassword`, Better Auth's change and erasure; probes P5, P6 confirm. With both deletes removed, the task's tests and `erased-user.db.test.ts` still pass (58 passed): no test covers change or erasure |
| 8 | Only a clear range answer is recorded; a failure isn't (fail open) | no | partly | Throw and 500 → sign-in goes on, no row, `lastFailedAt` set. Probe P9: a 200 with `<html>captive portal</html>` → a `password_checks` row written (`breach-check.ts:73`), so the range check is skipped for 24 h |
| 9 | One `password_found_breached` notice and one `user.password_found_breached` event, never carrying the password | no | confirmed | `security-notices.db.test.ts` 196 case: one notice in French, body without `Password1234`; metadata only `{ source }` |
| 10 | Concurrent sign-ins send one notice and record one event | no | confirmed | Probe P1: 3 web and 2 API sign-ins at once → all ok, 1 event, 1 outbox row; `holdForBreach` is a conditional UPDATE |
| 11 | Root's hold (128) keeps its reason; clearing works | no | confirmed | Probe P11: held by root → listed sign-in keeps `root`, no event; a pre-196 hold reads as `root` |
| 12 | The hold page says why, in all three languages | no | confirmed | `account/password/page.tsx` picks `password.requiredBreached`; mutating the check fails the page test; en, pt, fr keys present |
| 13 | A failure inside the check doesn't break sign-in | no | partly | Probe P8: range check on, `password_checks` dropped → `signIn` throws and leaves 1 session row (no cookie handed out) |
| 14 | SSO and device-flow sign-ins aren't checked; Better Auth's own `/sign-in/email` can't bypass it | no | confirmed | Called only from `session.ts` `signIn` and `token-exchange.ts`; `auth-http.ts:16` answers 404 for paths not in `HTTP_ENDPOINTS` |
| 15 | No read inside the transaction hangs SQLite's single connection | no | confirmed | Reads and the range call precede `repo.transaction`; P1's concurrent run finished in about 0.1 s |
| 16 | The same on PostgreSQL, MySQL and MariaDB | no | can't check here | Told not to start database servers |
| 17 | An end-to-end test signs in with a listed password and is made to change it | no | can't check here | Read `e2e/password-change.e2e.ts`'s 196 test; told not to run Playwright |

**Overall:** not met: no test covers the clearing on change and erasure, a 200 that isn't an answer is recorded as clear, a failing check leaves a session row, and the servers and the end-to-end run weren't checked here.

### Re-check of rows 7, 16 and 17

Witnessed: 2026-12-04 17:55 EST, by a probe re-run. Commit: 2decdf4e + working tree. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 7 | `password_checks` is cleared on every password change and on erasure, and tested | no | confirmed | New tests in `actions/breached-sign-in.db.test.ts` (Change password through Better Auth, `adminEraseUser`) → 11 passed; commenting out the delete in `better-auth-change-password.ts` → 1 fails, in `kysely-erase-repository.ts` → 1 fails; probes P5, P6 pass |
| 16 | The same on PostgreSQL, MySQL and MariaDB | no | confirmed | `pnpm test:db:{postgres,mysql,mariadb} --` the task's 8 files (`breached-sign-in` ×2, `security-notices`, `settings/breach-check`, `session`, `password-policy`, `two-factor-sign-in`, `api-v1`) → 117 passed on each; after the fixes, `breached-sign-in`, `session`, `api-v1`, `require-token` → 56 passed on each |
| 17 | An end-to-end test signs in with a listed password and is made to change it | no | confirmed | `pnpm exec next build`, then `pnpm exec playwright test e2e/password-change.e2e.ts --project chromium` → 4 passed, the 196 test among them |

**Overall:** met: the clearing is tested, and the servers and the end-to-end run agree.

### Re-check of rows 8 and 13

Witnessed: 2026-12-04 17:38 EST, by a fresh agent (adversarial). Commit: 2decdf4e + working tree. Machine: macOS (Darwin 27.2.0), Node v24.0.0 (SQLite only).

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | Only a clear range answer is recorded; a failure isn't (fail open) | no | partly | Probe `w8.test.ts`: captive-portal HTML, JSON, empty, 204, a redirect and a 50 MB body → `unavailable`; CRLF, lower-case hex and a padded answer → `clear`; a hit → `found`. But `<html>\n<35 hex>:5\n</html>` and a 5 MB count on a valid line → `clear`: `isRangeAnswer` needs only one matching line |
| 13 | A failure inside the check fails the sign-in like a database error and leaves no session behind | no | confirmed | `breached-sign-in.db.test.ts` + probe `w13.db.test.ts` → 15 passed; only the new session ends (`deleteSession`); two-factor with the write failing → rejected, 0 sessions; `exchangePassword` with the write failing → rejected, 0 tokens; settings read failing → rejected, 0 sessions; range fetch throwing → fail open, signed in |

**Overall:** not met: a body with one valid-looking line among junk is still recorded as clear.

### Re-check of row 8

Witnessed: 2026-12-04 17:45 EST, by a fresh agent (adversarial). Commit: 2decdf4e + working tree. Machine: macOS (Darwin 27.2.0), Node 26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | Only a clear range answer is recorded; a failure isn't (fail open) | no | confirmed | `w8.test.ts` with the current `breach-check.ts`: 204, portal page, JSON, empty, one valid line among junk, a redirect, a huge body, a huge line, an HTML line with a colon → `unavailable`; CRLF and lower-case hex answers → `clear`; hits → `found`. `isRangeAnswer` (`breach-check.ts:36-42`) needs every non-empty line to match; `breach-check.test.ts` → 11 passed; `breached-sign-in.db.test.ts` → 12 passed |

**Overall:** met: a non-answer can't count as clear, and real answers still do.
