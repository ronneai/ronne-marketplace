# 197 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state (one adversarial pass). It's ticked only when its latest
adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here,
in the same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).


## Task 2 — The table

Witnessed: 2026-12-04 17:44 EST, by a fresh agent (adversarial). Commit: 6a6aca7b + working tree (0056_email_changes.ts, its .db.test.ts, migrations/index.ts, schema.ts). Machine: macOS 27.2.1, Node 24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The migration's db test passes on SQLite | no | confirmed | `vitest run --project db src/server/db/migrations/0056_email_changes.db.test.ts` in a scratch copy → 3 passed |
| 2 | The migration's db test passes on PostgreSQL | no | can't check here | No database server was started for the pass; needs `pnpm test:db:postgres -- <file>` |
| 3 | The migration's db test passes on MySQL (and MariaDB) | no | can't check here | Same as row 2: needs `pnpm test:db:mysql` and `:mariadb` with the 0056 file |
| 4 | Columns are the spec's Data section: `id` ULID primary key, `user_id`, `new_email`, `created_at`, `expires_at`, all not null | no | confirmed | `0056_email_changes.ts`: `id` is `t.id()` (varchar(26)) with `primaryKey`, the other four `notNull`; the probe's inserts with a null `new_email` and a null `expires_at` are refused |
| 5 | At most one row per account (`user_id` unique) | no | confirmed | A second change for the same user is refused; two users hold one each; delete, then insert again, works. Mutation: removing `.unique()` → "holds one open change per account" fails |
| 6 | `user_id` is a foreign key to `user`, with cascade | no | confirmed | Deleting the user removes the row; an unknown `user_id` is refused (SQLite enforces foreign keys). Mutation: removing `onDelete("cascade")` → the cascade test fails |
| 7 | `new_email` holds every address 190 and 106 accept | no | confirmed | `varchar(254)`; sign-up takes at most 254 (`sign-up.ts:129`); the probe stores and reads back a 254-character address unchanged (SQLite doesn't enforce length, so this matters on the servers) |
| 8 | The purge's index on `expires_at` exists, and its name clashes with no other migration | no | confirmed | The probe finds `email_changes_expires_idx` on SQLite; `grep` finds it and `email_changes_user_id_fk` in no other migration. The task's own test doesn't check the index |
| 9 | The migration runs again after a full or a partial run (MySQL commits each DDL statement) | no | partly | SQLite: `up()` again after a full run is fine, and after dropping only the index it makes it again. The index is guarded with `mysqlHasIndex` (`table_schema = database()`), as in 0046; not run on MySQL or PostgreSQL here |
| 10 | It is registered last, in order | no | confirmed | The probe: the last key is `0056_email_changes` and the keys are sorted. Mutation: unregistering it → 2 tests fail |
| 11 | `schema.ts` matches the migration | no | confirmed | `EmailChangeTable` has `id`, `user_id`, `new_email` as strings and the two times as `Timestamp`, in `Database`; `tsc --noEmit -p apps/web/tsconfig.json` → no errors |
| 12 | Code that lists every table (backup, restore, verify, dump, the test-database reset, migrate) still passes | no | confirmed | They read the tables from the database (`introspect.ts`). `vitest run --project db` on dump, migrate, test-db, backup restore/verify/run-backup and 0055 → 66 passed, 2 skipped (SQLite). Retention, erasure and Your data are tasks 6–7 |

**Overall:** not met: everything checkable on SQLite holds; rows 2, 3 and 9 need the database servers.

### Re-check on the servers

Witnessed: 2026-12-04 18:20 EST, by a probe re-run. Commit: 6a6aca7b + working tree. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | The migration's db test passes on PostgreSQL | no | confirmed | The witness's two notes are now in the task's own test (the index, `up()` again after a full run and after dropping only the index, a 254-character address). `pnpm test:db:up`, then `pnpm test:db:postgres -- src/server/db/migrations/0056_email_changes.db.test.ts` → 5 passed |
| 3 | The migration's db test passes on MySQL and MariaDB | no | confirmed | The same with `pnpm test:db:mysql` and `pnpm test:db:mariadb` → 5 passed on each; SQLite → 5 passed |
| 9 | The migration runs again after a full or a partial run | no | confirmed | The rerun test drops `email_changes_expires_idx` (`on email_changes` on MySQL and MariaDB), runs `up()` again and finds the index back, on all four databases (rows 2–3) |

**Overall:** met: the rows the pass couldn't check hold on PostgreSQL, MySQL and MariaDB.

## Task 3 — The person's change

Witnessed: 2026-12-04 18:10 EST, by a fresh agent (adversarial). Commit: ca709960. Machine: macOS 27.2.1, Node 24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db tests pass on SQLite, PostgreSQL, MySQL and MariaDB | no | confirmed | `vitest run --project db …/email-change.db.test.ts` from a scratch worktree: 21 passed on SQLite. With `TEST_DATABASE_URL` set to each server's URL: 21 passed each, and the probes report dialect `postgres` or `mysql` |
| 2 | A full change: password, then a code to the new address; the account moves and the new address signs in | no | confirmed | `services/email-change.ts:141-261, 270-380`; the test "moves the account…" checks the code mail, the email unchanged before confirming, the change, and the web sign-in. Probe P5: `rmk login` (`exchangePassword`) works with the new address and fails with the old one; an existing `rmk_` token still authenticates |
| 3 | Re-authentication: the password, plus two-factor when it's on, as `turnOffTwoFactor` checks them; wrong ones are audited and count in the sign-in's limit (109) | no | confirmed | `email-change.ts:161-186` checks `limiter.check` first, then `limiter.record` and a `user.email_change_failed` row on each wrong step. Tests: `code_required`, a wrong TOTP, the enrol code refused as `used`, a fresh code or backup code accepted; 5 wrong passwords → `rate_limited`, even for the right one |
| 4 | Address checks: ASCII (106), the block list and allowed domains (191), the same address refused | no | confirmed | Tests refuse `gína@…`, `a@b@c.com` and spaces (`invalid_email`) and ` GINA@oldco.com ` (`same_email`). A blocked domain returns `domain_not_allowed` with the audit reason `domain_blocked`. A sign-up account is held to 190's domains; a root-made account gets only the block list |
| 5 | One open change per account: a new request replaces the open one and ends its code | no | confirmed | `replaceChange` ends the old change's code and deletes its row (`kysely-email-change-repository.ts:130-148`). The test's first code then gets `wrong_code`. Probe P3: the same right code typed in two sessions at once → one `ok` and one `used`/`not_signed_in` on all 4 dialects, with one `email_changed` notice |
| 6 | 190's code rules: 5 tries, the code's lifetime, 60 s between sends, 3 an hour | no | confirmed | Tests: 5 wrong codes, then the right one gets `spent`; +16 min gets `expired`; a second request at once gets `wait` |
| 7 | A taken address: the same answer, no working code, its "already has an account" email queued | no | confirmed | `email-change.ts:229-247`: the code goes only when no account has the address. The test compares the answer's keys, finds `email_change_taken` queued to the other account with no 6-digit code in it, and the requester's first code dead. Mutation `if (!existing)`→`if (true)` makes the test fail. Reading the code, the work done in both paths is the same (one `queueAccountMail` each) |
| 8 | A taken address can't be found out from anything the requester can see | no | not met | Probe P1: Gina asks for a free address and Ivan for a taken one. Then `kyselyUserDataRepository.emails(userId)`, which feeds Your data's `emails` (`user-data-export.ts:115`), returns `["email_change_code"]` for Gina and `[]` for Ivan, on SQLite, PostgreSQL, MySQL and MariaDB. The `user.email_change_requested` audit rows are both `{}`, so they don't give it away |
| 9 | Confirming re-checks the block list and allowed domains when the code is typed | no | confirmed | `email-change.ts:303-310`. The test "checks the block list again…" gets `domain_not_allowed` and the change ends. Allowed domains go through the same `emailAllowedFor`; only the block list is tested mid-change |
| 10 | The change happens in one transaction: account row held, address still free, email set, change ended, audited with from/to/notices | no | confirmed | `email-change.ts:314-363`. The test checks the `user.email_changed` metadata `{by:"self", from, to, notices:"sent", otherSessionsEnded:1}`. All reads inside use `repo` (the transaction), so SQLite doesn't time out (21 pass) |
| 11 | A race on the address: of two accounts confirming one address at once, one gets it and the other hears `taken` | no | confirmed | Probe P2 with `Promise.all` on both confirms → one `ok` and one `{error:"taken"}`, distinct emails and one notice, on SQLite, PostgreSQL, MySQL and MariaDB. The task's test is sequential, plus a stub that forces the unique-index path |
| 12 | The exact-match rule on MySQL and MariaDB: an address equal to another account's only loosely is refused | no | confirmed | Probe P6 (another account holds `gína@newco.com`). Asking for `gina@newco.com` on MySQL and MariaDB answers `ok` but queues no mail at all; on PostgreSQL and SQLite the code goes and the change works. P6b, the accented account appearing after the code went: MySQL and MariaDB confirm `{error:"taken"}`. No test in the task covers this |
| 13 | Other sessions end and this one stays; 194's reset flows and the codes sent to the old address end | no | confirmed | Tests: the phone's session is gone and the laptop's kept; reset flows and unconsumed reset codes to the old address are gone. Mutations: no `endSessions` → 2 tests fail; no `endResetFlows` → 1 fails |
| 14 | The old address gets `email_changed` with the new address masked; the new one gets a confirmation; both queued after the commit | no | confirmed | The test checks `g***@newco.com` and no full address, and `onMailQueued` announces both ids once, after commit. Mutation sending the full address → the test fails. Snapshot: the "When:" time line is there, in en/pt/fr. A refused race (P2, the stubbed test) queues nothing |
| 15 | Mid-change: a password change ends the open change | no | partly | Works for both writers. `setPassword` is tested, and deleting its line fails the test. Account › Password goes through `better-auth-change-password.ts:135`, and deleting that line leaves all 21 tests passing. Probe P8 runs the real `changePassword`, then signs in again: `no_change`, and with that line deleted the change goes through. There's also a race (row 19) |
| 16 | Mid-change: root's two-factor reset ends the open change | no | confirmed | `kysely-identity-repository.ts` `resetTwoFactor` deletes `email_changes`; the test inserts a change, resets, and finds none |
| 17 | Mid-change: a disabled or erased account's code stops working | no | partly | Holds: `findActiveUser` excludes `disabled_at` and `erased_at`. The test covers disabled only. Probe P4 sets `erased_at` → `not_signed_in` and the email is unchanged; no test in the task covers erased |
| 18 | SCIM-managed and company-provider accounts are refused with the provider's name; a social link isn't | no | confirmed | Tests: `{kind:"company", provider:"Oldco Okta"}`, `{kind:"scim", provider:"Oldco Entra"}` (confirm too), and Google allowed. `emailOwner` at `kysely-email-change-repository.ts:64-86` |
| 19 | A change proven with the old password doesn't outlive a password change | no | partly | Probe P7: when the password changes after `checkPassword` but before the request's transaction, the request still commits its change (open change present after) on all 4 dialects. The transaction takes the user row but doesn't re-check that the password is the one checked. Narrow window: the attacker must already know the password at that moment |
| 20 | No working email → "ask a root"; an account without a password is refused; no session is refused | no | confirmed | Tests: `no_email`, `no_password`, `not_signed_in` for both steps |

**Overall:** not met: everything else holds on all four databases, but a person can still find out whether an address has an account from their own data download (row 8). The password-change race (row 19) and the test gaps (rows 12, 15, 17) are left too.

### Bugs found

1. **Enumeration through Your data (security).** In the free path the code mail's outbox row belongs to the requester (`userId: user.id`, `email-change.ts:230-238`). In the taken path the requester gets no row; the row goes to the other account (`:244-246`). Your data lists the requester's `mail_outbox` rows (`kysely-user-data-repository.ts:353-366`, `user-data-export.ts:115`). Input: ask for a free address and then a taken one, and download your data: `email_change_code` appears only for the free one. Possible fix: give the requester the same row either way (for example, give the code mail no `user_id` the requester can see), and add a test that compares `emails(requester)` for a free and a taken address.
2. **A change survives a password change that lands mid-request (correctness, minor).** The password is checked before the transaction (`email-change.ts:171-176`), and the transaction (`:209`) doesn't re-check it while holding the user row, unlike 200's `lockPasswordStill` and `keepSession`. Input: probe P7, `setPassword` run just before `repo.transaction`, leaves an open change.

### Notes for the implementer (tests a script would have caught)

- `better-auth-change-password.ts:135` (deleting `email_changes`) has no test: deleting the line keeps 21/21 green. P8 is the missing test.
- The "erased mid-change" edge case has no test (P4 is one).
- The MySQL/MariaDB exact-match rule has no test: P6/P6b are, with their expectations only on `mysql`. On MySQL and MariaDB a loosely matching address gets "We sent a code" and nothing is sent; nobody is told. That matches the spec's "refused" without leaking, but say so in the spec if it's intended.
- The race test (`a race on the address`) is sequential. P2 runs both confirms at once.
- The PLAN says the notice goes through `queueSecurityNotice` (a new kind). The code uses a new `queueAccountMail` instead; the spec only asks for the notice, so this is just a note.

### Probes

The probes are in `/private/tmp/claude-501/s/179614107834/scratchpad/197-t3-adv/witness-probe-197t3.db.test.ts` (P1–P8). It's written against commit ca709960's test helpers. My scratch worktree is removed, so to rerun it:

1. Make a worktree or copy at the commit to check.
2. Copy the file into `apps/web/src/server/domains/identity/actions/`.
3. From that copy's `apps/web`, run `node /Users/gustavopaixao/websites/vhosts/ronne-marketplace/node_modules/vitest/vitest.mjs run --project db src/server/domains/identity/actions/witness-probe-197t3.db.test.ts --silent=false`.
4. For a server, add `TEST_DATABASE_URL=postgres://postgres:ronne-test@127.0.0.1:54315/postgres`, `mysql://root:ronne-test@127.0.0.1:53384/ronne` or `mysql://root:ronne-test@127.0.0.1:53311/ronne`. Set it inline: under zsh, `set -- $var` doesn't split words, and my first server runs silently stayed on SQLite because of that.

What a fixed run shows:
- P1 passes: the requester's data emails are the same for a free and a taken address.
- P7 logs no open change, or the request is refused.
- P2–P6 and P8 already pass. P6's `mysql` assertions show the exact-match rule.

### Re-check of rows 8 and 19

Witnessed: 2026-12-04 23:20 EST, by a fresh agent (adversarial). Commit: 5027dbc7. Machine: macOS (Darwin), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A taken address can't be found out from anything the requester can see | no | confirmed | P1 (a free and a taken request, then `kyselyUserDataRepository.emails` for each requester) on SQLite, PostgreSQL, MySQL and MariaDB → both data downloads list `[]`; both audit rows are `user.email_change_requested` with the same `{}` metadata. The free address's code email is queued with `owner: null` (`services/email-change.ts`, via `queueAccountMail`); the taken one's `email_change_taken` goes to the account that holds the address. Mutation: removing `owner: null` → P1 shows `["email_change_code"]` for the free requester and `[]` for the taken one. An ownerless row is blanked on send and deleted by `retention-purge.ts` `deleteOldMail` (by `created_at`); erasure's `deleteMail` goes by `user_id` and skips it (read in code). `email-change.db.test.ts`: 27 passed |
| 19 | A change proven with the old password doesn't outlive a password change | no | confirmed | P7 forces `setPassword` between `checkPassword` and the request's transaction → `{"ok":false,"error":"wrong_password"}`, no `email_changes` row, on all four databases. Mutation: disabling the in-transaction `passwordHash !== proven` check → `ok:true` and an open change. A password change after the request commits waits for the request's row lock: both writers (`better-auth-change-password.ts`, `setPassword`) lock the `user` row and delete `email_changes`. P8 (Account › Password mid-change) → `no_change`, `email_changes` empty |

**Overall:** met: both earlier findings are closed; nothing new on the rows re-checked.

Remark (not a bug): an erased requester's ownerless `email_change_code` row stays until the retention purge; its address and code are blanked once it's sent. Probes: the earlier probe file, P1 and P7.

### Re-check of rows 12, 15 and 17 (tests)

Witnessed: 2026-12-04 23:30 EST, by a probe re-run. Commit: 5027dbc7. Machine: macOS 27.2.1, Node 24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 12 | The exact-match rule on MySQL and MariaDB has a test | no | confirmed | `email-change.db.test.ts` "refuses an address equal to another account's only loosely" (P6 and P6b, the loose case asserted on `mysql`) → 27 passed on SQLite, PostgreSQL, MySQL and MariaDB |
| 15 | A password change mid-change has a test for both writers | no | confirmed | "ends the change when the password changes on Account › Password" (P8, the Better Auth plugin) and "isn't proven by a password that changed between its check and the change's transaction" (P7) → passed on all four |
| 17 | An erased account's code stops working, tested | no | confirmed | "stops the code of an account erased mid-change" (P4) → `not_signed_in`, the email unchanged, on all four. The race test now runs both confirms at once (P2) |

**Overall:** met.

## Task 4 — Root's change

Witnessed: 2026-12-04 18:25 EST, by a fresh agent (adversarial). Commit: 315c4a4. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db tests pass on all four databases | no | confirmed | `vitest run --project db …/user-email-admin.db.test.ts` on SQLite, PostgreSQL, MySQL and MariaDB (`TEST_DATABASE_URL` from `scripts/test-db.mjs`) → 8 passed on each |
| 2 | Only someone with `users.manage` can change an email: not a user, no actor, not a root demoted or disabled meanwhile | no | confirmed | Probes P1 (role set to `user` in the db, stale root actor), P2 (`disabled_at` set) and P3 (`user: null`) → `ForbiddenError` each time, email unchanged. Test gap: deleting `lockAndRecheckActor` (user-admin.ts:509) leaves the task's 8 tests green, while P1 and P2 then fail |
| 3 | Root's own row and an erased account are refused | no | confirmed | `loadTarget` user-admin.ts:200,203 → `CannotModifySelfError` / `UserErasedError` (task test). Another root's row is allowed (P17 → `root2@newco.com`), as the spec allows |
| 4 | A reason is required, at most 500 characters (not bytes) | no | confirmed | P4: `"😀".repeat(500)` (1000 UTF-16 units) accepted and audited whole; 501 → `EmailChangeReasonError`. Whitespace only (`" \r\n\t"`) → refused. Remarks: a missing reason at runtime (P6) still refuses, but as `TypeError: Cannot read properties of undefined (reading 'trim')` rather than the reason error. A reason of only `"​"` (zero-width space) is accepted (P5). Test gap: changing it to `Buffer.byteLength(reason)` leaves the tests green |
| 5 | Address checks: 106's ASCII rules, invalid, overlong, CRLF | no | confirmed | `ívan@newco.com`, `not an address` → `InvalidEmailError` (task test). P18: a 250-character local part, `ivan@newco.com\r\nBcc: x@evil.com` and 100,000 characters → `InvalidEmailError`. Trailing `\r\n` is trimmed and the change is accepted |
| 6 | The same address (after normalising) is refused | no | confirmed | `IVAN@oldco.com` → `SameEmailError` (task test). Compared against `previous.toLowerCase()`, user-admin.ts:515 |
| 7 | A taken address is said plainly; loosely equal counts on MySQL and MariaDB | no | confirmed | `hal@newco.com` → `EmailTakenError` ("A user with the email … already exists."). P8: another account holds `ívan@newco.com`. Changing to `ivan@newco.com` gives `EmailTakenError` on MySQL and MariaDB, and is changed on SQLite and PostgreSQL (exact there, as 106 does) |
| 8 | Block list: a listed domain is refused, and a damaged list refuses too | no | confirmed | Task test → `EmailDomainBlockedError`. P7: list `{not json` → `EmailDomainBlockedError "newco.com is on the block list."` (fails closed; the message is misleading for a damaged list). Read before the transaction (user-admin.ts:503) |
| 9 | Refused for a SCIM-managed account, naming the provider | no | confirmed | Task test → `EmailManagedByProviderError {provider: "Oldco Entra"}`. Mutating the check to `if (false)` fails the test |
| 10 | Races: two roots changing two accounts to one address; the index backstop | no | confirmed | P16 (`Promise.allSettled` with two roots) → `ok,EmailTakenError` on SQLite, PostgreSQL, MySQL and MariaDB. Task test: with `findAccount` stubbed to null, the unique violation becomes `EmailTakenError` |
| 11 | The notice goes to the account's old address, masked, saying a root did it; the confirmation goes to the new address | no | partly | Without a race this holds. P12: `email_changed` goes to `ivan@oldco.com` and says "A root changed the email … to i***@newco.com"; subject, text and html never contain `ivan.secret`. `email_change_confirmed` goes to the new address. Unmasking fails the test (mutation M9). **Under a race it fails.** P14 (PostgreSQL, MySQL, MariaDB): another connection commits `ivan@middle.com` between `loadTarget` (:510) and `lockUser` (:511). Root's change then sends `email_changed` to `ivan@oldco.com`, and the audit says `from: ivan@oldco.com`. `ivan@middle.com`, the real old address, gets nothing, and `endResetFlows` ends the codes of the stale address |
| 12 | Without working email, the change still works and the audit says the notices couldn't be sent | no | partly | With email not set up: `notified:false`, `notices:"not_sent"`, nothing queued (task test). **The spec's "its last test failed" case is missed.** P10: `mail_last_status` set to failing (`mailReadiness` → `{"sending":true,"working":false}`) gives `notified:true` and `notices:"sent"` on all four databases |
| 13 | The audit row: actor, IP, by root, both addresses, the reason, and which notices were sent | no | partly | Actor, IP, `by`, `from`, `to`, `reason` and `notices` are present (task test; P4 has the full emoji reason). But `notices` is one flag (`told && confirmed`). P11: the new address had hit its 10-an-hour cap, so the old address was told (1 row queued) yet the audit says `"not_sent"`. The Data section asks for "which notices were sent" |
| 14 | The account's open change and its code, 194's reset flows, and reset codes sent to the old address all end | no | confirmed | Task test: `email_changes` and `password_reset_flows` are empty after the change. P13: a reset code to the old address with no flow, and the open change's code, are both consumed after the change. Test gap: removing `endCodesFor` (kysely-email-change-repository.ts) leaves the tests green |
| 15 | On SQLite, nothing reads outside the transaction | no | confirmed | Block list read before `transaction`. Inside it, `queueAccountMail` gets the transaction's `db`, and the rest goes through `repo`. All 8 task tests and 18 probes finish on SQLite in about 2 s with no timeout |
| 16 | The action `adminChangeUserEmail` is wired, root only | no | confirmed | actions/user-admin.ts:150: `deps(app)` (with `accountRules`) plus the repository; the actor comes from the session. Task test: root's cookie → changed |

**Overall:** not met: the permission, reason, address, SCIM and taken checks hold on all four databases. But a concurrent change can send the notice to an address the account no longer has (11). The audit says "sent" while email is failing (12), and it records one flag rather than which notices went (13).

### Bugs found

1. **The old address is read before the row is locked** (correctness and security: the notice goes to the wrong address). user-admin.ts:510–514 takes `previous` from `loadTarget` (read at :510, before `repo.lockUser` at :511). The person's own confirm (task 3) and SCIM's email update lock the user row but not the roots, so they can commit in between. Input: P14 (PostgreSQL, MySQL, MariaDB) commits `ivan@middle.com` just before `lockUser` → the notice goes to `ivan@oldco.com`, the audit says `from: ivan@oldco.com`, and `ivan@middle.com` is never told. Fix: after `lockUser`, re-read the address in the transaction (`repo.currentEmail(userId)`, as `confirmEmailChange` does at email-change.ts:315–316) and use it for `previous`, the same-email check, the notice and `endResetFlows`. Erasure between the two reads (P15) writes a real address onto an erased row in the probe, but in practice `eraseUser` takes `lockRoots`, which serialises it with this action, so that is not a live bug.
2. **"Without working email" ignores a failed last test.** P10: when the setup is saved but its last test failed, the audit row says `notices:"sent"`. The spec (Scope, "Without working email": "189 not set up, or its last test failed … the audit row says the notices couldn't be sent") and task 3's `mailWorking` (`mail.sending && mail.working`) both count this as not working. Read `mailReadiness` before the transaction, as the block list is.
3. **The audit loses which notice went.** P11: the old address is told, the confirmation is capped, and the audit says `"not_sent"`. Record each notice (for example `notices: { old: "sent", new: "not_sent" }`). The notice to the old address is the one that matters for a takeover.

### Notes for the implementer

- Test gaps. A mutation survives the task's tests in each case:
  - removing `lockAndRecheckActor` (a demoted or disabled root);
  - counting the reason in bytes;
  - removing `endCodesFor`.

  Probes P1, P2, P4 and P13 cover them and can move into the test file.
- Small items:
  - A missing reason throws `TypeError`, not `EmailChangeReasonError`. Server actions take any payload, so use `typeof input.reason === "string"`.
  - A zero-width-only reason is accepted.
  - A damaged block list says "newco.com is on the block list."
- Spec ambiguity, not counted against the task: Scope says root's change refuses only SCIM-managed accounts, but acceptance criterion 4 says "SCIM-managed and company-provider accounts are refused … on Account and on root's page". The code refuses only SCIM (user-admin.ts:513). The owner may want the criterion reworded.
- Observation: the change writes `setEmail(…, verified=false)`, which leaves `email_verified` as it was, so an unproven address keeps an earlier `true`. The spec doesn't say what it should be.
- Could be a check: none of these is a lint or `docs:check` item. 2 and 3 would be caught by a db test with a failing `mail_last_status`, and by one with the cap reached on one address.

### Probes

`/private/tmp/claude-501/s/179614107834/scratchpad/197-t4-adv/witness-t4-probe.db.test.ts` (P1–P18). It imports relative paths, so copy it into a scratch copy at `apps/web/src/server/domains/identity/actions/` and run, from that copy's `apps/web`:

`TEST_DATABASE_URL=<url from scripts/test-db.mjs, or unset for SQLite> node <repo>/node_modules/vitest/vitest.mjs run --project db src/server/domains/identity/actions/witness-t4-probe.db.test.ts --silent=false`

A fixed run shows:
- P14 on the servers: the notice to `ivan@middle.com` and `"from":"ivan@middle.com"`.
- P10: `audit not_sent`.
- P11: per-notice metadata with the old notice marked sent.

### Re-check of rows 2, 4, 11–14

Witnessed: 2026-12-04 23:30 UTC, by a fresh agent (adversarial). Commit: 232463c7. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | A demoted or disabled root is refused, even with a stale actor object | no | confirmed | Probes P1 and P2 pass on SQLite, PostgreSQL, MySQL and MariaDB; the test "refuses a root demoted or disabled meanwhile" passes. `lockAndRecheckActor` runs first in the transaction |
| 4 | The reason is counted in characters (500); a missing or invisible-only reason is refused | no | confirmed | Probes P4–P6 on all four: a zero-width space, NBSP, CRLF only or `undefined` → `EmailChangeReasonError`. Mutation: `reason === ""` in place of the invisible-character check → "counts the reason in characters, and refuses one that's missing or invisible" fails |
| 11 | The notice goes to the address read under the row lock, and the audited `from` is that address | no | confirmed | P14 (another connection commits `ivan@middle.com` just before `lockUser`) on PostgreSQL, MySQL and MariaDB → `previous` and audit `from` `ivan@middle.com`, `email_changed->ivan@middle.com`. Mutation: reading `target.email` from before the lock → "tells the address the account has when the row is held…" fails. Erasure between the reads (P15) → `UserErasedError`, nothing changed |
| 12 | Without working email (not set up, or its last test failed) the change happens and the audit says neither notice was sent | no | confirmed | P10 (last status failing) → `oldNotice:"not_sent", newNotice:"not_sent"`; P11 (working, cap hit on the new address) → `"sent"`, `"not_sent"`. Mutation: `mailWorking = true` → "says nobody was told when email's last test failed" fails |
| 13 | The audit records each address's email on its own, for root's change and the person's own | no | confirmed | `user-admin.ts` and `services/email-change.ts` write `oldNotice` and `newNotice`; P11 shows them differing. Mutation: `newNotice = told && confirmed` → "records each address's email on its own…" fails. `summary.ts` and en, pt, fr `admin.json` read both; `src/features/admin-audit` passes (96 tests) |
| 14 | The reset codes sent to the old address and the open change's code end | no | confirmed | P13 on all four → no unconsumed `email_codes` after root's change; the test "ends the open change's code and the reset codes sent to the old address" passes |

**Overall:** met: the race, the failed-last-test audit and the per-address notices are fixed, each with a test that fails when the fix is undone. No new bugs.

Probes: `/private/tmp/claude-501/s/179614107834/scratchpad/197-t4-adv/witness-t4-re.db.test.ts` (18, passing on all four databases).

## Task 7 — Erasure rewrites every earlier address

Witnessed: 2026-12-04 18:47 EST, by a fresh agent (adversarial). Commit: 961b3c91. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Erasing an account that changed its email twice leaves no earlier address in its `user.created`, `user.email_changed` and `auth.sign_in_failed` events, on SQLite, PostgreSQL, MySQL and MariaDB | no | confirmed | `vitest run --project db erase-user.db.test.ts -t 197` with SQLite, PG :54315, MySQL :53384, MariaDB :53311 → `2 passed` on each. Mutation: earlier-address loop replaced with `[]` → `expected … not to contain 'ana@mid.com'`, 2 failed |
| 2 | The earlier addresses come from the account's `user.email_changed` events (`from`), for root's change and the person's own | no | confirmed | `kysely-erase-repository.ts` `earlierEmails` reads `metadata.from` of every `user.email_changed` targeting the user, whatever `by` is. `user-admin.ts:552` records `{ by: "root", from: previous, to }`, `email-change.ts:359-362` records `{ by: "self", from: old, to }`. I checked the self path by reading the code only and didn't run it |
| 3 | An earlier address now owned by another account stays in that account's later events | no | confirmed | Shipped test: Bob's `user.created` and `auth.sign_in_failed` keep `ana@old.com` on all 4 databases. Mutation: `until` filter removed → `expected 'deleted-user-…' to be 'ana@old.com'`, 2 failed |
| 4 | Only this account's events are rewritten: an earlier address that was **another account's before** this one had it stays in that account's earlier events (spec: "the next owner's events keep their address"; 103: the person's email becomes the pseudonym) | no | not met | Probe P1 (Bob `x@shared.com` → `bob@new.com`, then Ana `ana@a.com` → `x@shared.com` → `ana@z.com`, erase Ana) → Bob's `user.created.email`, his `user.email_changed.from` and his `auth.sign_in_failed.email` all become `deleted-user-<Ana>@ronne.invalid`, on SQLite, PG, MySQL and MariaDB. `until` gives only an upper bound, with no lower bound for when the address joined the account. P1b: the same happens with a current address that was Bob's before (the current address is rewritten with no bound, "as today"; 197 is what makes it reachable) |
| 5 | Each earlier address is rewritten only up to the change that moved it off the account; an address that left and came back is handled; LIKE wildcards and lookalikes don't over-match | no | confirmed | P2 (`an_a@old.com` → `ana@mid.com` → `an_a@old.com` → `ana@new.com`, with another user `anxa@old.com`) → neither earlier address is left, and `anxa@old.com`'s `user.created` is kept, on SQLite and PG |
| 6 | A rewrite stopped halfway resumes, by Retry and by the retention job (crash in the current address, in each earlier one, and between them), on the after-commit path | no | partly | P4 (8 cases: crash at current, earlier-first, between (`earlierEmails` throws), earlier-second × Retry/job, `rewriteBatch: 1`, `rewriteAfterCommit: true`) → all pass on all 4 databases, with no address left. **But** P5: another event naming the earlier address in the **same millisecond** as the leaving `user.email_changed`, with a later id. Crash right after the page that rewrote the leaving event → on Retry, `earlierEmails` no longer finds the address (its `from` is the pseudonym now), so the same-ms event keeps `ana@old.com`. Fails on all 4 databases. The code's comment "the event that moved it off the account is the last one read" isn't true when two events share a `created_at` |
| 7 | The rewrite runs in the transaction on SQLite and PostgreSQL and after the commit on MySQL and MariaDB | no | confirmed | `erase-user.ts`: in-transaction `await rewrite(deps, repo, row)` before `finish`. Otherwise `rewrite(deps, deps.repo, erasure)` after the commit. The shipped test and P1–P4 pass through `adminEraseUser` (the dialect's default) on each server |
| 8 | 103's progress (`eventsRewritten` on the `user_erasures` row) stays right with several addresses | no | partly | P3 (old → mid → new, one failed sign-in each, erase) → `user.erased.eventsRewritten = 8`, but only 6 distinct rows changed, on all 4 databases. A `user.email_changed` row is counted once per address it holds (current pass for `to`, earlier pass for `from`). 103's `eventsRewritten` is a count of events. No shipped test checks the count with earlier addresses |
| 9 | The shipped tests cover the claims | no | partly | They cover rows 1, 3 and 6's single crash via Retry. They don't cover the retention job resume, the person's own change, `eventsRewritten`, or an address that was someone else's earlier (row 4) |

**Overall:** not met: every earlier address is rewritten, and a later owner keeps theirs. But an earlier (or current) address that belonged to another account *before* this one had it is rewritten in that other account's events. `eventsRewritten` double-counts events. A crash can lose a same-millisecond event.

### Bugs found

1. **Another account's earlier events get the erased account's pseudonym** (correctness and privacy; rows 4 and 1b).
   - Input: create Bob with `x@shared.com`, change Bob to `bob@new.com`, create Ana, change Ana to `x@shared.com`, then to `ana@z.com`, and erase Ana.
   - Result: Bob's `user.created {email}`, `user.email_changed {from}` and `auth.sign_in_failed {email}` all read `deleted-user-<Ana>@ronne.invalid`.
   - Cause: `kysely-audit-rewrite.ts` has `until` but no lower bound. It needs the moment the address joined the account (the `user.email_changed` whose `to` is it, or `user.created`), and it should probably cover each stay separately, because an address can leave, be someone else's, and come back. The current address has the same problem (P1b: Ana changed to `x@shared.com` and erased with it).
2. **`eventsRewritten` counts row rewrites, not events** (row 8).
   - Input: old → mid → new with one failed sign-in at each address, then erase.
   - Result: `eventsRewritten: 8` for 6 events changed. Each `user.email_changed` row is counted by two passes.
3. **A same-millisecond event can be lost on resume** (row 6; low likelihood).
   - Input: an `auth.sign_in_failed {email: earlier}` with the same `created_at` as the leaving `user.email_changed` and a higher id; `rewriteBatch: 1`; crash once the leaving event is rewritten; Retry.
   - Result: that event keeps the earlier address.
   - Possible fixes: keep per-address progress on the `user_erasures` row, as the task says ("103's progress kept per address"), instead of re-deriving it from events the rewrite itself changes; or rewrite the leaving event last on purpose.

### Notes

- PostgreSQL's `LIKE` is case-sensitive. On PG, an untargeted event holding `Ana@Mid.com` (mixed case) isn't found (P2's extra assertion: fails on PG, passes on SQLite). This was already true of the current address under 103, and the producers I read lowercase the address (`session.ts:90` `typedEmail`), so it's theoretical. I'm mentioning it, not counting it as a finding of this task.
- Outside the audit log: the code mail to a pending change's new address is queued with `owner: null`, so `user_id` is null (`notices.ts:125`). `deleteMail(userId)` doesn't remove it, and it stays until its expiry purge. That's the retention task's concern, noted here only.
- Rows 4 and 8 could become tests: an "address held by someone else before" case and an `eventsRewritten` equality in `erase-user.db.test.ts` (the probes below are already written as tests).

### Probes

- File: `/private/tmp/claude-501/s/179614107834/scratchpad/probes/witness-197.db.test.ts`. It holds P1, P1b, P2 (with the mixed-case assertion), P3, P4 (8 cases) and P5.
- To run it, copy it to `apps/web/src/server/domains/identity/services/`, then from `apps/web` run `TEST_DATABASE_URL=<url> node <repo>/node_modules/vitest/vitest.mjs run --project db src/server/domains/identity/services/witness-197.db.test.ts`.
- What I saw at 961b3c91: 4 failed (P1, P1b, P3, P5) and 9 passed on each of the 4 databases, plus P2's mixed-case assertion failing on PG.
- A fixed run should show P1, P1b, P3 and P5 passing. P2's mixed-case assertion is optional (pre-existing).
- I removed the scratch worktree and started no processes.

### Re-check of rows 1, 3–6, 8 and 9

Witnessed: 2026-12-04 19:30 EST, by a fresh agent (adversarial). Commit: e8b79c08. Machine: macOS (Darwin 27.2.0), Node as in `.nvmrc`.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The rewrite changes every address the account had, in the events of its own time on the account; an event about the account loses all of them | no | confirmed | P8: `old`→`mid`→`old` stays → her sign-in events in each stay rewritten; `user.created` and her own `user.email_changed` lose all addresses. P3: three addresses → `eventsRewritten` 6 = 6 distinct rows changed (SQLite, no crash) |
| 3 | The first address, with no change at all, starts when another account last released it, else open | no | confirmed | P7: Ana created with `x@shared.com` after Bob moved off it → Bob's earlier failed sign-in and `user.created` keep it; Ana's later failure rewritten. P1, P1b agree |
| 4 | An address another account had before or after this one stays in that account's events, the current address too | no | confirmed | P6: Bob's events before Ana (a failed sign-in, a `user.updated` about Bob) keep `x@shared.com`; Carl's failure after Ana left keeps it; Ana's event in her stay rewritten. P8: an event naming `old` while she held `mid` keeps `old` |
| 5 | An address that left and came back is rewritten only in its own stays | no | confirmed | P8, as row 4 |
| 6 | Events at a stay's exact boundary and in the same millisecond aren't lost on resume | no | confirmed | P6: an event at exactly Ana's arrival keeps the address (`after` is exclusive). P9: stops at every page of the main walk (1–9) resume cleanly. A stop in the own-events walk: row 8 |
| 8 | Each event is rewritten and counted once, after a stop and resume too | no | not met | P9 (SQLite, after-commit, batch 1), stops at pages 10–12 (the account's own `user.email_changed` walk), resumed by Retry or the retention job → `eventsRewritten` 18, 21, 22 for 12 rows changed, and `x@shared.com` or `ana@old.com` left in her own events. Cause: `addressStays` compared lowercased values with `erasedEmail(userId)`, which holds the id's capitals, so a rewritten pseudonym counted as an address. Mutation: `.toLowerCase()` there → all 24 after-commit P9 cases pass on SQLite, PostgreSQL, MySQL and MariaDB |
| 9 | Tests cover the claims; 103's erasure tests still pass | no | partly | `erase-user.db.test.ts`, 20 of 20 on each database; none stops in the own-events walk, so they pass with the bug present |

**Overall:** not met: rows 1 and 3–6 hold, the earlier failures included; a stop in the account's own email changes inflates the count and can leave an address (row 8).

Probes: `/private/tmp/claude-501/s/179614107834/scratchpad/probes/witness-197-recheck.db.test.ts`.

### Re-check of rows 8 and 9

Witnessed: 2026-12-04 19:08 EST, by a probe re-run. Commit: e8b79c08 plus the fix (the commit that ticks task 7). Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | Each event is rewritten and counted once, after a stop and resume too | no | confirmed | `addressStays` lowercases the pseudonym (the witness's mutation). The new test "resumes a rewrite stopped after page %i, counting each event once" stops after each of the six pages that change rows (5 and 6 are the account's own email changes), resumes by Retry, and checks no address is left and `eventsRewritten` equals the rows changed → 26 of 26 in `erase-user.db.test.ts` on SQLite, PostgreSQL, MySQL and MariaDB. Without the fix, pages 5 and 6 fail |
| 9 | Tests cover the claims | no | confirmed | As row 8; the retention job's resume is "finishes a stopped rewrite from the retention job too" |

**Overall:** met.

