# 205 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 3 — `search_state` and the lease

Witnessed: 2026-12-03 21:03 EST, by a fresh agent (adversarial). Commit: 72962b8e. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db tests pass on SQLite, PostgreSQL, MySQL and MariaDB | no | confirmed | `kysely-search-state-repository.db.test.ts` → 9 passed on each of the 4 databases |
| 2 | Migration 0054 creates `search_state` with the spec's columns and one row (`id` = 1, `builtin`), and migrating again does nothing | no | confirmed | 9 columns in `0054_search_state.ts`; probe `probe-0054.db.test.ts` (`migrateToLatest` twice) → exactly `[{id:1}]` on 4 databases |
| 3 | The migration survives a rerun of its `up()` | no | partly | Probe: `up()` on a migrated database → duplicate key on all 4 databases; the insert has no guard (`0019_workspaces.ts` has one). Matters when MySQL stops after its DDL, which commits at once, before the migration is recorded |
| 4 | The new column keeps restore's rule: every timestamp column, and only those, ends in `_at` | no | not met | `pnpm test:db:postgres src/server/backup/restore.db.test.ts -t "keeps the naming"` → `search_state.lease_until (timestamp with time zone): expected false to be true`; the same on MySQL and MariaDB (`datetime(3)`) |
| 5 | One holder takes the lease, renews it before it passes, and records what it indexed | no | confirmed | The test passes on 4 databases; probe at millisecond precision (start `…:00.999`, MySQL `datetime(3)`) → the expiry reads back exactly +30,000 ms; at +29,999 ms another holder is refused |
| 6 | Two processes taking it at once: exactly one wins, through separate connections | no | confirmed | Probes with 8 separate pools × 30 rounds, and 8 racers for an expired lease × 20 → one winner each round on PostgreSQL, MySQL and MariaDB; SQLite, 6 `tsx` processes on one file × 5 rounds → one winner, no errors. Mutation without `forUpdate` → the race test fails on PostgreSQL and MySQL, and the probe gets 8 winners of 8 |
| 7 | A holder that stops: another takes over once the lease passes, not before, from the recorded revision | no | confirmed | The tests pass on 4 databases; mutation `until <= now` → `until < now` → the boundary test fails |
| 8 | A holder that lost the lease can't record, renew or release | no | partly | Recording and renewing refused on 4 databases, also when recording at the moment of the takeover (2 pools × 30). But `releaseLease("A")` while `"a"` holds frees it on MySQL and MariaDB: compared in SQL, whose default collation ignores case and trailing spaces |
| 9 | Recording an error doesn't need the lease and keeps the kind only, cut to 32 characters | no | confirmed | `kysely-search-state-repository.ts`; the test passes on 4 databases |

**Overall:** not met: the lease holds under real concurrency on all four databases and a holder that lost it can't record, but `lease_until` breaks the `_at` rule restore depends on (4), `releaseLease` compares the holder in SQL (8), and 0054's insert has no guard (3).

### Re-check after the fixes

Witnessed: 2026-12-03 21:20 EST, by a probe re-run. Commit: 77516fb4, with the fixes below (committed with this record). Machine: macOS 27.2.1, Node 26.13.1.

