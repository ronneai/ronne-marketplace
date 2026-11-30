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
