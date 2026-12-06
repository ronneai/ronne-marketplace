# 211 — Git repositories and imports over https:// only

> Milestone: M25 · Depends on: 152, 154 · Design: [threat model §4.11](../../../security/threat-model.md)

## Goal

A git token, or an import's files, never cross the network in the clear: git repositories (152)
and imports (154) use `https://`, and plain `http://` only on a host the server's operator lists.
The 0.8.0 threat model found that a repository saved over `http://` sent its token unencrypted
(owner, 2026-12-06: refuse `http://`).

## Scope

**In:**
- `RONNE_GIT_HTTP_HOSTS`, the operator's list of git hosts that may use plain `http://`, read like
  205's `RONNE_SEARCH_HTTP_HOSTS` (names or addresses, comma- or space-separated, any case, any
  port).
- Git repositories: Add, Edit and Test connection refuse an `http://` address on a host not listed.
- A repository already saved over `http://` on a host not listed (before 211, or a host taken off
  the list) is never connected to: no push (153), no import (154), no Test connection, no
  visibility read. Admin › Settings › Git repositories marks it "Needs an https:// address".
- Imports from a typed address refuse `http://` on a host not listed. GitHub's `owner/repo` is
  `https://` already.

**Out:**
- Checking where an `https://` address points: any host stays allowed (owner, 2026-11-30).
- SSH remotes: Ronne still speaks git only over HTTP(S).
- Migrating saved addresses: Ronne can't know a host's `https://` address is the same repository.

## Behaviour

- **The check** (`checkGitUrl`, `server/net/endpoint.ts`): the shape first (a URL, no user name or
  password, no query or fragment, a repository path), then the scheme: `https://`, or `http://` on
  a listed host. The refusal says "The address must start with https://. The server's operator can
  allow http:// for a host in RONNE_GIT_HTTP_HOSTS." (`GitUrlRefusedError`, reason `notHttps`).
- **Every connection checks again.** The address is checked with the operator's list on save, on
  Test connection, before reading the visibility and before every push or import
  (`gitRemoteFor`), so a host taken off the list stops being reached at once. No git client is
  made and no host API is asked for an address that fails.
- **A saved `http://` repository** shows "Needs an https:// address: not connected to until you
  edit it." under its host. It can be removed. Editing it, even only its name, needs an
  `https://` address first. The new address is another origin, so the kept token isn't kept for it
  (152's rule): root types the token again. That token was sent in the clear before, so making a
  new one at the host is wise; the Documentation says so.
- **Tests and labs** list their plain-HTTP host: the end-to-end harness and the git tests list
  `127.0.0.1`, where the test Gitea answers.

## Edge cases

- `http://` on a listed host keeps working, on any port, whatever the case or a trailing dot.
- A host that only looks like a listed one (`gitlab.corp.evil.example`, `127.0.0.2`,
  `[::ffff:127.0.0.1]`) isn't listed.
- An address refused for its shape gets that reason, not the scheme's, so the scheme is the only
  thing left to change when it is refused.
- `RONNE_GIT_HTTP_HOSTS` empty or unset: no host may use `http://`.

## Documentation

- Website, Git repositories topic: *Adding a repository* says the address is `https://`; *Allowed
  addresses* says plain `http://` works only on a host the operator lists in
  `RONNE_GIT_HTTP_HOSTS`, and what a repository marked "Needs an https:// address" needs (a new
  address and its token again, best a new token). *When the connection fails* gains the refusal.
- Website, Imports topic: an address typed for an import is `https://`, or `http://` on a host
  the operator lists.
- Website, the environment variables (Install): the `RONNE_GIT_HTTP_HOSTS` row.
- `docs/runbooks/install.md`: the same row. `compose.yaml` passes the variable.
- In the app: the address hint and the tab's intro say HTTPS only; no new helper.

## Acceptance criteria

- [ ] An `http://` address on a host not in `RONNE_GIT_HTTP_HOSTS` is refused on Add, Edit, Test
  connection and a typed import, with nothing written, audited or sent (`git-url.test.ts`,
  `import-source.test.ts`, `git-repositories.db.test.ts`, `imports.git.test.ts`).
- [ ] A listed host may use `http://`, on any port and in any case; look-alike hosts aren't
  listed (`git-url.test.ts`).
- [ ] A repository saved over `http://` on a host not listed is marked on the tab and never
  connected to: no git client, no visibility request (`git-repositories.db.test.ts`,
  `git.test.tsx`).
- [ ] Editing it to `https://` fixes it, without its old token (`git-repositories.db.test.ts`).
- [ ] The end-to-end harness lists `127.0.0.1`, and `git-repositories.e2e.ts` sees the refusal for
  another host.
- [ ] The Documentation and inline helpers listed above say what the feature does now.

## Open questions

None.
