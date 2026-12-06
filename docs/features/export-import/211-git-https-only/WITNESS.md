# 211 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — https:// only, with the operator's list

Witnessed: 2026-12-06 17:45 EST, by a fresh agent (adversarial). Commit: 5aeacbc7. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `git-url.test.ts`, `import-source.test.ts` and `git-repositories.db.test.ts` pass on SQLite | yes | confirmed | `vitest run` on the three files → 3 files, 63 tests passed |
| 2 | `git-repositories.db.test.ts` passes on PostgreSQL, MySQL and MariaDB | yes | confirmed | `node scripts/test-db.mjs <postgres\|mysql\|mariadb> …git-repositories.db.test.ts` → 30/30 on each |
| 3 | `imports.git.test.ts` passes against the test Gitea | yes | confirmed | `vitest run --project git …imports.git.test.ts` → 21/21 |
| 4 | `checkGitUrl` refuses `http://` on any host not listed, and the tests catch it if the check goes | yes | confirmed | Probe: `http://github.com/o/r`, `HTTP://…`, `http:github.com/o/r`, `http:/github.com/o/r`, `http://github.com./o/r` → all `not https`; an empty list refuses `http://127.0.0.1` too. Mutation: the scheme check replaced by `if (false)` → 5 tests fail across the 3 files |
| 5 | A listed host may use `http://` on any port, in any case and with a trailing dot; look-alike hosts aren't listed | yes | confirmed | List `127.0.0.1, GitLab.Corp. ::1`: `http://GITLAB.CORP:9`, `http://gitlab.corp.`, `http://127.0.0.1:53000`, `http://[0:0::1]` → OK; `gitlab.corp.evil.example`, `evilgitlab.corp`, `127.0.0.2`, `[::ffff:127.0.0.1]`, `gitlab.corp%2eevil` → `not https`; `2130706433`, `127.1` → OK, because WHATWG URL rewrites them to 127.0.0.1 |
| 6 | A refusal for the address's shape keeps its own reason (the scheme is checked last) | yes | confirmed | `http://u@gitlab.corp/o/r` → `credentials in url`, `http://gitlab.corp/` → `no repository path`, `…?x` → `query or fragment`, `ftp:`/`git:`/`file:` → `not a url` |
| 7 | `RONNE_GIT_HTTP_HOSTS` is parsed as comma- or space-separated hosts in any case; unset or empty means no host | yes | confirmed | Unset or `""` → `[]`; `" Git.Corp. , 127.0.0.1\n[::1] "` → `git.corp, 127.0.0.1, ::1`. Spellings with a scheme, a port, Unicode or `*` never match: a refusal, never an opening |
| 8 | The git and import actions pass the operator's list; left out, no host | yes | confirmed | git `actions/git-repositories.ts:22` and `imports/actions/imports.ts:45` pass `parseAllowedHosts(config.gitHttpHosts)`; sources (201) reuse `importDeps`; without it, `NO_HOSTS` |
| 9 | Add, Edit and Test connection refuse an unlisted `http://` address with nothing written, audited or sent | yes | confirmed | `checkInput` checks before `requireReach`/`connect`; the db test asserts no targets, rows or audits, and fails under row 4's mutation |
| 10 | A stored `http://` row on an unlisted host is never connected to (push, import, visibility, Test connection, edit), and `needsHttps` is true | yes | confirmed | Checks before `deps.remote` (`gitRemoteFor`), `jsonGet` (`readGitVisibility`) and `connect`; listing the host at either check makes "stops connecting to one saved before…" fail. Sources go through `gitRemoteFor` too |
| 11 | Editing a stored `http://` row to `https://` fixes it, and the old token isn't kept or sent | yes | confirmed | db test "is fixed by editing…" → `needsHttps:false`, `token:"none"`, `credential: null`; `update` removes the token when the origin changes |
| 12 | Typed imports refuse an unlisted `http://`; the `owner/repo` shorthand is always `https://` | yes | confirmed | Parsed with the list before `deps.git.remote`; hard-coding the list makes "never fetches over http://…" fail; the shorthand builds `https://github.com/…` |
| 13 | No path makes a git client or asks a host API for an unlisted `http://` address, redirects included | yes | confirmed | Only `git-repositories.ts` and `imports.ts` build clients, from checked URLs; visibility APIs use the checked origin or fixed `https://api.*`. A listed host redirecting to another origin → `other origin`, and `jsonGet` doesn't follow; https→http is another origin. No push feeds (153 isn't built) and no job uses git |
| 14 | The refusal's words are in en, pt and fr | yes | confirmed | `GitUrlRefusedError`'s `notHttps` and `admin` `needsHttps` in all three |

**Overall:** met. Bugs: none found. Remark: an entry in the list is compared as typed (apart from case, a trailing dot and IPv6 brackets), so a scheme, a port or a Unicode name never matches; the install runbook now says to write a bare host, an IDN in its `xn--` form.
