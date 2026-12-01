# 152 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — Decision

Witnessed: 2026-11-30 16:54 EST, by a fresh agent (blind). Commit: 168ee81a + working-tree diff (read from the working tree; git was blocked in the witness's shell). Machine: macOS (Darwin 27.2.0), Node v24.0.0 (the checks are plain Node scripts).

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | MVP.md §15's "Git export" row points at 152 and 153 | no | confirmed | `grep -n "Git export" docs/MVP/MVP.md` → line 1044, inside `## 15. Decision log` (line 957): "…planned, [152](…), [153](…), building on 078's feeds and `rmk feed build`" |
| 2 | §3.3 says the instance can push the git mirror itself (153) | no | confirmed | `sed -n 262,278p docs/MVP/MVP.md` → lines 272–274, under `#### Native plugin feeds (M11)` in `### 3.3 Platform renderers`: "The instance can also push that tree itself, on every catalogue change, to a git repository root links in Admin › Settings with an encrypted token ([152], [153], planned)" |
| 3 | §3.3 keeps `rmk feed build` (078) for mirrors built outside the instance | no | confirmed | MVP.md:275 → "`rmk feed build` stays for a mirror built outside the instance."; 078 linked in the bullet above (lines 270–271) |
| 4 | `docs/features/README.md` lists 152 in M25 | no | confirmed | `grep -n 152 docs/features/README.md` → line 283: "Git repositories and their credentials \| export-import \| M25 \| specified"; M25-git-export.md:9 the same |
| 5 | The new links resolve | no | confirmed | both linked SPEC.md files exist; `pnpm docs:check` → exit 0, no errors |
| 6 | `pnpm witness:check` passes | no | confirmed | `pnpm witness:check` → exit 0, no errors |

**Overall:** met: §15 and §3.3 link 152 and 153, §3.3 says the instance can push the mirror itself and keeps `rmk feed build` for mirrors built outside it, the index lists 152 in M25, and both checks pass.

## Task 2 — The git client

Witnessed: 2026-11-30 17:01 EST, by a fresh agent (blind). Commit: 366ba143 + uncommitted working tree (git/, net/, compose file, scripts, docs). Machine: macOS (Darwin 27.2), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `isomorphic-git` passes the dependency policy: latest stable, MIT, released before `minimumReleaseAge` | no | confirmed | `npm view isomorphic-git version license time` → latest 1.44.19, MIT, published 2026-11-23T20:41Z: 7 days, past `minimumReleaseAge: 4320` (`pnpm-workspace.yaml:8`). `apps/web/package.json` pins `1.44.19`; `pnpm why` → one version, @ronneai/web only |
| 2 | Every licence in its dependency tree is allowed | no | confirmed | `pnpm licenses list --json` for its tree (21 packages) → MIT, ISC, Apache-2.0 (crc-32, clean-git-ref), MIT AND Zlib (pako), MIT AND BSD-3-Clause (sha.js); no copyleft |
| 3 | `pnpm licenses:check` passes | no | confirmed | "✓ 384 packages checked. All licenses are allowed by the policy.", exit 0 |
| 4 | `pnpm audit --audit-level high` passes | no | confirmed | exit 0; 13 found: 3 low, 10 moderate, none high or critical |
| 5 | `server/git/` has a `GitRemote` interface (list references, shallow clone of one branch, commit, fast-forward push); only `server/git/` imports isomorphic-git | no | confirmed | `git-remote.ts`: listRefs, checkout, commitAll, push. `isomorphic-git-remote.ts:51-60`: `singleBranch: true, depth: 1, noTags: true`; push `force: false`. `grep -rln isomorphic-git apps/web/src packages/*/src` → only `server/git/`. Probe `probe-shallow.git.test.ts`: a 3-commit repository clones with a 1-line `.git/shallow`; commit and push on it work; no token in `.git/config` |
| 6 | Tests list references, clone, commit and push against the local server | no | confirmed | `pnpm test:git` → 6 passed (refs; clone→commit→push→re-clone; new branch in an empty repository; refused non-fast-forward; wrong or no token; not found). Mutation `force: false`→`true` in a scratch copy → the non-fast-forward test fails (Gitea accepts a force push: the rule is the client's) |
| 7 | The client refuses a redirect, and a request, to another origin | no | confirmed | `git-http.ts:131-134`, `:117-118`; `vitest run --project unit src/server/git src/server/domains/scans` → 242 passed. Removing the redirect check → 2 tests fail; removing the request check → "refuses a request to another origin before connecting" fails |
| 8 | The token never goes to another origin; only the client adds it | no | confirmed | `git-http.ts:119-122`: the caller's `authorization` dropped, Basic added after the origin check. Tests assert `other.seen` is `[]` after a cross-origin redirect (HTTP level and through `listRefs`); same-origin redirects keep it (`[basic, basic]`). No `console` or logger calls in `server/git/` or `server/net/` |
| 9 | The client connects only to the checked addresses, through the shared `pinnedLookup`, which the scans probe now imports | no | confirmed | `net/pinned-lookup.ts`, used in `git-http.ts:68` and `provider-probe.ts:3,42`; scans tests pass. Dropping the `lookup` option → "connects to the checked addresses, whatever the name resolves to now" fails |
| 10 | The local git server is a pinned Gitea image (MIT), started like the database servers, recorded in `test-runs.md` and the policy | no | confirmed | `docker/test-git-server.compose.yml`: `docker.gitea.com/gitea:28.4.0-rootless@sha256:15ab7f…`, 127.0.0.1 only; `docker image inspect` → same digest, the running container healthy. `test:git:up`, `test:git:down`, `test:git` in `package.json` and CONTRIBUTING; a `git` Vitest project the `unit` project excludes; `test-runs.md` rows (not Docker Hub, no pulls); a Gitea row in `dependencies.md`. The `database.yml` job only read: it runs on GitHub |

**Overall:** met: isomorphic-git 1.44.19 passes the policy and both checks; the adapter lists references, clones shallow, commits and pushes fast-forward only against Gitea; cross-origin requests and redirects are refused with the token kept home, each with a test that fails without the code that makes it true.

Remarks (not failures): the header filter at `git-http.ts:121` matters only for a capitalised `Authorization` from the caller, which no test sends (isomorphic-git is never given a token); the CI job's first run is on GitHub.

## Task 3 — URL checks, shared

Witnessed: 2026-11-30 17:12 EST, by a fresh agent (blind). Commit: 839887f8 + working tree (the staged move of endpoint.ts and endpoint.test.ts to net/, 13 modified files, untracked net/git-url.test.ts). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | 136's endpoint check moved to `server/net/endpoint.ts`, its logic unchanged | no | confirmed | `git diff -M HEAD --summary` → rename 77%; `diff` against `git show HEAD:…/scans/models/endpoint.ts` → only the header comment and the added `checkGitUrl` (187–216); `checkEndpoint`, `isInternalAddress` and the ranges byte-for-byte the same |
| 2 | 136's endpoint tests pass unchanged | no | confirmed | `git show HEAD:…/scans/models/endpoint.test.ts \| cmp - net/endpoint.test.ts` → identical; vitest on `src/server/net` passes |
| 3 | Every importer of the old path uses the shared module; scans still use it | no | confirmed | no `scans/models/endpoint` in code; skill-scan-job.ts:19, skill-scan-setup.ts:1, settings.ts:3, system-resolver.ts:2 and the mail files import `net/endpoint`; `tsc --noEmit` exit 0; mail-setup.db, skill-scan-setup.db, skill-scan-job.db and config tests → 182 passed |
| 4 | The host list is a parameter: the scanner passes `RONNE_SKILL_SCANNER_HTTP_HOSTS`, git its own | no | confirmed | `checkEndpoint`/`checkGitUrl(value, { allowedHosts, resolve })` endpoint.ts:148,201; settings.ts:74,93 and skill-scan-job.ts:64 pass `parseAllowedHosts(…httpHosts)` |
| 5 | `RONNE_GIT_HOSTS` read into config, the environment's over the file's | no | confirmed | config.ts:101; the new config test passes; removing the line in a scratch copy → it fails |
| 6 | A git URL must be `https://` | no | confirmed | git-url tests; probe: `javascript://github.com/a` → not a url; `https:github.com/…` comes back as `https://github.com/…` |
| 7 | No userinfo, even for an allowed host | no | confirmed | tests `token@`, `user:pass@` → credentials in url, on `gitlab.corp` too; `https://:pw@…` refused; an empty `@` is dropped from the stored href |
| 8 | No query or fragment, an empty `?` or `#` included | no | confirmed | tests; disabling the pre-parse check → 5 tests fail; `%3Fx` stays path |
| 9 | The URL is normalised and stored as checked, never as typed | no | partly | lower case, default port, trailing slash (removing the strip → 2 tests fail), fullwidth, IDN, `..` all canonical; **but** a trailing dot stays: `https://github.com./a/b.git` → href `https://github.com./a/b.git`, and `http://GITLAB.CORP./a.git` (allowed) → `http://gitlab.corp./a.git`: one repository, two URLs |
| 10 | Each address class refused through a fake resolver | no | confirmed | 12 resolver cases; checking only the first address → the mixed tests fail; no embedded-v4 handling → 6 fail |
| 11 | Internal addresses written in the URL, any form, refused | no | confirmed | probe: `0x7f000001`, `2130706433`, `127.1`, `0177.0.0.1`, `[::ffff:127.0.0.1]`, `[64:ff9b::7f00:1]`, `[2002:7f00:1::]`, `169.254.169.254.`, `100.100.100.200`, `[fd00:ec2::254]`, `localhost`, `git.localhost` → internal address; `[fe80::1%25eth0]` → not a url |
| 12 | Allowlist: skips the address checks, may use http://, case- and dot-insensitive, exact hosts only | no | confirmed | `http://gitlab.corp/…` → ok, addresses null; ignoring the allowlist → 2 tests fail; `gitlab.corp:8080` as an entry matches nothing (fails closed) |
| 13 | New tests cover git URLs, each address class, the allowlist | no | confirmed | git-url.test.ts tables; mutations M1–M4 each turn it red |

**Overall:** not met: row 9, the trailing dot survives into the stored URL. Also (wording): `docs/security/threat-model.md:224` still names the old path.

Witnessed: 2026-11-30 17:09 EST, by a fresh agent (adversarial). Commit: 839887f8 + working tree (the staged rename, 13 modified files, untracked net/git-url.test.ts). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The check moved to a shared module, logic unchanged | no | confirmed | `diff` against HEAD's file → header comment and `checkGitUrl` only; `domains/scans/models/` holds only `scan.ts` |
| 2 | 136's endpoint tests pass unchanged | no | confirmed | identical to HEAD's; `vitest run src/server/net src/server/config.test.ts` → 114 passed |
| 3 | Every importer uses the new path with the same allowlist (scanner, mail) | no | confirmed | no old path left; skill-scan-job.ts:64, settings.ts:74,93 pass `…httpHosts`; mail-settings.ts:168 re-exports `parseMailRelays`; 10 test files → 240 passed; `tsc` clean |
| 4 | `RONNE_GIT_HOSTS` read, the environment's over the file's | no | confirmed | config.ts:101; renaming it in a scratch copy → its test fails |
| 5 | https only; http, ssh, scp-style, file, ftp refused for an unlisted host | no | confirmed | `http://evil.com/a`, `http://127.0.0.1/a` → not https; `ftp://gitlab.corp/a` allowed → not a url; disabling `not https` → 3 tests fail |
| 6 | No user name or password | no | confirmed | `https://github.com%2f@127.0.0.1/a` → credentials in url; `https://github.com%40127.0.0.1/a` → not a url |
| 7 | No query or fragment | no | confirmed | `…/a?`, `…/a#` refused; `%3F`, `%23` stay path; `…/a\t?x` → not a url; removing the pre-parse check → 5 tests fail |
| 8 | Each address class refused, by resolver and as literals | no | confirmed | percent-encoded, fullwidth, hex, octal, short and zero IPv4; mapped, NAT64, 6to4, `::127.0.0.1`; resolver answers incl. zone ids, Teredo, 6to4 and a padded string → internal address; dropping NAT64 → 2 tests fail |
| 9 | Only listed hosts pass, exactly, any case | no | confirmed | `xgitlab.corp`, `gitlab.corp.evil.com`, `gitlab.corp..` → not https; `*.corp`, `corp`, `gitlab.corp:8080` entries match nothing |
| 10 | New tests cover the allowlist | no | partly | a suffix match (`host.endsWith(h)`) in place of `has(host)` → 107 passed: no test pins exact matching |
| 11 | Normalised and stored as checked | no | partly | canonical for case, port, slashes, `..`, `%2e`, soft hyphen, ZWSP; **but** `https://github.com./acme/x.git` → href keeps the dot while DNS was asked for `github.com`; one repository, two forms |

**Overall:** not met: no test pins exact allowlist matching, and the stored URL keeps the host's trailing dot.

### Re-check

Witnessed: 2026-11-30 17:14 EST, by a fresh agent (blind). Commit: 839887f8 + working tree. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 9 | A git URL comes back normalised and is stored as checked (lower-case host, no trailing dot, no default port, no trailing slash) | no | confirmed | `endpoint.ts:214` strips the dot. The earlier probe: `https://github.com./a/b.git` → `https://github.com/a/b.git`; `http://GITLAB.CORP./a.git` (allowed) → `http://gitlab.corp/a.git`. `probe-dot.mts`: `https://GitHub.Com.:443/a/b.git/` → `https://github.com/a/b.git`; `https://140.82.112.4./a/b.git` → without the dot; `https://./a.git` → not a url. Removing the line in a scratch copy → "drops the host's trailing dot…" fails; restored → 108 passed |
| 9a | The allowlist test demands exact hosts, and an allowed host still follows the git URL rules | no | confirmed | `git-url.test.ts:110-131`; a suffix match in a scratch copy → that test fails (1 of 37); restored → 108 passed |
| 1 | 136's endpoint tests pass unchanged, and the git URL tests pass | no | confirmed | working-tree files in the scratch copy → `vitest run src/server/net` → 2 files, 108 passed |
| W | The threat model names the new path | no | confirmed | `docs/security/threat-model.md:224` → `apps/web/src/server/net/endpoint.ts`, which exists; no `scans/models/endpoint` in `apps/web/src`, `docs/security`, `docs/knowledge` |

**Overall:** met: the trailing dot no longer reaches the stored URL, a test covers it and fails without the fix, the allowlist test demands exact hosts, and the threat model names the new path. Low, not a failure: `https://github.com../a/b.git` is stored as `https://github.com./a/b.git` (one dot stripped in each place); see PLAN.md's notes, for task 4.

### Re-check

Witnessed: 2026-11-30 17:14 EST, by a fresh agent (adversarial). Commit: 839887f8 + working tree. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 10 | An operator's host is allowed only on an exact match, and a test pins it | no | confirmed | scratch copy → 108 passed; `has(host)` → `endsWith` → 1 failed ("lets the operator's RONNE_GIT_HOSTS through…"); a `startsWith` mutation is caught by `gitlab.corp.evil.com` (git-url.test.ts:126-127). Probe: `http://gitlab.corp.evil.com/a`, `http://gitlab.corp../a` → not https; `[FD00::0001]` allowed doesn't match `[fd00::1]` (strict) |
| 11 | The stored URL is normalised and checking it again gives the same href | no | confirmed | probe.mts and probe2.mts, each OK href rechecked: `https://github.com./acme/x.git` → `https://github.com/acme/x.git`; `http://GITLAB.CORP./a` → `http://gitlab.corp/a`; `https://GitHub.COM.:443/Acme/X.git//` → `https://github.com/Acme/X.git`; IPv6 literals kept with brackets; `[::ffff:8.8.8.8]` → `[::ffff:808:808]`; `http://10.0.0.9./a` (allowed) → `http://10.0.0.9/a`; IDN → punycode; nothing CHANGED on recheck. Dot-only hosts → not a url / unresolved / not https, nothing threw. Removing the hostname line → 1 failed |
| 12 | The threat model names the new path, which exists | no | confirmed | `git diff HEAD -- docs/security/threat-model.md`; `ls` → new path exists, old doesn't. Older specs (147, 189, 152 SPEC:40) still name the old path as history, not links |

**Overall:** met: exact allowlist matching is pinned by a test, and the stored URL drops the trailing dot; every OK href rechecks to the same href.

## Task 4 — The table and the service

Witnessed: 2026-11-30 17:31 EST, by a fresh agent (blind). Commit: 3e05e84a + working tree (22 modified, 3 untracked). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The migration creates the spec's columns on all three databases | no | confirmed | `0049_git_repositories.ts:18-44`, `migrations/index.ts:105`, `schema.ts` `GitRepositoryTable`; its test (visibility `unknown`, unique name, created_by set null, FK to `user`) passes on SQLite, PostgreSQL, MySQL, MariaDB (40 tests per server with the service and instance-access files) |
| 2 | Set: the token stored only sealed, bound to id and origin; the URL as checked | no | confirmed | "adds one": `https://GitHub.com:443/…/ ` → `https://github.com/acme/plugins.git`; `token_enc` `/^v1\./` without the token; `models/git-repository.ts:69-70`. Mutation `boundTo: id` only → "binds the token…" fails |
| 3 | Replace: a typed token replaces the kept one, `tokenChange: replaced` | no | confirmed | test: `gitRemoteFor` gives OTHER_TOKEN; probe saw `replaced` on 4 databases |
| 4 | Remove: Remove takes the token away; removing the repository deletes row and token, audited | no | confirmed | tests: `token_enc` null, credential null; 0 rows, `git_repository.removed` with `tokenChange: removed`; a second remove → NotFound |
| 5 | Keep: an empty token field keeps the sealed value byte for byte | no | confirmed | test compares `token_enc`; mutation (start from null) → 3 tests fail; probe: spaces only plus removeToken with none kept → `none`, no tokenChange |
| 6 | An origin change removes the kept token unless a new one is typed; same origin, other path keeps it | no | confirmed | `newOrigin !== origin(row.url)`; test covers all three; dropping the origin check → it fails |
| 7 | A token that no longer opens reads as unreadable, and `gitRemoteFor` refuses it | no | confirmed | "binds…" and "another AUTH_SECRET" tests: `unreadable`, `GitTokenUnreadableError`, no remote built (the tab's "No token" is task 5) |
| 8 | rotate-secret re-seals, leaves an unopenable one unreadable, writes only over the value read, audits a count | no | confirmed | `instance-access.ts` + wiring, `replaceGitToken` matches on `from`; test `{gitTokens:1, gitUnreadable:1}`, `gitTokensReencrypted: 1`; not passing the rekey → it fails; `rotate-secret.test.ts` passes |
| 9 | Root only, on the server | no | confirmed | `rootOf` → `requirePermission(…,"settings.manage")`, `permissions.ts:22` `["root"]`; test covers member and null; probe: moderator → Forbidden; removing the check → it fails |
| 10 | The token in no returned value and no audit row; no URL path in the audit | no | confirmed | `view()` drops `tokenEnc`; probe on 4 databases: no token, no path, no `v1.` value in any return or `audit_events` row; metadata `{name,host,branch,use,tokenChange}`. Mutations (url in audit, tokenEnc in view) → "adds one" fails |
| 11 | The tests pass on the four databases | no | confirmed | SQLite 16 passed; `pnpm test:db:{postgres,mysql,mariadb}` → 40 passed each |
| 12 | Two roots save at once: the last wins, each save audited | no | confirmed | probe "two edits at once" on 4 databases: both fulfilled, the row ends as the second on gitlab with `token_enc` null, 2 `updated` rows |
| 13 | Two adds with one name at once: one row kept, the other refused as "name taken" | no | partly | SQLite, PostgreSQL → `GitRepositoryNameTakenError`; **MySQL 8.4** → raw `Duplicate entry 'plugins' for key 'name'` (one row kept; MariaDB not sampled) |
| 14 | Audit actions, sentences in three languages and errors wired; empty host label refused | no | confirmed | `audit-event.ts`, `summary.ts`, `admin.json`; 7 files, 147 passed, including `github.com..` and `github..com` → not a url |

**Overall:** not met: row 13, on MySQL two concurrent adds with one name end in a raw duplicate-key error instead of "name taken" (the same race applies to a rename).

Witnessed: 2026-11-30 17:35 EST, by a fresh agent (adversarial). Commit: 3e05e84a + working tree (23 modified, 3 untracked). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db tests pass on SQLite, PostgreSQL 15, MySQL 8.4, MariaDB 10.11 | no | confirmed | `domains/git`, `0049`, `instance-access` → 40 passed on each (`152-t4-adv/worktree-runs.txt`) |
| 2 | The migration: the spec's columns, unique name, `created_by` set null | no | confirmed | test on four databases; `set null`→`cascade` mutation → it fails; a dump on PG, MySQL, MariaDB lists all 13 columns |
| 3 | Set, replace, remove, keep (empty or spaces) as specified | no | confirmed | probe: spaces keep the token; typed plus `removeToken` → the typed one wins |
| 4 | The token never reaches another origin | no | confirmed | probe on 4 databases: `GITHUB.COM.:443` same origin, kept; `:8443` → null; https→http (operator host) → null; 3 concurrent edits never left a token on a new origin; dropping the origin check → test fails |
| 5 | Sealed and bound to id and origin | no | confirmed | `git-repository.ts:73`; dropping the origin, or the id, from `boundTo` → "binds the token…" fails each time |
| 6 | An unopenable token reads `unreadable`; `gitRemoteFor` refuses it | no | confirmed | test passes on four databases |
| 7 | rotate-secret re-seals, leaves unreadable ones, audits a count; a racing save isn't overwritten | no | confirmed | disabling it → test fails; race probe (rotate with an origin-changing save) → `none` on 4 databases. Note: the `where token_enc = from` guard has no test |
| 8 | Root only, on the server | no | confirmed | `rootOf` before any DNS or DB call; removing it → test fails |
| 9 | The token in no returned value or audit row; no URL path in audits | no | partly | the code holds (probe scanned every event: no token, path or `v1.`); but mutations putting the token in the `updated` audit, `url`/`tokenEnc` in the `removed` audit, or the typed token in the update's result → 16/16 still pass |
| 10 | Thrown errors carry no token or URL path | no | confirmed | oversized, newline, `x:SECRETpw@`, `?t=` → field/problem errors without the secret; except row 11 |
| 11 | A taken name refused with `GitRepositoryNameTakenError`, concurrent adds and renames included | no | partly | 3 parallel adds: SQLite, PG → 1 ok + 2 NameTaken; MySQL, MariaDB → 2 raw `Duplicate entry 'plugins'`; 2 parallel renames on MySQL/MariaDB → raw `Duplicate entry 'c'`. The driver error's `sql` holds the interpolated insert (URL path, `token_enc`); the logger drops `sql` |
| 12 | Two roots save at once: last wins, each audited | no | confirmed | 3 parallel updates on 4 databases → 3 fulfilled, 3 audits; the row matches the last |
| 13 | MySQL's reserved `use` works in every query and the backup dump | no | confirmed | service tests on MySQL, MariaDB; `dumpDatabase` → `"use":"push"`; re-inserted, the token still opens |
| 14 | Audit actions and summaries registered and translated | no | confirmed | 107 passed (errors, rotate-secret, admin-audit) |

**Overall:** not met: row 9 (the tests miss a token in the `updated`/`removed` audits or the update's result) and row 11 (a raw duplicate-key error on MySQL/MariaDB for concurrent adds or renames, its `sql` holding the insert).

### Re-check

Witnessed: 2026-11-30 17:39 EST, by a fresh agent (blind). Commit: 3e05e84a + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 13 | Concurrent adds with one name: the losers get `GitRepositoryNameTakenError`, never the database's error, on SQLite, PostgreSQL, MySQL 8.4, MariaDB 10.11 | no | confirmed | `nameUnique` (`services/git-repositories.ts:131-138`) maps `isUniqueViolation` (`db/locks.ts:86`); `:165` wraps the add. Probe: 5 rounds of 3 parallel adds on each database → 1 ok, every rejection NameTaken. Mapping off (`MUT=1`) on MySQL → raw `Error`, 3 tests fail |
| 13b | Concurrent renames to one name: the loser gets NameTaken, with no token, URL or sealed value in its error | no | confirmed | `:206` wraps the update. Probe: 5 rounds on 4 databases → 1 ok, 1 NameTaken; no `SECRET`, `github.com`, `v1.` in the errors; mapping off → raw `Error` |
| 13c | The new race test covers both | no | confirmed | `git-repositories.db.test.ts:411-432`; passes on 4 databases; fails with the mapping off on MySQL |
| 14 | No returned value or stored `audit_log` row holds the token or the URL path | no | confirmed | `:375-409` checks add, three updates (an origin change), list, `gitRemoteFor`, remove and every `audit_log` row for `SECRET`, `v1.`, `acme/`; passes on 4 databases |
| 15 | `replaceToken` writes only over the value read | no | confirmed | `kysely-git-repository-repository.ts:118-125`; test `:434-441` passes on 4 databases; `token_enc = from` → `IS NOT NULL` → it fails |

**Overall:** met: concurrent adds and renames fail only with `GitRepositoryNameTakenError` on all four databases, and the race and `replaceToken` tests fail when their fixes are undone. Remark: `isUniqueViolation` also matches a primary-key collision (`newId()`), harmless.

### Re-check

Witnessed: 2026-11-30 17:41 EST, by a fresh agent (adversarial). Commit: 3e05e84a + working tree (23 modified, 3 untracked). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db tests pass on four databases | no | confirmed | 43 passed on each; `-t "at once"` on MySQL 3 of 3 |
| 9 | No returned value or audit row holds the token; no audit holds the URL path | no | confirmed | `:375` sweep; each mutation (typed token or URL in the `updated` audit, `url` or `tokenEnc` in the `removed` audit, typed token in the update's result) → that test fails |
| 9a | `replaceToken` writes only over the value read | no | confirmed | dropping `where token_enc = from` → its test fails |
| 11 | A taken name refused with NameTaken, concurrent adds and renames included | no | confirmed | `adv-probe2`: 12 parallel adds → 1 ok + 11 NameTaken, 1 row, 1 audit; renames and an add racing, 5 rounds → 5 ok + 10 NameTaken, no raw error, no `sql`; a name swap → both NameTaken; mapping removed → the race test fails on MySQL and MariaDB |
| 11a | `nameUnique` maps only unique violations, every other error unchanged | no | partly | the code holds (deadlock, FK, NOT NULL, a plain Error come back as the same object, rolled back), but no test pins it: `catch → always throw NameTaken` passes 19/19 |
| 12 | Concurrent saves leave nothing half-written | no | confirmed | every rejected add, rename or forced failure left no row and no audit |

**Overall:** not met: no test checks that `nameUnique` lets other errors through (mapping every error to NameTaken still passes).

### Re-check

Witnessed: 2026-11-30 17:44 EST, by a fresh agent (adversarial). Commit: 3e05e84a + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 11a | `nameUnique` (`services/git-repositories.ts:131-138`) maps only a unique violation to NameTaken; every other error, on add and update, comes through as the same object, and a test pins it | no | confirmed | unmutated: SQLite 20/20, MySQL 8.4 20/20. Always NameTaken → 1 fails on SQLite and MySQL ("lets every other failure through…", which passed 19/19 before); rethrow a copy → 3 fail (SQLite), 2 (MySQL); a same-prototype clone → 1 fails (`toBe(broken)`); swallowing → 3 fail; add-only or update-only always NameTaken → 1 fails; add or update unwrapped → the race test fails on MySQL 2 of 2 (SQLite serialises writers, so the race only shows on the servers, which `database.yml` runs) |

**Overall:** met: the new test catches every misreport of a non-name error on SQLite and MySQL, and the race test catches an unwrapped add or update on MySQL.

## Task 4b — The repository's visibility

Witnessed: 2026-11-30 17:55 EST, by a fresh agent (blind). Commit: d587f28a + working tree (2 modified source files, SPEC.md, 5 untracked). Machine: macOS (Darwin 27.2), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The call and least permission checked against each host's current docs, listed in the SPEC | no | partly | GitHub's docs: "Get a repository" → Metadata (read), matching SPEC.md:62-64. GitLab's page rendered as a JS shell; Bitbucket and Azure DevOps not fetched: can't check here |
| 2 | The token help lists each host's least permission for the visibility call | no | partly | SPEC.md:99-109: GitLab `read_api`, Bitbucket `x-token-auth`; Azure DevOps lists Code only, but the project fallback (`visibility.ts:110-113`) needs Project and Team: read |
| 3 | `readGitVisibility` goes through the URL checks, to the repository's origin or the known API origin only | no | confirmed | `git-repositories.ts:175-200`; probe: `github.com.`, `evilgithub.com`, `x.ghe.com.evil.io` stay on their origin; skipping `checkEndpoint` for the API host → 2 tests fail |
| 4 | `private`, `internal`, `public` or `unknown`, stored with its time on save and on a re-read | no | partly | tests pass; **but** `https://dev.azure.com/acme/%E0/_git/r` passes `checkGitUrl`, then `readGitVisibility` throws `URIError` (`visibility.ts:107`); on save nothing is recorded |
| 5 | Recorded answers cover each host's private, public, internal answers | no | confirmed | `visibility.test.ts:8-48`; 48 passed |
| 6 | A refused token gives `unknown` | no | confirmed | 401, 403, 404, 203 → refused; dropping 203 → fails |
| 7 | An unreadable answer gives `unknown` | no | confirmed | HTML, 500 → unreadable; 302 → unreadable |
| 8 | An unreachable API keeps the last value with its time | no | confirmed | `git-repositories.ts:211-212`; always storing → test fails. Remark: a 503 overwrites the last value with `unknown` |
| 9 | `other` → `unknown`, nothing asked | no | confirmed | test: `asked` `[]`, `not asked` stored |
| 10 | The token goes to no other origin | no | confirmed | tests; removing `pinnedLookup` → fails. Remark: removing the service's `allowed.includes` guard (`:183`) fails no test |
| 11 | Works on the three servers | no | confirmed | 15 passed on each |

**Overall:** not met: a URL the checks accept can make the read throw (row 4); the Azure DevOps help leaves out its fallback's permission (row 2); three hosts' docs couldn't be checked here (row 1).

Witnessed: 2026-11-30 17:56 EST, by a fresh agent (adversarial). Commit: d587f28a + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Recorded answers per host, the GitHub `private` fallback | no | confirmed | 27 passed; dropping the `private` fallback, 203, or Azure's project fallback → each fails |
| 2 | Each host kind asks its documented endpoint | no | confirmed | `visibility.ts:51-114`; probe: 22 URLs; Bitbucket on gitlab.com, `bitbucket.org.evil.net`, Data Center → no request |
| 3 | In practice the token goes only to the repository's or the known API origin | no | confirmed | lookalikes went to their own origin's `/api/v3`; encoded `/ ? # @ ..%2F` stay inside the path |
| 4 | A test fails if the token could reach another origin | no | partly | `.endsWith(".ghe.com")` → `.endsWith("ghe.com")` in both functions (`evil-ghe.com` → `api.evil-ghe.com`) → all pass; removing the service guard → all pass; the test uses `apiOrigins` as its oracle |
| 5 | The API host passes the same URL checks | no | confirmed | skipping `checkEndpoint` → 2 db tests fail; `jsonGet` connects to the pinned addresses |
| 6 | `jsonGet` follows no redirect, caps size and time | no | confirmed | 302 → no second request; drip → status 0 at 502 ms; 2.5 MB → null; gzip, BOM → null |
| 7 | A refused token records `unknown` | no | confirmed | dropping 203 → fails |
| 8 | An unreadable answer records `unknown` | no | confirmed | remark: a 5xx overwrites the last value (owner's call) |
| 9 | An unreachable API keeps the last value and its time | no | confirmed | always storing → fails |
| 10 | The kept value belongs to the repository now saved | no | not met | add `acme/plugins` (private), edit the URL to `acme/public-mirror.git` while the API doesn't answer (or its host fails the checks) → the row still says `private` with the old time; `repo.update` never resets visibility |
| 11 | `other`, Bitbucket Data Center → `unknown`, nothing asked | no | confirmed | test; probe |
| 12 | Stored on save (add, edit); a failed read never fails the save | no | confirmed | tests; a bare `%` Azure edit saved (but kept the old value, row 10) |
| 13 | A result for every URL the checks accept | no | not met | `https://dev.azure.com/acme/P%/_git/r` → `readGitVisibility` throws `URIError` (`visibility.ts:96`) |
| 14 | A hostile answer can't make Ronne say `public` for what isn't | no | partly | GitHub `{"visibility":"public","private":true}` → public; Azure `project.visibility: "organization"` falls through to a top-level `public`; uppercase accepted, untested |
| 15 | Tests pass on four databases | no | confirmed | 15 db, 33 unit passed |

**Overall:** not met: a URL edit keeps the old repository's visibility when the read fails (row 10); a bare `%` Azure URL makes the read throw (row 13); no test fails when the ghe.com check is loosened (row 4). Remark: the `readGitVisibility` action takes no actor; task 5's Test connection must check root first.

### Re-check

Witnessed: 2026-11-30 18:05 EST, by a fresh agent (blind). Commit: d587f28a + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Each host's call and field match its current official docs | no | confirmed | downloaded with curl (`152-t4b-blind/docs/`): GitLab `access_token_scopes.md` l.44 `write_repository` "Does not support API authentication", l.42 `read_api`; Bitbucket `swagger.v3.json` GET `/repositories/{workspace}/{repo_slug}`, `oauth2:[repository]`, `read:repository:bitbucket`, `is_private`; Azure DevOps Get Repository 7.1 (`vso.code`, `TeamProjectReference.visibility` lowercase, the sample without it) and Projects Get 7.1 (`vso.project`). `visibility.ts` matches |
| 2 | The token help lists each host's least permission, the visibility's included | no | confirmed | SPEC: Azure DevOps Code plus Project and Team: read (`vso.project`); GitLab `read_api`; no screen string yet (the tab is task 5) |
| 4 | A path that passes the URL checks never makes the read throw; an Azure path that doesn't decode asks nothing | no | confirmed | probe: `%E0`, `P%25/_git/r%E0%A4` → `not asked`, no throw, `asked []`; removing the try/catch → 2 tests fail |
| R10 | The service's origin guard is tested | no | confirmed | commenting it out → `visibility-guard.db.test.ts` fails |
| R8 | A 5xx keeps the last value | no | confirmed | 503 → `unreachable`, `private` kept; `status === 0` only → the three 5xx tests fail |
| 11 | A URL or host-kind change resets to `unknown`, unread; other edits keep it | no | confirmed | rename keeps `private`; `github.com/a/c` → `unknown`, null; passing `false` → test fails |
| 12 | Only lowercase; a self-contradicting GitHub answer gives nothing | no | confirmed | `PUBLIC`, contradictions → unreadable; `toLowerCase()` → 2 fail; no contradiction check → 3 fail |
| 13 | An unreadable Azure `project.visibility` falls back to the project | no | confirmed | `{project:{visibility:"Private"}}` then `{visibility:"private"}` → `private`, both calls asked |
| 14 | Passes on SQLite and the three servers | no | confirmed | 86 passed (copy); per file on each server: visibility 20, guard 1, git-repositories 20 |

**Overall:** met: rows 1, 2, 4 and both remarks hold, each rule with a test that fails without it; the downloaded docs confirm the calls and scopes.

### Re-check

Witnessed: 2026-11-30 18:05 EST, by a fresh agent (adversarial). Commit: d587f28a + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | The token goes only to the repository's or its API's origin; lookalikes get nothing; a test fails when the guard loosens | no | confirmed | 35 + 41 passed in the copy; M2 (`ghe.com`) → 1 unit test fails; M3 (no guard) → visibility-guard fails; lookalike and encoded traversals build no request elsewhere |
| 10 | A URL or host-kind change resets to `unknown`, unread; a branch-only edit keeps it | no | partly | P1, P2, R4b (host kind only) → `unknown null`; R1 (branch only) keeps `private`; on 4 databases. M4, M4c → 1 fails each. **But** M4b (no host-kind check) passes every test; and a race (R3): a read of the old URL in flight when the URL edit commits writes `private` over the edit's own `public` (`setVisibility` matches on `id` only), on 4 databases |
| 13 | A bare `%` Azure path no longer throws | no | confirmed | P3, R5 → `unknown`; `a%2Fb` re-encoded; M5 → 1 unit, 1 db fail |
| 14 | A self-contradicting or unreadable answer gives nothing; lowercase only; tested | no | confirmed | M7 → 3 fail, M9 → 2, M8b → 1. Remark: an unreadable `visibility` still falls back to GitHub's `private` flag (documented) |
| 15 | A 5xx keeps the last value; other 4xx don't | no | confirmed | 503 → kept; 400, 410, 422, 429 → `unknown` stored; M6 → 3 fail |

**Overall:** not met: a read in flight when a URL edit commits writes the old repository's visibility onto the new URL; the host-kind-only reset has no test.

### Re-check

Witnessed: 2026-11-30 18:09 EST, by a fresh agent (adversarial). Commit: d587f28a + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 10 | A read records the visibility only for the repository it asked about; a URL or host-kind change forgets the old value, and a read in flight when such an edit commits writes nothing; 0 or 5xx keeps the last value and its time | no | confirmed | `kysely-git-repository-repository.ts:102-109` (`where id, url, host_kind`), `git-repositories.ts:214-218`. Probes on SQLite, PostgreSQL 15, MySQL 8.4, MariaDB 10.11: R3 (old read held through a URL edit) → `public-mirror.git public`; R4b (host kind only) → `unknown null`; R6 (unchanged rows with odd URLs) → recorded with the new time; R7 (two reads racing) → the last wins; R8 (A→B→A with A's read in flight) → A's value on A; R9 (0, 500, 502, 503) → kept, time unchanged; R10 (a case-only path change) → `unknown` on SQLite and PostgreSQL, `public` on MySQL and MariaDB (case-insensitive collation; the hosts asked match paths case-insensitively, so the same repository). M-race, M4b, dropping only the `url` where, a fresh `byId` URL → 1 fails each. 43/43 on the servers, `visibility.db` 22/22 on SQLite |

**Overall:** met: `setVisibility` writes only for the URL and host kind that were read; the race and the host-kind-only reset each have a test that fails without the fix. Remark: on MySQL and MariaDB the URL compares case-insensitively, harmless for today's host kinds; a case-sensitive host kind would need a binary comparison.

## Task 5 — The tab

Witnessed: 2026-11-30 18:40 EST, by a fresh agent (blind). Commit: 5e70e947 + working tree (16 modified, untracked `features/admin-settings/git/`, `e2e/git-repositories.e2e.ts`, `connection.db.test.ts`). Machine: macOS 27 (Darwin 27.2), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The tab at `?tab=git` in 122's strip, root only (page and service) | no | confirmed | `tabs.ts:9`; `page.tsx:43` `notFound()` without `settings.manage`, `:66` → `GitTab`; every service entry calls `rootOf`; probe: moderator → Forbidden; `connection.db.test.ts` "is root's alone" passes |
| 2 | The list: name, host (kind), branch, use, token state, visibility with when it was read; an empty state | no | confirmed | `GitRepositories.tsx:66-87`; `git.test.tsx` passes (12/12). "Its last result once 153 or 154 used it" can't exist before 153: not counted |
| 3 | The token never shown or sent: "Token set"/"No token", Replace, Remove | no | confirmed | `GitRepositoryForm.tsx:160-178`; the view carries only the state; the e2e checks `page.content()` (RSC payload included) for the token; no token in any test answer |
| 4 | A changed AUTH_SECRET: "The stored token can't be read: enter it again" | no | confirmed | list and form strings, tested; a kept token under another or no secret → `GitTokenUnreadableError` (en/pt/fr) |
| 5 | Add and edit dialog with per-host token help | no | confirmed | `kindOf` + `tokenHelp.*`; the test checks GitLab, Azure, Bitbucket, other; the e2e opens Add and Edit |
| 6 | Remove asks first | no | confirmed | `GitRepositories.tsx:104-111`; the e2e removes through "Remove plugins?" |
| 7 | Five answers, the visibility only when reached | no | confirmed | `git.test.tsx`; showing it whenever present → 1 fails; `connection.db.test.ts` maps the five problems |
| 8 | The five answers against a local git server | no | confirmed | e2e vs Gitea: refused, found (+ couldn't read), no branch; probe with the real client: found, no branch, refused, not found, unreachable (not found and unreachable are in the repo's tests only through a mocked client) |
| 9 | Typed or kept token; never on another origin, not after Remove; nothing cloned | no | confirmed | `git-repositories.ts:259-268`; opening with the stored origin → 1 fails; ignoring `removeToken` → 1 fails; only `listRefs` |
| 10 | The action response and page props carry no token | no | confirmed | `actions.ts:57-58` returns `{ test }`; the e2e content check |
| 11 | Messages in en, pt, fr | no | confirmed | 27 files / 542 tests (pt/fr `englishLeaks`, allowlists) |
| 12 | Component tests cover each state and answer | no | confirmed | `git.test.tsx` 12/12 |
| 13 | DB tests on SQLite, PostgreSQL, MySQL, MariaDB | no | confirmed | 56 tests passed on each server |
| 14 | An e2e test adds a repository against the local git server and tests it | no | confirmed | `playwright test e2e/git-repositories.e2e.ts --project chromium` → 1 passed; the build checked to hold the current form; `e2e.yml:86-89` and `harness.ts` read only |
| 15 | The phone sweep passes with the tab | no | confirmed | `pages.ts:247`; `mobile-sweep` on phone → 15 passed (en/pt/fr); only the empty tab |
| 16 | Lint and types clean | no | confirmed | `biome check`, `tsc --noEmit` → clean |

**Overall:** met: the tab, dialog, Remove, token handling, the five answers with visibility, three languages, the e2e against Gitea and the phone sweep hold; CI's Gitea step only read. Points (none blocks): an exact-branch mutation (`endsWith`) survives; not found and unreachable untested through `testGitConnection` against Gitea; the sweep covers only the empty tab; "fine for a push" shown for a `read` repository; a private repository tested without a token says "The token was refused"; two doc comments stacked above `askVisibility`.

### Re-check

Witnessed: 2026-11-30 18:30 EST, by a fresh agent (blind). Commit: 101cb230 + working tree (8 files). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Test connection matches the branch by its exact name, tested | no | confirmed | `git-repositories.ts:318`; "finds the branch by its exact name…" (`ain`, `mai`, `heads/main`); `endsWith` mutation → it fails |
| 2 | "That's fine for a push" only when the use isn't `read` | no | confirmed | `GitRepositoryForm.tsx:41`; push and both show it, read doesn't; always adding it → fails |
| 3 | A refusal without a token says so | no | confirmed | `withToken: credential !== null`; `refusedNoToken`; `withToken: true` → fails; always `refused` → fails; a kept token counts as sent |
| 4 | The new messages in en/pt/fr, `noBranch` trimmed in all three | no | confirmed | `git diff HEAD -- apps/web/messages`; the three-language test passes (28/28) |
| 5 | Not found and unreachable through the dialog against Gitea | no | confirmed | the e2e → 1 passed: a missing repository → not found; `http://127.0.0.1:1/…` → "Couldn't reach 127.0.0.1:1." |
| 6 | The doc comments in place | no | confirmed | `:165` on `askVisibility`; `:200-205` on `readGitVisibility` |
| 7 | Lint and types clean | no | confirmed | `biome check`, `tsc --noEmit` → clean |

**Overall:** met: the five points from the pass are closed, each held by a test that fails without its fix.

## Task 6 — Documentation

Witnessed: 2026-11-30 18:48 EST, by a fresh agent (blind). Commit: 569d9b1a + working tree (marketplace); ronne-web ec6895d + working tree. Machine: macOS 27.2.1, Node v26.13.1 (marketplace), v24.0.0 (website).

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The website's docs checks pass: lint, typecheck, test, build | no | confirmed | in www/: lint clean; typecheck clean; `pnpm test` → 226 passed; `pnpm build` → exit 0 |
| 2 | The `git-repositories` topic in Administration after Email, with its six sections, in en/pt/fr | no | confirmed | ronne-web topics.ts (entry, group, audience root/operator, upcoming 0.8.0); `{en,pt,fr}/index.ts`; the built pages have all six ids |
| 3 | The app's topics.ts and the website's gain it together, same ids | no | confirmed | marketplace topics.ts; `RONNE_WEB_DIR=../ronne-web-152 … docs-links.test.js` → "the website has the app's topics and sections" passed, 9/9 |
| 4 | "What are these for?" → `git-repositories`, "Which token do I need?" → `#tokens`, both on real sections | no | confirmed | Help.tsx; `<Help>` beside the tab's h2 and the Token label; help.json en/pt/fr; `src/components/help` → 18 passed (help.test.tsx:25 checks every href's section); the built pages have both ids |
| 5 | The topic covers what they're for, adding, tokens per host, URL checks and RONNE_GIT_HOSTS, Test connection's answers, visibility, and the backup opening the tokens | no | confirmed | en/git-repositories.tsx l.77-82, 204-232, 299-314, 162-181, 403-446 |
| 6 | Pushing and importing not described as available | no | partly | the website marks both planned (en/pt/fr), settings "(both planned)"; **but** the app's `help.json` `git-repositories.answer` says Ronne "uses" them for the plugin marketplaces (pt "usa", fr "utilise"): present tense for 153 |
| 7 | The topic's facts match the code (spot-checked) | no | confirmed | host guesses (`*.github.com` also GitHub in the code, not in the docs), default user names, the name rule, the 30 s idle timeout, no cross-origin redirect, `RONNE_GIT_HOSTS` read through `value()`, Test connection's and the errors' words |
| 8 | The install guide's RONNE_GIT_HOSTS row; compose passes it | no | confirmed | `docs/runbooks/install.md:126`; `compose.yaml` `RONNE_GIT_HOSTS: ${RONNE_GIT_HOSTS:-}` |
| 9 | Backups: the tokens, as 136's key | no | confirmed | en/backups.tsx two 0.8.0 paragraphs linking `#tokens`; built in en/pt/fr |
| 10 | Settings, security scan, email and the translation guide | no | confirmed | the diffs ("ten tabs", the RONNE_GIT_HOSTS note → #network, the relays sentence, a guide row) |

**Overall:** not met: the in-app "What are these for?" helper says Ronne uses the repositories for the plugin marketplaces, which 153 hasn't built. Minor: the site's host list leaves out `*.github.com`.

### Re-check

Witnessed: 2026-11-30 18:50 EST, by a fresh agent (blind). Commit: 569d9b1a + working tree (marketplace), ec6895d + working tree (website). Machine: macOS 27.2.1, Node 26.13.1 (marketplace), Node 24.0.0 (website).

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 6 | The `git-repositories` helper gives pushing as the repositories' purpose, not as done, in three languages | no | confirmed | `help.json` en "for Ronne to push the plugin marketplaces to, or to import from"; pt "para o Ronne enviar a eles…"; fr "pour que Ronne y pousse…"; no "uses", "usa", "utilise" |
| 6a | The site's host list includes `*.github.com`, as `guessHostKind` does | no | confirmed | `git-repository.ts:49`; `en/git-repositories.tsx:127-128`, `pt:128-129`, `fr:135-136` |
| 6b | The help and i18n tests pass | no | confirmed | 22 files, 440 passed |
| 6c | The website's lint and tests pass | no | confirmed | lint clean; 226 passed |

**Overall:** met: the helper states the purpose in all three languages, the site's host list matches the code, and the checks pass.

## Task 7 — Any git URL, checked on save

Witnessed: 2026-11-30 19:17 EST, by a fresh agent (blind). Commit: 62910b23 + working tree (marketplace); ronne-web c05444e + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `checkGitUrl` keeps the shape rules, normalised | no | confirmed | synchronous, no resolver; probe: `user:pass@`, `?`, `#`, `https://github.com/`, `ssh://`, `ftp://`, `javascript://`, `a..b`, `.` refused; `GitHub.com.:443/x/` → `https://github.com/x`; dropping the credentials check → 3 git-url and 1 db test fail |
| 2 | Any host and `http://` taken for git | no | confirmed | `http://169.254.169.254/…`, `http://[::1]:3000/…`, `http://0x7f.1/…` OK (decision 5's trade-off); "takes any git URL…" saves `http://gitlab.corp:3000/…`, `addresses: null` |
| 3 | 136's and 189's checks unchanged | no | confirmed | only the header comment and `checkGitUrl` changed; `endpoint.test.ts` unmodified; 120 passed |
| 4 | Adding saves only on found or no branch; otherwise nothing written or audited | no | confirmed | `requireReach` before the transaction; it.each unreachable/refused/not found and refusedNoToken assert no row, no audit; removing it → 4 fail; `reached` loosened → 3 fail |
| 5 | URL, host kind, user name or token changes (Remove included) checked again; a failure writes nothing | no | confirmed | the update condition (~l.414); the loop over five changes; skipping the check → 1 fails; dropping the `username` clause → 1 fails |
| 6 | Name, branch or use alone doesn't connect | no | confirmed | `targets` stays []; `if (true …)` → fails |
| 7 | The same on PostgreSQL, MySQL, MariaDB | no | confirmed | 57 passed on each; SQLite 161 across the task's files |
| 8 | The refusal in three languages | no | confirmed | `GitConnectionFailedError` in en/pt/fr; errors.test checks refusedNoToken; old notHttps/internal/unresolved keys gone |
| 9 | The token only to the URL's or the known API origin; no cross-origin redirect | no | confirmed | `git-http.ts`, `json-get.ts` unchanged; their tests pass; removing `askVisibility`'s origin guard → the guard test fails |
| 10 | The e2e adds the local Gitea without `RONNE_GIT_HOSTS`; a refused save shows "Not saved" | no | confirmed | `harness.ts` line gone; the build newer than the sources; e2e → 1 passed with the new step |
| 11 | No `RONNE_GIT_HOSTS` left in code or docs | no | confirmed | only history lines in 152's SPEC, PLAN, WITNESS; config, compose, install row, e2e.yml, harness removed; none in ronne-web-152; 154 keeps 136's checks for imports |
| 12 | The Documentation (both repositories) says it | no | partly | add, network, troubleshooting in en/pt/fr say all of it; **but** the intro (en l.17-18, pt l.19, fr l.19) says "any git host that speaks HTTPS", and "Another host … over HTTPS" (pt l.258, fr l.277) |
| 13 | Earlier tasks' tests kept (a regression check) | no | not met | the diff deletes four task-4 tests with no replacement: the token and path sweep, the concurrent name race, other failures passed through, `replaceToken` writing only over the value read |

**Overall:** not met: the rule and the check on save hold on four databases and in the e2e, but four task-4 regression tests were deleted, and the website intro still says HTTPS only.

Witnessed: 2026-11-30 19:40 EST, by a fresh agent (adversarial). Commit: 62910b23 + working tree. Machine: macOS (Darwin 27.2), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Any host and `http://` taken; internal and `http://` URLs save | no | confirmed | the db test on four databases; real client: `http://127.0.0.1:<port>/…` and the local Gitea saved; `https://169.254.169.254/…`, `http://0x7f000001/…` pass the shape check (the accepted trade-off) |
| 2 | Shape rules hold, normalised | no | confirmed | backslash, tab, `[fe80::1%25en0]`, `github.com..` → not a url; `evil.com%2F@github.com` → credentials; empty `?`/`#` → query; `ssh:`, `git:`, `file:` → not a url; no path refused; `git%68ub.com`, fullwidth, `:443`, `GITHUB.COM.` normalise; each rule's mutation fails a test |
| 3 | Adding saves only on found or no branch; otherwise nothing written or audited | no | confirmed | four databases; real client: wrong token → refused, none → refusedNoToken, port 1 and `.invalid` → unreachable, no row, no audit; Gitea likewise; mutations → 4, 5, 10 fail |
| 4 | An edit is checked again on a URL, host kind, user name, token or Remove change; name, branch or use alone isn't | no | confirmed | dropping each of the five conditions → 1 fails each; spellings that normalise the same → 0 connections; Gitea: Remove on a private repo refused, row kept |
| 5 | The check connects with the credentials then stored | no | confirmed | an origin change with the token empty → checked with `credential: null`, the token dropped; mutations in `connect` → fail. Within one request; across requests, row 6 |
| 6 | No edit saves a changed connection without the check, concurrency included | no | partly | **race:** `updateGitRepository` decides against `before`, read outside the transaction, then writes the form over the locked row: a name-only edit A reads `before`, edit B changes the user name and token (checked) and commits, A commits unchecked → stored `alice` with `TOK2`, never checked; on all four databases |
| 7 | The token only to the URL's or the known API origin; no cross-origin redirect (save check, Test connection, gitRemoteFor) | no | confirmed | real client: a 302 to another origin → unreachable, no second request; same-origin 301 followed with the token; mutations in `git-http.ts` → fail |
| 8 | The token in no error, return or audit row | no | confirmed | `GitConnectionFailedError` holds `{name, host, reason}` and a fixed message; no token in the audit or returns |
| 9 | The refusal in three languages | no | confirmed | 41 passed; `GitConnectionFailedError` in en/pt/fr |
| 10 | No `RONNE_GIT_HOSTS` left | no | confirmed | only history lines in 152's docs; none in ronne-web-152 |
| 11 | The e2e without `RONNE_GIT_HOSTS`, with a refused save | no | can't check here | read only (`git-repositories.e2e.ts:56-58`, `harness.ts`); the service-level flow passes against Gitea |

**Overall:** not met: two overlapping edits can store a user name and token pair never checked (row 6); the e2e wasn't run here (row 11).

### Re-check

Witnessed: 2026-11-30 19:27 EST, by a fresh agent (blind). Commit: 62910b23 + working tree (marketplace), c05444e + working tree (website). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 12 | The website and the app's messages say HTTPS or HTTP, in en, pt, fr | no | confirmed | website en l.18, l.257; pt l.19, l.258; fr l.19, l.278; `admin.json` `settings.git.intro`, `tokenHelp.other`; 435 tests passed |
| 13 | The four task-4 tests are back and pass | no | confirmed | l.422, l.458, l.481, l.513; 25/25 on SQLite, PostgreSQL, MySQL 8.4 |
| 13a | Removing `replaceToken`'s guard fails a test | no | confirmed | 1 of 25 fails on SQLite and PostgreSQL |
| 13b | Removing the name-taken mapping fails a test | no | confirmed | fails on PostgreSQL; passes on SQLite (writes run one at a time), so the servers in CI catch it |
| 14 | `updateGitRepository` refuses with `GitRepositoryChangedError` when the locked row's connection differs from what it read, writing and auditing nothing | no | confirmed | `git-repositories.ts` l.428-436; test l.522 (name-only and connecting edits); the throw removed → it fails on SQLite and PostgreSQL |
| 15 | `GitRepositoryChangedError` in en, pt, fr | no | confirmed | `errors.ts` l.125-130; `errors.json` l.198 |

**Overall:** met: HTTPS or HTTP in both repositories; the four tests back, each guard failing its test when removed; the changed-connection refusal tested and translated.

### Re-check

Witnessed: 2026-11-30 19:27 EST, by a fresh agent (adversarial). Commit: 62910b23 + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 6 | An edit stores only a connection that was checked or left unchanged, even with another save overlapping; otherwise nothing | no | confirmed | `probe-recheck.db.test.ts` on SQLite, MySQL 8.4, PostgreSQL, MariaDB: R1 a name-only edit raced by a checked change → `GitRepositoryChangedError`, the other's bob/TOK2 kept; R2 two checked edits overlapping → the second refused; R3 seven edits with nothing racing (user name `""`, `"   "`, a token, removeToken, a URL move…) → all saved; R4 a racing name or branch change doesn't refuse a connection edit (last save wins for those); R5 rotate-secret re-sealing in between → a name-only edit refused, nothing written. Replacing the comparison with `if (false)` → the test fails on SQLite and MySQL |
| 11 | The e2e passes | no | confirmed | `playwright test e2e/git-repositories.e2e.ts --project chromium` → 1 passed |

**Overall:** met: an edit writes nothing when the connection changed after it was read, on all four databases, and the e2e passes. Remarks: a rotate-secret re-seal in the same moment refuses a name-only edit needlessly (safe; open it again); name and branch are last-writer-wins.

### Re-check

Witnessed: 2026-11-30 19:46 EST, by a fresh agent (blind). Commit: a066a697 + working tree (json-get.ts, json-get.test.ts, PLAN.md). Machine: macOS (Darwin 27.2.0), Node 26.13.1. A bug the owner found after task 7: GitHub's API answers 403 to a request without a User-Agent, so every GitHub repository read `unknown`.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `jsonGet` sends `user-agent: ronne-marketplace` unless the caller sets its own | no | confirmed | `json-get.ts:42` (caller's headers spread last); the new test checks both; putting back `headers: target.headers` → it fails |
| 2 | The real visibility read works for a public GitHub repository with no token | no | confirmed | probe: `visibilityRequests` + `jsonGet` + `visibilityFrom` on `https://github.com/anthropics/skills` → `200 public` |
| 3 | The user agent carries nothing about the instance or a person | no | confirmed | a fixed literal, from no config, host, user or version |
| 4 | Lint and the net and git unit tests pass | no | confirmed | 134 passed; `biome check` on the changed files clean |
| 5 | PLAN.md's Notes record it | no | confirmed | PLAN.md:106-108 |

**Overall:** met: a request without a User-Agent now gets one, a caller's own wins, the test fails without the fix, and the live read of anthropics/skills returns 200 and `public`.
