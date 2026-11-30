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
