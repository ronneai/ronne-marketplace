# 211 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. https:// only, with the operator's list.** `[risky]` `checkGitUrl` takes the
  operator's hosts and refuses `http://` elsewhere (`not https`); `RONNE_GIT_HTTP_HOSTS` read in
  `config.ts` and passed as `GitDeps.httpHosts` by the git and import actions; every check in
  `git-repositories.ts` and `parseImportSource` uses it; `GitRepositoryView.needsHttps`; the
  error's words in en, pt and fr.
  *Done when:* `git-url.test.ts`, `import-source.test.ts` and `git-repositories.db.test.ts` pass,
  on SQLite and the three servers; `imports.git.test.ts` passes against the test Gitea; no path
  makes a git client or asks a host API for an `http://` address on a host not listed.
- [x] **2. The tab and the tests' hosts.** "Needs an https:// address" on the Git repositories
  tab; the address hint and intro say HTTPS; the end-to-end harness and the git tests list
  `127.0.0.1`; `git-repositories.e2e.ts` checks the refusal.
  *Done when:* `git.test.tsx` passes; `git-repositories.e2e.ts`, `imports.e2e.ts` and
  `sources.e2e.ts` pass.
- [x] **3. Documentation.** The install runbook's and the website's `RONNE_GIT_HTTP_HOSTS` row,
  `compose.yaml`, the website's Git repositories and Imports topics in en, pt and fr (ronne-web
  `docs/marketplace-211-git-https-only`), 152's spec, and the threat model.
  *Done when:* the last criterion holds; `pnpm docs:check` and the website's docs tests pass.

## Notes

None yet.
