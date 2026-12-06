# 152 — Git repositories and their credentials

> Milestone: M25 · Depends on: 136, 122, 090, 093, 098, 099 · Design: [MVP §3.3](../../../MVP/MVP.md#33-platform-renderers), [§12](../../../MVP/MVP.md#12-security-considerations), [§15](../../../MVP/MVP.md#15-decision-log) ("Git export") · Contracts: none changed

## Goal

Root links the instance to git repositories on GitHub, GitLab, Bitbucket, Azure DevOps or any git
host that speaks HTTPS, with a credential Ronne keeps encrypted, so the instance can push its items
there (153) and read private repositories to import from (154). Cursor and Codex take plugin
marketplaces only from a git repository (owner, 2026-10-29: "we need to set a git repo to use the
plugins/marketplace items"), and the instance is meant to serve any harness, so the repository is
the bridge. This feature is the connection only: what is pushed, and when, is 153.

## Scope

**In:**
- **Admin › Settings › Git repositories** (`?tab=git`, 122's tab strip), root only:
  - a list of repositories: name, host, branch, what it's used for (push, read or both), and its
    last result once 153 or 154 used it;
  - **Add**, **Edit**, **Remove** (asks first), **Test connection**.
- **A repository:**
  - a **name** (lowercase letters, digits and `-`, unique), shown in the list and the audit log;
  - the **URL**, `https://` on any host, the company's own network included (`http://` only on a
    host the operator lists in `RONNE_GIT_HTTP_HOSTS`, since [211](../211-git-https-only/SPEC.md);
    no `user:password@`, no query or fragment), normalised and stored as checked, never as typed;
  - the **host kind**, guessed from the URL and changeable: `github`, `gitlab`, `bitbucket`,
    `azure-devops` or `other`. It only chooses the help text and the user name sent with the token;
  - the **branch** (`main` by default);
  - the **use**: `push` (153), `read` (154) or both;
  - the **credential**: a user name where the host needs one, and a **token**, write-only. Never a
    password.
- **The token, write-only, as 136's key:**
  - sealed at rest with `server/crypto/sealed.ts` (AES-256-GCM, HKDF from `AUTH_SECRET`, its own
    `info` string), bound to the repository's id and the URL's origin, so a token typed for one host
    never goes to another, and a sealed value copied to another row doesn't open;
  - never shown again, never sent to the browser, never in the audit log or the logs; "Token set" or
    "No token", with **Replace** and **Remove**;
  - removed when the URL's origin changes, unless a new token is typed with the change;
  - re-encrypted by `rotate-secret` (098); one that no longer opens reads as "No token" with a notice.
  - Through 147's shared secrets store once it lands; until then, the same helper 136 uses.
- **A token without one:** `read` repositories may have none (a public repository).
- **Any git URL** (owner, 2026-11-30: "We should allow any GIT URL, while adding we can check if
  it reachable"): a company's own git server on its network is expected, so no address is refused
  for where it points.
  - **Checked on save:** adding a repository, or changing its URL, host kind, user name or token,
    connects first (Test connection's check) and saves only when the host was reached and took the
    credentials: "found" or "no branch yet"; otherwise the save is refused with the answer.
  - The token still goes only to the URL's origin (or the host's known API origin, below), and
    Ronne's git client follows no redirect to another origin.
- **Test connection:** lists the remote's references (git's smart HTTP `info/refs`), and says one of:
  "Reached <host>, branch main found", "Reached <host>; there's no branch main yet" (fine for
  `push`: 153 creates it), "The token was refused", "The repository wasn't found, or the token can't
  see it", "Couldn't reach <host>". Nothing is cloned and nothing is written. When the remote was
  reached, it adds the visibility: "The host says this repository is private" (or public, or
  internal), or "Ronne couldn't read whether this repository is private".
- **The git client:** `isomorphic-git` (MIT), in the web server's process, over HTTPS, wrapped in a
  `GitRemote` interface in `server/git/` so the domains never import it. Not the `git` program: it
  is GPL-2.0, which the dependency policy forbids in the image, and it isn't in the npm package or
  the bundles. Checked against the policy in task 2.
- **The repository's visibility, as the host reports it** (owner, 2026-11-23): a repository that
  holds a private workspace's items must be private, and git history can't take a push back, so
  Ronne asks the host instead of trusting a note in the Documentation.
  - Read through the host's API with the repository's own token, on save, on Test connection and
    before every push (153). Checked against each host's docs on 2026-11-30 (task 4b):
    - GitHub: `GET /repos/{owner}/{repo}` → `visibility` (`private` when it's missing), at
      `api.github.com`, `api.<name>.ghe.com` or an Enterprise Server's `/api/v3`; "Metadata: read",
      which every fine-grained token has;
    - GitLab: `GET /api/v4/projects/<encoded path>` → `visibility`; `read_api`;
    - Bitbucket Cloud: `GET api.bitbucket.org/2.0/repositories/{workspace}/{repo}` → `is_private`;
      repository read. Bitbucket Data Center isn't asked: `unknown`;
    - Azure DevOps: the repository's `project.visibility` (Code: read), or, when its answer leaves it
      out, the project's `visibility` (Project and Team: read).
    A refused token (401, 403, 404, or Azure DevOps' 203 sign-in page) or an answer Ronne can't read
    (one that contradicts itself included) records `unknown`; no answer at all, or the API down (a
    5xx), keeps the last value read. Changing the URL or the host kind forgets it: it's another
    repository.
  - Recorded as `private`, `internal` (GitLab and GitHub Enterprise: everyone signed in to the host),
    `public` or `unknown` (an `other` host, an API that refuses the token, or an answer Ronne can't
    read), with when it was read. Shown in the list and the dialog.
  - 153 decides what each value allows; 152 only reads and shows it. The API call goes to the same
    origin, or to the host's known API origin (`api.github.com`, `api.bitbucket.org`) for those that
    use one.
- **Audit:** `git_repository.created`, `.updated`, `.removed`, with the name, the host, the branch,
  the use and `tokenChange` (`set`, `replaced`, `removed`); never the token, never the URL's path
  beyond the host (it can name private projects only as much as the host does).
- **Backups** (099): the repositories go with the database; the backup runbook says a full backup can
  open their tokens, as it can 136's key.

**Out** (and where it goes instead):
- **SSH and deploy keys.** `isomorphic-git` speaks HTTPS only. Every host listed issues HTTPS tokens
  (GitHub fine-grained tokens, GitLab project access tokens, Bitbucket and Azure DevOps access
  tokens). No SSH for now (owner, 2026-10-29); a later feature if asked.
- **OAuth apps and GitHub Apps** ("Connect with GitHub"). A token typed by root first; an app per host
  later, if asked.
- **Repositories set up by workspace admins.** Root only (owner, 2026-11-23), revisited after 116
  and 170 (tokens limited to workspaces and scopes) and 178 (workspace policies), where root could
  allow it per workspace by a policy.
- **Creating the repository on the host.** Root creates it there; Ronne pushes to it.

## Behaviour

**Adding a repository.** Root types the name, URL, branch, use and token, presses Test connection if
they like, and saves. The save checks the URL, seals the token and records the audit event. The help
beside the token field says, per host kind, which token to make and the least it needs:
- GitHub: a fine-grained token for that one repository, **Contents: read and write** (read only for
  `read`);
- GitLab: a project access token, `write_repository` (`read_repository` for `read`), and
  `read_api`, without which GitLab won't say whether the project is private (checked 2026-11-30:
  a repository scope alone can't call the API);
- Bitbucket: a repository access token with **Repositories: write** (read), sent as `x-token-auth`
  (app passwords stopped working on 2026-06-09; an API token works with the account's user name);
- Azure DevOps: a personal access token, scoped to the organisation, with **Code: read & write**
  (read), and **Project and Team: read**, for when the repository's answer doesn't say the
  project's visibility;
- other: whatever the host issues for git over HTTPS.

**Using it.** 153 and 154 ask the `git` service for a repository by id and get a `GitRemote` with the
token opened in memory for that run only. The service checks the URL again first; a refused one fails
the run with `url refused`.

**Removing it.** Deletes the row and the sealed token. What 153 pushed stays on the host; imports
(154) keep their recorded source.

## Edge cases

- **`AUTH_SECRET` changed by hand:** the token no longer opens; the tab says "The stored token can't
  be read: enter it again", and 153 and 154 fail with `token unreadable` until then.
- **A restore onto another instance** (099): the same, unless its `AUTH_SECRET` came with it.
- **The host is renamed in the URL** (another origin): the token is removed unless typed again.
- **Two roots save at once:** the last one wins; each save is audited.
- **A token that expires on the host:** Test connection and the next push say it was refused; the
  list shows the last result.
- **The data download** (104): never; it's an instance setting.
- **The repository is made public on the host later:** the next read (Test connection, or 153's
  check before a push) records `public`; 153 stops the push when a private workspace is in it.
- **The host's API is down but git works:** the visibility reads `unknown` for that run; the last
  value read stays shown with its time.

## Data

- A migration: `git_repositories` (`id`, `name` unique, `url`, `host_kind`, `branch`, `use`,
  `username`, `token_enc` nullable, `visibility` (`private`, `internal`, `public` or `unknown`),
  `visibility_read_at` nullable, `created_by`, `created_at`, `updated_at`), on all three databases.
- Nothing new in the audit log's shape.

## Documentation

- **Git repositories**, a new topic in the Administration group (`git-repositories`): what they're
  for (pushing plugin marketplaces, 153; importing, 154), adding one (`add`), which token per host
  (`tokens`), the addresses Ronne takes and the check on save (`network`), Test connection's answers
  (`troubleshooting`), the visibility Ronne reads from the host and what it allows (`visibility`),
  and that a full backup can open the tokens.
- **Backups** (`backups`): the tokens, as 136's key.
- **Helpers:** the tab's "What are these for?" → `git-repositories`; the token field's "Which token
  do I need?" → `git-repositories#tokens`.
- `apps/web/src/components/help/topics.ts` and ronne-web's `topics.ts` gain the topic together.

## Acceptance criteria

- [ ] Root adds, edits, tests and removes repositories in the tab; nobody else sees the tab or its
  actions (server checks, not only hidden buttons).
- [ ] The token is stored only sealed and bound to the repository and its origin, and is never
  returned to the browser, written to the audit log or logged; tests show a token set through the
  tab is absent from the page props, the action's response, the audit metadata and the log lines.
- [ ] Any `https://` git URL is taken, internal hosts included (`http://` only on a host in
  `RONNE_GIT_HTTP_HOSTS`, 211); one that carries
  credentials, a query or a fragment is refused; a save that adds a repository or changes its URL,
  host kind, user name or token is refused unless the connection check reaches the host and the
  credentials are taken.
- [ ] Changing the URL's origin removes the kept token unless a new one is typed.
- [ ] `rotate-secret` re-encrypts the tokens; one that no longer opens reads as "No token".
- [ ] Test connection answers each of its five lines, tested against a local git server.
- [ ] The visibility is read on save, on Test connection and through the service 153 calls, from
  each host kind's API (tests against recorded answers for the four hosts), and reads `unknown` for
  `other`, a refused token, an unreadable answer or an unreachable API; the token goes to no other
  origin.
- [ ] `isomorphic-git` passes the dependency policy checklist, and `pnpm licenses:check` passes.
- [ ] The tab is in English, Portuguese and French, and passes the phone sweep.
- [ ] The Documentation and inline helpers listed above say what the feature does now.

## Decisions

1. **HTTPS tokens, through `isomorphic-git`, not the `git` program** (Claude, 2026-10-29): the
   program is GPL-2.0 and would have to be installed in the image, the npm package and the bundles;
   `isomorphic-git` is MIT, pure JavaScript, and runs wherever the server does.
2. **136's sealing, reused** (Claude): one reviewed implementation, already re-keyed by
   `rotate-secret`.
3. **Root only** (Claude; confirmed by the owner, 2026-11-23): a repository credential can publish
   under the company's name; workspace admins choose what of theirs goes out (153), not where.
   Revisited after 116, 170 and 178.
4. **The host's word on visibility, not the Documentation's** (owner, 2026-11-23): a private
   workspace's items pushed to a public repository can't be taken back, so the visibility is read
   from the host and 153 refuses on it.

5. **Any git URL, checked by connecting on save** (owner, 2026-11-30): a self-hosted Ronne sits
   beside the company's own git server, so 136's address checks and `RONNE_GIT_HOSTS` (tasks 3 to
   6) are dropped for git; instead a save connects first and keeps only a repository Ronne reaches
   with the credentials given. The trade-off, accepted: a root session can make the server connect
   to any address it can reach, its own and the cloud metadata service included, as it can for a
   repository on the company network. The token still never leaves the URL's origin.

## Open questions

None.
