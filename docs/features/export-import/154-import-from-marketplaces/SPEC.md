# 154 — Import items from other marketplaces

> Milestone: M26 · Depends on: 152, 037, 038, 040, 043, 051, 010, 135, 137, 014 · Design: [MVP §14.5](../../../MVP/MVP.md#145-decided-out-of-scope-for-now) (import comes off the list), [§12](../../../MVP/MVP.md#12-security-considerations), [§15](../../../MVP/MVP.md#15-decision-log) ("Import") · Contracts: [`docs/spec/native-readers.md`](../../../spec/native-readers.md) (a new section: repositories)

## Goal

A person brings a skill, agent, command, rule or MCP server that someone published elsewhere into
the instance, as a **draft** that goes through the same review and scan as anything written here
(owner, 2026-10-29: "import skills from different marketplaces, like skills.sh, Vercel as well").
Ronne records where it came from, at which commit and under which licence, and refuses what its
author didn't allow anyone to reuse.

## What the sources are (checked 2026-10-29, again 2026-11-30)

- **skills.sh and Vercel are one source.** skills.sh is the directory Vercel runs for its open
  `skills` CLI (`npx skills add`, MIT; 1.9.1 on 2026-11-30); Vercel's docs list Vercel's own skills
  by linking to skills.sh. Most entries are a skill folder (`SKILL.md`) in a **git repository**,
  named `owner/repo/skill`, mostly on GitHub. Since 2026-11 two other kinds exist: *well-known*
  sources (a website's `/.well-known/agent-skills/index.json`, not git) and *packs*
  (`skills.sh/p/<id>`, collections whose public skills point back to their repository). skills.sh
  caches snapshots of skill files, but its terms say it doesn't own, host or relicense them.
- **Where the CLI looks** (`vercel-labs/skills`, `src/skills.ts`): the repository's root (a
  `SKILL.md` there is the one skill), `skills/` (and `.curated`, `.experimental`, `.system`), about
  60 tool folders (`.agents/skills`, `.claude/skills`, `.github/skills`, `.cursor` and others' own),
  the folders a root `skills.sh.json` lists under `paths` (new 2026-10-28), each walked three levels
  deep, and the plugins a `.claude-plugin/marketplace.json` or `plugin.json` names. It takes GitHub,
  GitLab (self-hosted too), Azure Repos and any git URL.
- **skills.sh's search** has two faces. The CLI calls `GET https://skills.sh/api/search?q=…`
  (`SKILLS_API_URL` overrides it): unauthenticated, undocumented, answering `{skills: [{id, source,
  skillId, name, installs}], …}`; skills.sh's `robots.txt` disallows `/api/`, and its terms allow
  "reasonable use" with per-IP limits. The documented API (`/api/v1/`, since 2026-11) needs a Vercel
  OIDC token, which only an app on Vercel gets. So a self-hosted Ronne can only use the
  undocumented one: optional, off by default, and read as unavailable when its answer changes
  (below).
- **Licences:** neither skills.sh nor the Agent Skills format requires one; `SKILL.md` may say
  `license:` (optional in the Agent Skills specification: "License name or reference to a bundled
  license file"), and repositories usually carry a `LICENSE` file.
- **Plugin marketplaces** are git repositories too: Claude Code's `.claude-plugin/marketplace.json`,
  Codex's `.agents/plugins/marketplace.json` with `.codex-plugin/plugin.json`, Cursor's
  `.cursor-plugin/marketplace.json` (its docs moved to "Grok Build Plugins", the format unchanged),
  and the Agent Plugins standard's root `plugin.json` (1.0.0, 2026-07). Codex's public plugins also
  live in a central directory that isn't git; that one isn't imported.

So one importer covers them all: **import from a git repository**. skills.sh itself isn't used
(decision 6): its skills are git repositories, imported by their URL or `owner/repo`.

## Scope

**In:**
- **Import** (`/import`, linked as "Import from a repository" on the New item page that + Propose item
  opens), for anyone who may create
  drafts, when root has turned imports on:
  1. **Where from:** a repository URL or `owner/repo` (GitHub's shorthand), with an optional branch,
     tag or commit (a commit some branch points at: a shallow fetch reaches no other) and a path
     inside it; or one of root's `read` repositories (152), for a private one, on its own branch
     unless a ref is given. Either way the host
     must be on root's list (decision 5).
  2. **What's there:** Ronne fetches the repository (a shallow clone through 152's `GitRemote`, with
     limits) and lists what it found, by type, read with the export readers (038, 040, 043) at the
     same places the `skills` CLI looks, and plugin folders listed in a marketplace file. Each row
     says its **licence** and whether it can be imported, and under it what the match set aside
     (decision 8): the licence file's copyright lines and any words that took the place of the
     licence's usual ones ("Copyright 2026 Jane Doe, Hobby Projects Alone"; "In place of *the
     authors*: the authors for hobbyists alone").
  3. **Into:** the scope (as export, 038: any scope the person may propose in), the names (taken from
     the source, editable), and the items to take.
  4. **Import:** one draft per item, as the person, with its files, its description (the source's;
     asked when there's none, 053) and its dependencies when the source names others imported at the
     same time (041's rule). A draft of the same item from the same source is updated instead (051).
- **Licences:**
  - found from the item's own say: its `license:` (an SPDX expression; one that only names a file
    in its folder, as in `Complete terms in LICENSE.txt`, means that file) and the `LICENSE`,
    `LICENSE.md`, `LICENSE.txt` or `COPYING` in its folder (any case); only when the item has
    neither, the one at the repository's root, which then also travels with an item whose
    `license:` names the same licence;
  - a file is matched to an SPDX id by its text, word for word but for whitespace, punctuation,
    and the title and copyright lines above it, against the 23 licences Ronne knows (decision 7):
    not a guess, anything else is "unknown". Nothing that restricts may hide in what's set aside: a
    title line may only name the licence it's above; a copyright line is only years and names
    (capitalised words, "and contributors", an address), never a clause; the words a licence
    leaves open (a holder's name, a blank in an appendix) can't hold a word that restricts or
    makes a clause ("not", "only", "commercial", "whose", "requires"); and a file with invisible
    characters or letters of another script than Latin is unknown, so a holder's name in another
    script needs a permission note;
  - `OR` in an expression is fine when either is on the list, `AND` only when both are; GPL-3.0's
    `-only`, `-or-later` and `+` forms are one entry on the list, and the draft records the form
    the author wrote;
  - **root's list** of licences that allow reuse, in Admin › Settings › Imports: by default MIT,
    Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, Unlicense, CC0-1.0, CC-BY-4.0; SPDX ids, one
    at a time, never an expression, SPDX's `NONE` or `NOASSERTION`, or an exception (they're never
    allowed when an item names them either);
  - an item whose licence is unknown, missing or not on the list **can't be imported**, with the
    reason ("No licence found: its author hasn't allowed reuse", "GPL-3.0 isn't on this instance's
    list"), **except by root with a permission note** (below);
  - by default the list leaves out non-commercial licences (CC-BY-NC and the like), which forbid a
    company's use, and copyleft ones (GPL, AGPL, CC-BY-SA), whose conditions pass to everyone the
    content is copied to; root may add them, and the tab says what each kind means;
- **Permission notes, root only** (owner, 2026-10-29): for an item without a licence on the list,
  root can still import it by recording the permission the instance has:
  - **who** gave it (the author or the rights holder, as typed), **how** (by email, a written
    agreement, a public statement), the **text** of the permission, and optionally **proof**: a link
    or an attached file (PDF, image or text, at most 5 MiB, its type read from its bytes, never its
    name, kept in storage beside the draft);
  - root confirms "I have permission to copy and distribute this content in this instance";
  - recorded in `item_imports` with the note, who recorded it and when, and audited
    (`item.import_permission`);
  - the review page and the item page show a risk flag, *Unlicensed — permission recorded*, with
    the note; the proof is a download on the review page, for root and the workspace's moderators
    and admins only (the item page shows the note, never the proof);
  - **not pushed to git repositories** (153) unless root turns that on for the item, as a separate,
    audited choice: a permission to use inside the company isn't always a permission to publish
    (the rule and its audit are built here; the switch on the screen comes with 153, which pushes);
  - the permission covers the **commit imported**; a later upstream change (155) needs root to
    confirm the permission again before it comes in;
  - imported again with a new note, the new one replaces it (root's push allowance and any
    withdrawal start again); imported again under a licence the list allows, the old note stays on
    record, withdrawal and all, and no longer applies;
  - the proof is served as a download, as the type its bytes read (`text/plain` for text), never
    shown inline, with `X-Content-Type-Options: nosniff`;
  - the licence file is copied into the draft's files and the manifest's `license` is set to the id,
    so the notice the licence asks for travels with every version; with no licence, or one that
    can't be read, `license` is SPDX's `NOASSERTION` (never the instance's default);
  - withdrawn by root when the author asks (*Withdraw permission* on the review page, confirmed
    first): the flag says *permission withdrawn* and the item is never pushed again; deprecating or
    yanking its versions is root's next step (016).
- **Provenance**, recorded with each draft and kept on every version released from it: the source
  (normalised URL, never a token), the path, the ref asked for, the **commit**, the licence id and the
  licence file's sha256, what its match set aside (decision 8), who imported it and when. Shown on
  the review page (a line above the files: "Imported from github.com/acme/skills, skills/pdf at
  3f2a9c1, MIT", with the set-aside lines under it) and on the item page's Overview.
- **Review and scan:**
  - an imported draft is a draft: the person submits it, a moderator reviews it, 135 scans it and
    137's gate applies, as for any other;
  - a **risk flag** (014), *Imported*, on every revision with provenance, so reviewers read it as
    third-party content;
  - when the scan is off, or doesn't scan the item's type, the flag says "Not scanned: the security
    scan is off on this instance".
- **Admin › Settings › Imports** (`?tab=imports`), root:
  - **On / Off** (off by default: it fetches from the internet);
  - **Who may import:** everyone who may create drafts, moderators and admins, or root only;
  - **Hosts:** the hosts imports may fetch from, `github.com` and `gitlab.com` by default; any other
    must be added. Root's list decides: a host on it is fetched wherever it points, the company's
    own git server included, with no address checks; a host off it never is (decision 5);
  - **Licences:** the list above;
  - **Permission notes:** on by default for root only; root can turn them off.
- **Limits:** a repository of at most 50 MiB fetched and 5,000 files; each item within 037's package
  limits; no submodules, no LFS objects (their pointer files are left out with a warning), no
  symbolic links (left out with a warning); 20 imports per person per hour, as 037 limits uploads,
  and 60 looks at a repository.
- **Audit:** `item.imported` per draft (source host and path, commit, licence, scope, name), and the
  settings' changes (`settings.imports_changed`).

**Out** (and where it goes instead):
- **Following the source's changes.** 155.
- **Browsing what root's registered repositories hold, and importing from there.** [201](../201-browse-import-sources/SPEC.md).
- **Importing from another Ronne instance.** That's federation (§14.1), with release signing first.
- **`rmk import` and an MCP tool.** The web first; a person can already `npx skills add` and then
  `rmk export` (038). Later, if asked.
- **Registries that aren't git** (npm packages, tarball URLs). Later, if asked.
- **Bulk import of a whole marketplace without choosing.** The person picks the items.

## Behaviour

**Fetching.** The server fetches the ref (default branch when none) shallowly into a private
temporary git folder under the data directory (`imports-tmp/`), reads the commit's files from git's
objects without writing them, and deletes the folder when the run ends, whatever happens; a folder
older than an hour is a crash's, removed at start and before each fetch (a younger one may be
another replica's run). Nothing from the repository runs: no hooks, no scripts, no
package installs; a symbolic link is never written or followed, and a submodule is never fetched.
Importing fetches the ref the person looked at again, and refuses if it moved since. Each import
counts once against the 20 an hour, and each look at a repository against 60 an hour of its own.
The same item imported again from the same source, into the same scope and name, updates its draft;
under another name or scope it makes a new one.

**Reading.** The readers are 038's, 040's and 043's (`packages/core/src/read`), pointed at the
fetched folder instead of the person's machine; a new reader section in `native-readers.md` lists
the places looked at and how a plugin folder (`skills/`, `agents/`, `commands/`, `.mcp.json`) maps to
types. What a reader can't read is listed with the reason and not imported.

**Names.** The source's name (`pdf`) becomes `@<scope>/pdf`; a clash with an existing item in the
scope is shown, and the person renames or picks another scope.

## Edge cases

- **The repository is private and no `read` repository covers it:** "Couldn't read this repository:
  ask root to add it under Git repositories."
- **A licence file and a `license:` that disagree:** the stricter reading wins: the item can be
  imported only if both are on the list.
- **A repository with one licence and an item folder with another:** the item's own wins.
- **The same item imported twice by two people:** two drafts; the name clash shows at submit as for
  any two drafts.
- **A host taken off root's list:** its provenance stays; new imports from it are refused.
- **The source adds a licence on root's list later:** the permission note stays on record, the flag
  becomes *Imported* only, and 155 follows it as any other.
- **A permission withdrawn** (the author asks): root deprecates or yanks the versions (016), as for
  any item that must go; the note records the withdrawal date. The incident runbook (098) says so.
- **A user other than root** sees "This item has no licence this instance accepts: ask root" with
  the reason, and no way to add a note.

## Data

- A migration: `item_imports` (`id`, `submission_id`, later `version_id` once released, `source_url`,
  `source_path`, `ref`, `source_commit` (`commit` is reserved in MySQL), `license`, `license_sha256`, `license_set_aside` (the set-aside
  lines, a JSON list), `imported_by`, `imported_at`, and for
  a permission note `permission_from`, `permission_how`, `permission_text`, `permission_url`,
  `permission_file_key`, `permission_by`, `permission_at`, `permission_withdrawn_at`,
  `push_allowed_at`), on all three databases.
- `instance_settings`: `imports_enabled`, `imports_who`, `imports_hosts`,
  `imports_licenses`, `imports_permission_notes`.
- Contracts: `docs/spec/native-readers.md` gains the repository reader; the manifest is unchanged
  (`license` already exists).

## Documentation

- **Importing items**, a new topic in the Publishing group, before Exporting (`import`): what can be imported and from
  where (`sources`: git repositories, Agent Skills repositories such as those skills.sh lists, plugin
  marketplaces), licences and why
  some items can't come in (`licences`), permission notes for unlicensed items (`permission`), what's recorded (`provenance`), and that imports are
  reviewed and scanned like anything else (`review`).
- **Settings** (`settings#imports`): the Imports tab.
- **Submitting and review** (`review#imported`): the *Imported* risk flag and the provenance line.
- **Helpers:** on the import page's *What's there*, "Why can't I import this one?" → `import#licences`
  (`import-licences`); on the Imports tab, "What does turning imports on do?" → `settings#imports`
  (`settings-imports`); on the review page's provenance, "Where did this come from?" →
  `import#provenance` (`import-provenance`).
- `apps/web/src/components/help/topics.ts` and ronne-web's `topics.ts` gain the topic together.

## Acceptance criteria

- [ ] With imports on, a person imports a skill from a public repository on the local git server, and
  a draft appears with its files, licence file, `license` and provenance; with imports off, the page
  and the action refuse.
- [ ] The import page and the review page show what each licence match set aside (decision 8).
- [ ] An item without a licence, with an unknown one, or with one off root's list can't be imported,
  with the reason; tests cover each licence-finding rule.
- [ ] Root, and only root, can import such an item with a permission note; the note, its proof and
  who recorded it are stored and audited; the *Unlicensed — permission recorded* flag shows; the
  item is left out of git pushes until root allows it; an upstream change waits for root to confirm
  again.
- [ ] Imported drafts are reviewed and scanned like any other, and every revision with provenance
  carries the *Imported* flag.
- [ ] Only root's hosts are fetched from (an internal one once root lists it), a URL has 152's shape
  checks, and a private repository is read only through a `read` repository.
- [ ] The size, file-count, submodule, LFS and symbolic-link limits hold, and the temporary folder is
  removed after success, failure and a restart.
- [ ] Nothing from the repository is executed (a test repository with hooks and scripts shows it).
- [ ] Provenance shows on the review page and the item page, and never holds a token.
- [ ] The screens are in English, Portuguese and French, and pass the phone sweep.
- [ ] The Documentation and inline helpers listed above say what the feature does now.

## Decisions

1. **Import from git** (Claude, 2026-10-29, from the vendor check): every marketplace named stores
   its items in git repositories, so one importer covers them.
2. **Imports are drafts** (Claude, 2026-10-29): reviewed and scanned like everything else; there is no
   way around review.
3. **No reusable licence, no import, unless root records a permission** (owner, 2026-10-29, option
   B of Claude's three): root's list decides what's reusable (without non-commercial and copyleft
   licences by default; CC-BY-4.0 on it, its attribution given by the provenance line and the kept
   licence file), and the licence file travels with the item. An unlicensed item comes in only with
   root's permission note, flagged, and isn't published to git without root's separate choice.
4. **Off by default** (Claude): the server fetches from the internet only when root says so.
5. **Root's host list decides, with no address checks** (owner, 2026-11-30, after 152's decision
   5): only a host root lists is fetched, and root listing one, an internal GitLab say, is the
   opt-in. A URL keeps 152's shape checks (no credentials, query or fragment).
6. **No skills.sh** (owner, 2026-11-30, from the re-check): the only search a self-hosted Ronne can
   call is skills.sh's undocumented `/api/search`, which its `robots.txt` disallows; the documented
   API needs a Vercel token. Ronne neither searches skills.sh nor reads its links: a skill it lists
   is imported from its git repository, by URL or `owner/repo`.
7. **Licence texts from their stewards** (owner, 2026-12-01, from task 2): the SPDX licence list
   states no licence for its data, so the texts aren't taken from it. The long ones are copied
   verbatim from apache.org, gnu.org, creativecommons.org, mozilla.org, unlicense.org and
   boost.org (`pnpm data:licence-texts`, their addresses and sha256 recorded, refreshed at each
   release); the short permissive ones (MIT, MIT-0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, Zlib)
   are written in the code from the Open Source Initiative's copies. The ones Ronne knows are the
   nine defaults plus MIT-0, Zlib, BSL-1.0, MPL-2.0, LGPL-2.1, LGPL-3.0, GPL-2.0, GPL-3.0,
   AGPL-3.0, CC-BY-SA-4.0, CC-BY-NC-4.0, CC-BY-NC-SA-4.0, CC-BY-ND-4.0 and CC-BY-NC-ND-4.0; a
   `license:` may still name any other SPDX id, which root can list.
8. **Show what a licence match sets aside** (owner, 2026-12-01, from task 2's witness): a matcher
   has to set aside what differs in every repository, the copyright lines and the holder's name in
   sentences such as MIT's "IN NO EVENT SHALL THE AUTHORS … BE LIABLE", and no rule can tell a name
   from a restriction written in ordinary capitalised words ("Jane Doe, Hobby Projects Alone").
   Ronne refuses what it can tell (restricting or clause words there, a second sentence, invisible
   or look-alike characters, a title naming another licence) and shows the rest beside the licence,
   on the import page and the review page, so a person reads it; the licence file travels with the
   draft, which is reviewed.

## Open questions