The fixes: `lease_until` renamed `lease_expires_at` (as 105's `lock_expires_at`); `releaseLease` compares the holder on the locked row, in a write transaction; 0054 skips its insert when row 1 exists; tests for both (`kysely-search-state-repository.db.test.ts`, `0054_search_state.db.test.ts`). The dev database's 0054 was undone and applied again.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 3 | The migration survives a rerun of its `up()` | yes | confirmed | `probe-0054.db.test.ts` and `0054_search_state.db.test.ts` → pass on PostgreSQL, MySQL and MariaDB, and SQLite (one row) |
| 4 | Restore's `_at` rule holds | yes | confirmed | `src/server/backup/` with the lease and migration tests → 49 passed, 1 skipped on PostgreSQL, MySQL and MariaDB; 76 passed, 2 skipped on SQLite |
| 8 | Only the holder releases the lease, compared exactly | yes | confirmed | `probe-205.db.test.ts` → 7 passed on PostgreSQL, MySQL and MariaDB; `hostile.log`: `[mysql] after releaseLease("A") holder = a` |

**Overall:** met. A holder name past 64 characters is refused on PostgreSQL and MySQL and stored whole on SQLite: holder ids are made in task 5, which keeps them short.

## Task 4 — The settings, the credentials and the address checks

Witnessed: 2026-12-03 22:18 EST, by a fresh agent (adversarial). Commit: 77516fb4. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The credentials never appear in what the page gets, the action's answer, the audit or the stored rows; refused saves don't echo them | no | confirmed | The test passes; probe P3 (a key ending in a newline, a NUL in the password, an object as the key, an array as the username) → only fixed messages, `leak? false` across errors, audit rows and `instance_settings` |
| 2 | Nothing the tab shows from the environment leaks a secret | no | partly | Probe P1, `RONNE_SEARCH_URL=https://admin:ENVPW@search.example.com:9200` → `searchEngineSettings` returns that address whole: the password would reach the browser (refused before connecting, but shown) |
| 3 | The credentials are absent from the logs, tested | no | partly | No logger or `console` call in the new files (grep); `rotate-secret` logs counts. No test captures the logs, which the *Done when* asks for |
| 4 | Encrypted at rest (AES-256-GCM), bound to the setting, opening only for the engine and origin typed for | no | confirmed | The test passes; mutation dropping the origin comparison → 2 tests fail; probe P4: credentials for A don't open for B after Built-in and a new address, or with an environment address on another origin; `:443` spelled out still opens them |
| 5 | Sealed with "this feature's own `info` string" (SPEC) | no | partly | `instance-secrets.ts` uses 136's shared `info`, kept apart by the setting's key as associated data, as 136's key: sound, but the SPEC's words don't match |
| 6 | Removed when the engine or origin changes, kept for Built-in, audited `set`, `replaced`, `removed` | no | confirmed | The 3 tests pass; a concurrent save could leave credentials sealed for another origin, which don't open there (4), so are never sent |
| 7 | Every refused address kind refused on save, writing nothing | no | confirmed | 17 refusals pass; mutation allowing all → 2 tests fail; probe P6 refused `0x7f.1`, `2130706433`, `127.1`, `%31%32%37.0.0.1`, `[::ffff:7f00:1]`, `[64:ff9b::a00:1]`, `[2002:a00:1::]`, `[fe80::1%25eth0]`, `LOCALHOST.`, full-width `.localhost`, `search.example.com.@127.0.0.1`, `search.example.com%2f@x` |
| 8 | Refused again before connecting, after a DNS change too, with only the checked addresses returned | no | confirmed | The test passes: saved while public, refused once the name points to `10.9.9.9`; allowed → `addresses: ["93.184.215.14"]` |
| 9 | An address has no query or fragment and is stored normalised | no | partly | `?x=1` and `#x` refused; probe P2: `https://search.example.com/?`, `/#` and `/x?#` accepted and stored with the `?` or `#` (`new URL` reports them empty) |
| 10 | `RONNE_SEARCH_HTTP_HOSTS` and `RONNE_SEARCH_URL`'s host pass; others don't; a host dropped from the list is refused before connecting | no | confirmed | The test passes; with `RONNE_SEARCH_URL` set root can't type an address, so its host can't serve another |
| 11 | The environment wins part by part, root can't override it, an unknown engine falls back to Built-in, the tab says `environment` | no | confirmed | 3 tests pass; mutation `credentialsFixed = false` → 1 fails; probe P5: root's `solr`, key and removal ignored, `ENVKEY` kept |
| 12 | Saving and showing are root's only | no | confirmed | `settings.manage` is root's; mutation removing `requirePermission` → 1 test fails |
| 13 | `rotate-secret` re-encrypts the credentials | no | confirmed | The test passes; mutation skipping them → it fails |
| 14 | `settings.search` keeps the engine, host:port, index and `credentialsChange`, in three languages | no | partly | Mutation (the whole URL as the host) → the test fails; 480 audit and i18n tests pass; but an index root names `default` reads "the index to the default" (read, not run) |
| 15 | The tests pass on PostgreSQL, MySQL and MariaDB | no | confirmed | `search-engine-setup.db.test.ts` → 16 passed on each, and on SQLite |

**Overall:** not met: credentials, their binding, the address checks, the environment's priority, root-only access and `rotate-secret` hold, but an address in `RONNE_SEARCH_URL` with a password reaches the page (2, security), an empty `?` or `#` is stored (9), no test covers the logs (3), the SPEC's `info` wording is wrong (5), and an index named `default` reads as the default (14).

The fixes, in the commit after 77516fb4: the shown address loses any username and password (null when it isn't a URL); `checkSearchAddress` refuses `?` and `#` in the text before parsing; a test captures stdout, stderr and `console` through saves, a refusal, an open and a rotation; SPEC says 136's `info` with the setting's key as associated data; the audit's index part tells the default apart by its own value. A security finding: a fresh adversarial pass re-checks them.

### Fresh pass after the fixes

Witnessed: 2026-12-03 22:27 EST, by a fresh agent (adversarial). Commit: 84005ae9. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Stored credentials never reach the page, the answer, the audit or the rows; refusals don't echo them | no | confirmed | `search-engine-setup.db.test.ts` → 18 passed; P5: root's key for an environment address → `shown` says `apiKey`, no key |
| 2 | Nothing the tab gets from the environment leaks a secret | no | not met | P1: `RONNE_SEARCH_URL=admin:ENVPW@search.example.com:9200` (no scheme) → shown whole (`admin:` parses as a scheme); `opensearch:ENVPW@…`, `?api_key=ENVPW` and `#ENVPW` shown too; `user:pw@` with a scheme is removed |
| 3 | Credentials absent from the logs, tested | no | confirmed | Mutation logging the credentials in `setSearchEngine` → the logs test fails |
| 4 | Encrypted at rest, opening only for the engine and origin typed for | no | confirmed | P5: a key typed for the environment's address opens there; moved to `search2.example.com` → null, shown `unreadable` |
| 5 | SPEC's encryption wording matches the code | no | confirmed | SPEC: 136's `info`, the key bound as associated data; `instance-secrets.ts` does so |
| 6 | Every refused address kind refused on save, nothing written | no | confirmed | 20 refusals pass; P3 refused a name answering a public and `::ffff:169.254.169.254`, `::127.0.0.1` from DNS, NAT64, `[::127.0.0.1]`, `127。0。0。1`, `https://0`, `0x7f000001`, `[::ffff:0:a9fe:a9fe]`, Teredo, `100.64.0.1`, `[::]`, `255.255.255.255`, a NUL, a tab before `@10.0.0.1` |
| 7 | An address saved passes again before connecting unless DNS or the list changed | no | partly | P2: 1,027 characters typed (`é` × 1,000) saved as a 6,027-character `href`, which `checkSearchAddress` then refuses (2,048) before every connection |
| 8 | An empty or present `?` or `#` is refused | no | confirmed | Mutation dropping the text test → 2 fail; `%3F`, `%23` stay in the path |
| 9 | Stored normalised | no | confirmed | Case and punycode normalised; a trailing dot kept, as 136's endpoint |
| 10 | The operator's hosts pass, others don't, a dropped host is refused before connecting | no | confirmed | The tests pass |
| 11 | The environment wins part by part and shows as such | no | confirmed | 4 tests pass; P5 `urlFrom: environment`, `credentialsFrom: settings` |
| 12 | Root's only | no | confirmed | The test passes |
| 13 | `rotate-secret` re-encrypts | no | confirmed | Mutation skipping the key → the test fails |
| 14 | The audit records what changed, never credentials or the full address, in three languages | no | partly | 55 audit tests pass, the index wording fixed; P4: a change of path only records `from` equal to `to`, read as "nothing" |
| 15 | PostgreSQL, MySQL, MariaDB | no | confirmed | 23 passed on each, and on SQLite |

**Overall:** not met: a scheme-less `RONNE_SEARCH_URL` holding a password, or one with a query or fragment, reaches the tab (2, security); a non-ASCII path stored past the limit can never be connected to (7); a path-only change is audited as nothing (14).

The fixes, in the commit after 84005ae9: the tab shows only an `http://` or `https://` address with no `?` or `#` and no username or password, nothing otherwise; `checkSearchAddress` holds the normalised address to 2,048 characters too, so it is refused on save; a path-only change is audited with `pathChanged` and reads "the address's path". A security finding again: another fresh adversarial pass.

### Third pass after the fixes

Witnessed: 2026-12-03 22:35 EST, by a fresh agent (adversarial). Commit: 25cee6c3. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Stored credentials never reach the page, the answer, the audit or the rows; refusals don't echo them | no | confirmed | P2: 10 hostile saves (a NUL in a key, a key for Solr, a password in the URL, a key in a query, `a:SECRET` as username, U+2028, a bad index with a key, an unknown engine with a key) → no leak in answers, errors, audit, rows or what's shown |
| 2 | Nothing the tab gets from the environment leaks a secret (the address in every spelling, the index, the engine) | no | not met | P1: `https://elastic:/ENVPW@search.example.com` → shown `https://elastic/ENVPW@search.example.com`; `https://elastic:12345/ENVPW@…`, `https://adm/ENVPW:x@…`, `https://elastic:65535\ENVPW@…` too: the URL parser ends the authority at an unencoded `/` or `\`, so the password becomes the path. Scheme-less, upper case, `%40`, `?`, `#` handled |
| 3 | Credentials absent from the logs, tested | no | confirmed | The logs test spies on stdout, stderr and `console` |
| 4 | Every refused address kind refused on save | no | confirmed | 20 refusals pass; P2 also refused `https://ⓛocalhost`, `0177.0.0.1`, `search.example.com:443@10.0.0.1`, `[::ffff:a00:1]`, `①⓪.0.0.1`, `https:\\10.0.0.1`, full-width `＃` and `？`, `\u0085` and CRLF before `?` |
| 5 | Refused again before connecting, only the checked addresses returned | no | confirmed | The tests pass; P2: the same verdict on save and on check for 17 inputs |
| 6 | Query, fragment and the 2,048 limit hold on the normalised address | no | confirmed | Mutations dropping either → a test fails |
| 7 | The operator's hosts pass, others don't, a dropped host is refused before connecting | no | confirmed | The tests pass |
| 8 | The environment wins part by part, shown read-only | no | confirmed | P1: every `*From` `environment`, credentials `basic`, no username |
| 9 | Root's only | no | confirmed | P2: a moderator and no user → `ForbiddenError` |
| 10 | `rotate-secret` re-encrypts | no | confirmed | Mutation skipping the key → the test fails |
| 11 | The audit keeps engine, host:port, index, `credentialsChange`, `pathChanged`, never credentials or the path, in three languages | no | confirmed | P2's rows; mutation dropping `pathChanged` → the test fails |
| 12 | SQLite, PostgreSQL, MySQL, MariaDB | no | confirmed | 22 passed on each server; 783 on SQLite |

**Overall:** not met: a `RONNE_SEARCH_URL` whose password holds an unencoded `/` or `\` still shows part of it (2, security). Remarks, not findings: a path or `;` text (`/%3Fapi_key=…`, `/x;api_key=…`) is shown; `:0` can be saved.

The fixes, in the commit after 25cee6c3: the tab shows an address only when its text has no `?`, `#`, `@` or `\`, it parses as `http://` or `https://` with no username or password, and its normalised form has plain characters only (letters, digits, `._~-:/` and IPv6's brackets), so the remarks' addresses show nothing too; and, found while re-running P1, an invalid `RONNE_SEARCH_INDEX` (`idx:ENVPW`, `../_all`) was shown and would have been used: it is ignored, as an invalid engine is, with `invalidEnvironmentIndex` for the tab. P1 re-run on the fix: 21 lines, no `LEAK`.

### Fourth pass after the fixes

Witnessed: 2026-12-04 00:32 EST, by a fresh agent (adversarial). Commit: 63802105. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | No secret from `RONNE_SEARCH_URL` reaches the tab's props (`shown`), in any spelling | no | confirmed | Probe: 18 environment addresses (`https://u:S@h`, `https://S@h`, `https://u:/S@h`, `https:u:S@h`, upper case, `?k=S`, `#S`, `;k=S`, `%3Fk=S`, `u:S%40@h`, `h\u:S@x`, no scheme, padded, a tab, full-width `＠`, `%2540`, `:S` as the port) → `shown.url` null for each; only a plain path is shown, as the spec allows. Mutation `url: shownAddress(url)` → `url` → the test fails |
| 2 | The save's confirmation `host` never holds the environment's address secret or a stored one | no | confirmed | `actions.ts` takes the environment's address from `shown.url`, already cleaned; `hostOf` on every row-1 address → `""` or a bare host; a typed `u:S@` → the host only |
| 3 | Stored credentials never reach the page, an action's answer (save, Status, Test connection, errors), the audit or the stored rows | no | confirmed | `search-engine-setup.db.test.ts` → 21 passed; `SearchTab.tsx` passes only `shown`, `status`, the engine and `answering`; failures carry only a `kind` from `SEARCH_FAILURES`; `SettingsError` messages are fixed text |
| 4 | Credentials and environment secrets are absent from the logs, tested | no | confirmed | The logs test spies on stdout, stderr and `console`; the search logs write the engine and the failure kind only |
| 5 | Every refused address kind is refused on save, and nothing is written | no | confirmed | 20 refusals pass; probe: 30 more inputs refused on save and by `checkSearchAddress`, none accepted (`0x7f000001`, `127.1`, `[::127.0.0.1]`, NAT64, 6to4, `LOCALHOST.`, `0177.0.0.1`, `%31%32%37.0.0.1`, `[fe80::1%25en0]`, DNS answering `169.254.169.254`, `::ffff:127.0.0.1`, `100.64.1.1`, `fd12::1`, …); mutation dropping the `?#` check → 2 tests fail |
| 6 | Each refused kind is refused again before connecting, tested | no | partly | The tests call `checkSearchAddress` directly, never the connect path; mutation replacing the re-check in `chosenOf().connect` with `{ url: new URL(setup.url), addresses: null }` → all 841 tests in the search, settings, admin-settings and operations folders still pass (`SEARCH_CONNECTORS` is empty, so `no_connector` is thrown first) |
| 7 | An address saved passes the same check again before connecting | no | confirmed | Probe: `SEARCH.example.com:443/a/../b`, `search.example.com./x`, `/%2e%2e/` stored as `href`, and the stored `href` accepted again unchanged |
| 8 | `RONNE_SEARCH_HTTP_HOSTS` and `RONNE_SEARCH_URL`'s host pass as listed; others don't | no | confirmed | The tests pass; root can't type an address while the environment sets one, so its host can't serve anything else |
| 9 | The environment wins part by part, and root's save can't override any part | no | confirmed | Probe: the environment's engine, address, index and credentials kept against root's save of every part and `removeCredentials` → `{ changed: false }`; mutations making `urlFixed`, `indexFixed` or `credentialsFixed` false → 1 test fails each |
| 10 | The environment is shown read-only, never its secrets | no | confirmed | Probe: `RONNE_SEARCH_USERNAME`, `RONNE_SEARCH_PASSWORD` → `credentials: "basic"`, `credentialsFrom: "environment"`, no username or password |
| 11 | `settings.search` keeps only the engine, host:port, the index and `credentialsChange` | no | confirmed | Probe: a save with every secret holding S → audit rows hold no S; mutation putting the full address in `host` → 2 tests fail |
| 12 | `rotate-secret` re-encrypts the credentials, on SQLite, PostgreSQL 15, MySQL 8.4 and MariaDB 10.11 | no | confirmed | Mutation skipping `search_credentials_enc` → the rotate test fails; `search-engine-setup.db.test.ts` → 21 passed on each server and on SQLite |

**Overall:** not met: no environment or stored secret reaches the props, action answers, audit or logs, the environment wins in every part, and addresses are refused on save and re-checked alike; but no test shows the connect path checking the address again, and removing that check fails nothing (6). Remarks, not findings: an address the save will refuse is asked to be confirmed first; the System page's probe parses an environment address with `new URL()` before checking it, so it accepts a `\` or whitespace the connector refuses (it still reaches only the operator's allowed host, with no credentials).

The fixes, in the commit after 63802105: the connect path is `chosenEngine` in `search/services/chosen-engine.ts`, its connectors and resolver given, and `chosen-engine.test.ts` connects through a fake connector: only the checked addresses reach it, and a name now answering inside, a metadata or a mixed answer, one that no longer resolves, a host dropped from the list, a stored address the save would refuse and no address are each refused as `not_allowed` with the connector never called. The first remark too: the save checks root's typed address before asking to confirm. A test finding: a probe re-run closes it.

### Probe re-run after the fixes

Witnessed: 2026-12-04 00:38 EST, by a probe re-run. Commit: 8e270485. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 6 | Each refused kind is refused again before connecting, tested | no | confirmed | The witness's mutation (the re-check in `chosenEngine().connect` replaced by `{ url: new URL(setup.url), addresses: null }`), then `vitest run` over the search, settings, admin-settings and operations folders → 7 failed, 837 passed (`chosen-engine.test.ts`); restored → 844 passed |

**Overall:** met.

## Task 5 — The search engine on the System page

Witnessed: 2026-12-03 22:25 EST, by a fresh agent (adversarial). Commit: f7dba346. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The probe sends no credentials, stored, from the environment or in the address | no | confirmed | `actions/system.ts` gives the probe only the engine, address and allowed hosts; probe P3 → the server saw `user-agent, accept, host, connection`; P1, `http://admin:pw@127.0.0.1:port/` with the host allowed → `not_allowed`, 0 requests; mutation adding `authorization` → the test fails |
| 2 | `checkSearchAddress` runs again before connecting; a failing address is `not_allowed`, never connected to | no | confirmed | P7: `[::ffff:127.0.0.1]`, `[64:ff9b::a9fe:a9fe]`, `0x7f.1`, `2130706433`, a trailing-dot name resolving to 127.0.0.1 → `not_allowed`, 0 requests; mutation skipping the check → the test fails |
| 3 | The request goes to the checked addresses only | no | confirmed | P3: a real request to `rebind.invalid` pinned to `127.0.0.1` → answered by the local server; mutation `addresses: null` → the test fails |
| 4 | No redirect followed; a 3xx is down | no | confirmed | P6: 301 to `169.254.169.254` → `bad_status`, 1 request; removing the 3xx branch leaves the tests green (Node follows none anyway) |
| 5 | OpenSearch and Elasticsearch asked at the root, up with the chosen engine's `version` | no | confirmed | The test saw `/`; mutation accepting any `version` → the test fails; `/es` → `/es/` |
| 6 | Solr asked at `admin/info/system` under its base | no | partly | P2: `/solr`, `/solr/`, `/pre/fix/solr` keep the base; but `…/solr?` and `…/solr#` (which task 4's check let through) are asked at the host's root: `href` keeps the empty `?` or `#` |
| 7 | A 401 or 403 is up | no | confirmed | The test covers both; mutation → it fails; P5: any 401, an nginx page too, as the spec says |
| 8 | Up, slow, refused, a wrong answer; big or slow bodies can't hang it or pass | no | confirmed | `probes/` → 46 passed; P4: 70 kB of OpenSearch JSON → `unexpected_answer` (64 KiB cap); a dripping body → `timeout` at 3001 ms |
| 9 | No body or exception message reaches the page or the log | no | confirmed | `readers/services.ts` logs kind and code; `ServicesPanel.tsx` shows the engine's name and the code's message |
| 10 | Built-in has no row | no | confirmed | `searchOf` → null for `builtin`, no address, or one that isn't a URL; the test passes |
| 11 | The row's name in three languages; 203's table lists it | no | confirmed | `services.name.search` in en, pt, fr with the same `select`; `src/i18n` and `admin-system` → 454 passed; 203's SPEC has the row |

**Overall:** not met: credentials, the re-check, pinning, redirects, 401/403, Built-in and the translations hold; a Solr base with an empty `?` or `#` is asked outside its base (6).

### Re-check after the fixes

Witnessed: 2026-12-03 22:40 EST, by a probe re-run. Commit: 84005ae9, with the fix below (committed with this record). Machine: macOS 27.2.1, Node 26.13.1.

The fix: `targetOf` builds the path from the origin and path alone; and since 84005ae9, `checkSearchAddress` refuses an empty `?` or `#` in the text, so such an address never reaches a request.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 6 | Solr asked at `admin/info/system` under its base | yes | confirmed | `witness205.test.ts` with the fixed `search.ts` and `search-engine-setup.ts` → 7 passed; P2: `…/solr?`, `…/solr#`, `…/solr/?` → `not_allowed`, `asked: []`; `/pre/fix/solr` → asked `/pre/fix/solr/admin/info/system?wt=json`; `search.test.ts` → `targetOf` gives `/solr/admin/info/system` for both, 46 passed |

**Overall:** met.

## Task 6 — The switch, the shared update and the fallback

Witnessed: 2026-12-03 22:47 EST, by a fresh agent (adversarial). Commit: d1fcddb3. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db tests pass on the four databases | no | confirmed | `shared-search.db.test.ts` → 14 passed on SQLite, PostgreSQL 15, MySQL 8.4, MariaDB 10.11 |
| 2 | A switch is built in the background while the current engine answers, then recorded in one step | no | confirmed | The test: Built-in answers (engine asked 0 times), then `search_state` opensearch with a revision and no holder; mutation removing the choice check fails the cancel test |
| 3 | A failed build keeps the current engine, records only the kind, retries after a minute | no | confirmed | The test: `lastErrorKind` `unauthorized`, one try within the minute; the log has `{engine, kind}` only |
| 4 | A cancelled build records nothing | no | confirmed | The choice is checked before each batch and before recording; the mutation fails the test |
| 5 | Switching back to Built-in is at once and leaves the external index | no | confirmed | The test; P9 with the fallback off: `building` (LIKE), then `ready` |
| 6 | A new address is built from nothing | no | confirmed | The key is the index name and a sha256 of engine and address (≤ 113 characters, the column 255); the old index asked 0 times |
| 7 | An erroring engine falls back, warns once a minute, never logs the query | no | confirmed | P7: a connect throwing an address with a password and a query → `search.fallback {reason: "failed"}` only |
| 8 | A slow engine falls back within the time allowed | no | partly | The search is bounded, but connecting (`checkSearchAddress`'s DNS lookup) isn't: P2, a 400 ms connect with a 50 ms limit → 401 ms, no fallback |
| 9 | One fallback per request, the type counts included | no | partly | P8: the catalogue's hits then its type counts → the slow engine asked 2 times (each call builds its own guard) |
| 10 | No unhandled rejection or leaked timer | no | confirmed | P7 with an `unhandledRejection` listener → 0 |
| 11 | `RONNE_SEARCH_BUILTIN_FALLBACK=off` keeps no built-in index | no | partly | Searches drop it (test, P9), but `searchIndexReady` at the start always builds it, dropped at the first search |
| 12 | One writer at a time under the lease | no | confirmed | P4: two processes on one database and one engine → 1 put, no overlap, on the four databases |
| 13 | A lease lost mid-build stops the holder before it records | no | partly | P5 steals it inside `put` → nothing recorded, `lease_lost`, on the four databases; but removing the renewal before each batch leaves every test green |
| 14 | A revision bump during a build records the earlier revision and updates again | no | confirmed | P3: the external revision stayed 4 with the database at 6, then updated |
| 15 | An emptied index refills (every 10 minutes, and first after a start) | no | confirmed | The tests; mutations removing either fail them |
| 16 | A stale or forged index shows nothing the database wouldn't (`searchItems`) | no | confirmed | The test; removing the database filter fails it |
| 17 | The same for the type counts | no | confirmed | P1: a forged id comes back from `matchedIdsByType`, but the catalogue's count query applies the viewer: listed 1, counted 1, on the four databases |
| 18 | An answer's revision matches the index that answered (cursors) | no | partly | P3: the engine failing, the built-in index answers with the external index's revision 4; a cursor then crosses the two rankings |
| 19 | The holder fits `search_state.holder` (64) | no | confirmed | `randomUUID()`, 36 characters |
| 20 | The choice changing between the last check and the record | no | confirmed | A stale record isn't asked (`answersFromExternal` needs the current choice) and the next turn corrects it; remark: the choice is cached 5 s |

**Overall:** not met: the connect isn't under the 2 s (8), a catalogue page waits twice (9), the fallback `off` still builds at the start (11), no test needs the renewal (13), a fallback answer carries the external revision (18). Remarks: the fallback's message named only the built-in search; the 10-minute comparison runs only on instances being searched.

### Re-check after the fixes

Witnessed: 2026-12-03 22:52 EST, by a probe re-run. Commit: d1fcddb3, with the fixes below (committed with this record). Machine: macOS 27.2.1, Node 26.13.1.

The fixes: connecting is inside the time allowed; after a failure, searches skip the engine for 5 s (`SEARCH_SKIP_AFTER_FAILURE_MS`), so a page's hits and type counts wait once; the start runs `keepEverythingCurrent`, which builds the built-in index only when a search would; an answer the fallback gave carries the built-in index's revision, and an external answer its own instance tag, so a cursor never crosses rankings; a test runs a build past 30 s across two batches with another process trying the lease between them; the fallback's message names both fallbacks.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A slow connect falls back within the limit | yes | confirmed | `witness-probe.db.test.ts` P2 → 51 ms with a 50 ms limit, 1 fallback event; the new test "falls back when connecting … is slow too" |
| 9 | One wait per catalogue page | yes | confirmed | P8 → "engine asked 1 times; took 52 ms"; the new test fails with the skip removed |
| 11 | The fallback `off` builds nothing at the start | yes | confirmed | The test: a process started with an external engine answering keeps no built-in index and runs no build |
| 13 | The renewal is needed | yes | confirmed | The new test "renews the lease before each batch" fails with the renewal removed (1 of 18) |
| 18 | The revision is the answering index's | yes | confirmed | P3 → "answer rev 6" (the built-in's) with the engine failing; the new test: the external answer's instance differs |

P1, P4, P5 and P7 still pass. `shared-search.db.test.ts` and `actions/search.db.test.ts` → 19 passed on PostgreSQL, MySQL and MariaDB; the search and log tests → 229 passed on SQLite.

**Overall:** met.

