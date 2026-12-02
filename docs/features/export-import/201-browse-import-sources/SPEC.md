# 201 — Browse import sources

> Milestone: M26 · Depends on: 154, 152 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Import") · Contracts: [`docs/spec/native-readers.md`](../../../spec/native-readers.md) (repositories, from 154)

## Goal

People who may import can **see what root's registered repositories hold** and import from there,
instead of knowing a repository's address first (owner, 2026-12-01: "under governance & review, can
we have an option for external repos (registered on git repository) so we can see the items and
eventually import them"). Today import is reachable only from a line on the New item page, and a
registered repository is only a choice in its first step.

## Scope

**In:**
- **External sources** (`/sources`; owner, 2026-12-02: the sidebar entry and the page say the
  same), a page under **Governance & reviews** in the sidebar, after Submissions, shown only while imports are on (154) and to whom root's *Who may import* allows
  (owner, 2026-12-01: the same people as import; they see private repositories' contents too):
  - one row per repository root linked with the `read` use (152): its name, host and path, branch,
    when it was last read and at which commit, and what it holds (how many items by type, how many
    can be imported, how many are already here);
  - nothing to show: "No repositories to import from yet. Root adds them under Admin › Settings ›
    Git repositories, with the Read use." (root sees a link there).
- **A source** (`/sources/<repository id>`): the items the repository holds, read as 154's step 2
  reads them, one row each, with its type, name, path, licence and a state:
  - **Can be imported**;
  - **Can't be imported**, with 154's reason (no licence, a licence off the list, one that can't be
    read; root sees that a permission note would let it in);
  - **Imported**, with a link to the draft, submission or item it became, and **Update
    available** (named by the owner, 2026-12-02) when the item's own files at the source differ
    from those imported, as of the source's last read (Refresh reads it again); such an item stays
    tickable, and importing it again into the same scope and name updates its draft while it's
    still editable (154): each import
    records a fingerprint of them (owner, 2026-12-02), so a change elsewhere in the repository
    doesn't count; items imported before 201 have none and never show it (155 later follows
    these);
  - filters by type and state, and a search by name or path, for a repository with many items.
- **Import from a source:** tick rows that can be imported (or, for root, rows a permission note
  would let in) and press **Import…**. It opens `/import` at step 3 (*Into*) with that repository
  and those items chosen; everything from there is 154's: scope, names, permission notes, drafts,
  provenance, audit, limits.
- **The last listing is kept** per repository: the commit, when it was read, and each item's type,
  name, path, licence id, licence file sha256 and what its match set aside. A source's page shows it
  without fetching. **Refresh**, on the right of the source's name with when it was last read
  under it, fetches again (one of 154's 60 looks an hour, per person); a source never read is read
  when first opened. Beside the source's name, a bare icon (as the sidebar's Documentation) opens
  the repository on its host in a new tab (its address without `.git` or any credentials). Each
  item's path has the same icon after it, opening the item itself at the source's branch (a skill's folder,
  any other item's file) on GitHub, GitLab, Bitbucket and Azure DevOps; on another host there is
  none, as its addresses can't be known. Whether an item can be imported is worked out when the
  page is shown, against root's licence list as it is then, never stored.
- Links: the New item page's "Import from a repository" line also names External sources, and
  `/import`'s step 1 links to it, when there are any.

**Out** (and where it goes instead):
- **Public repositories nobody registered.** Root registers a public one under Git repositories
  with the Read use and no token (152 allows it); otherwise `/import` by URL, as now.
- **Reading on a schedule.** A source is read when someone opens or refreshes it. 155 adds a daily
  check for items already imported.
- **Importing without the Into step** (a scope chosen for everything in advance). Later, if asked.
- **skills.sh search.** Still out (154, decision 6).

## Behaviour

**Who sees what.** The sidebar entry, the pages and their actions check the same thing as
`/import`: imports on and the person allowed by *Who may import*. When imports are off or the
person isn't allowed, `/sources` and `/sources/<id>` show 154's *ImportUnavailable* message and no
repository names. A repository that isn't `read` (push only), or no longer exists, is "Not a
source", the same whether it never existed or the person can't see it.

**Reading.** A refresh goes through 154's reader with the repository as the source (its own token,
its branch, 154's limits and the hosts list): a host taken off root's list can't be refreshed, and
the source says so. A failed read keeps the last listing and says why and when ("Couldn't read this
repository at 10:42: the host refused the token"). Two refreshes of the same repository at once
read it once; the second waits for the first's listing (each still counts as a look). A source
whose first read failed isn't read again on opening: Refresh reads it.

**The stored listing.** A new table, `import_source_listings`: the repository id (unique), the
commit, when it was read and by whom, the error of the last failed read and when, and the rows as
JSON (type, name, path, licence id, licence file sha256, what was set aside). Changing a
repository's URL, host kind or branch (152), or taking its Read use away, forgets its listing (a read
still running then keeps nothing, and its Refresh says so); deleting the repository deletes
it. *Imported* and *Update available* come from `item_imports` (154), matched by source URL
(with or without `.git` or a closing `/`) and path (an MCP server's with `#name`), read at the
source's branch or with no ref named, never stored here. An import shows only to whom may see its
draft, as the review page decides: the person who imported it, and, once it isn't a draft,
whoever reviews in its workspace. Each import keeps the **fingerprint** of the item's own files
(`item_imports.source_fingerprint`, a sha256 of each file's path, length and bytes; an MCP server's
entry in its config), and the listing keeps each item's: *Update available* is the two
differing.

**The handoff to `/import`.** `/import?source=<repository id>&item=<key>&item=…` opens at step 3
with those items ticked, the repository chosen and its name said. An item is named by 154's key
(its type, path and, for an MCP server, `#name`), as several MCP servers share one path. The server
reads the repository's stored listing again (or fetches when there is none, one look) and checks
every key is in it and can be imported by this person (a licence on the list, or root with
permission notes on); a key that isn't is left out with a notice saying why ("not in the source's
last listing", "no licence this instance accepts", or the source not read yet or its last read
failed, with a pointer to External sources), never trusted from the URL; the notices go once the person
looks at something else. At most 500 items are handed over at once (the rest: "more than 500
items at once"); a key longer than 1,024 characters isn't one ("not an item of this source"),
shown cut short. The import itself reads the repository again, as 154's does, and refuses
if it moved since the listing ("The repository changed since you looked").

**Audit.** Importing is audited as 154 does (`item.imported`). Reading a source isn't audited, as
`/import`'s step 2 isn't.

## Edge cases

- **A repository with thousands of items:** the rows are paged (50 a page) with the filters and
  search; the counts on `/sources` come from the stored listing.
- **Root removes the Read use, or deletes the repository, while someone has its page open:** the
  next action says "Not a source" and the listing is gone.
- **Root changes the licence list:** the next page view shows the new states; no refresh needed.
- **An item renamed or moved at the source:** it's a new path; the old one shows as imported with
  no row in the listing, under "No longer in the repository" at the end of the list.
- **The same repository registered twice** (two branches): two sources, one listing each.
- **The person's 60 looks an hour are spent:** Refresh is refused with 154's message; the stored
  listing still shows.

## Documentation

- The website's **Import** topic (`import`): a new section, **External sources** (`#browse`, as
  `#sources` is the topic's first section): what the page shows, who sees it, the states,
  refreshing, and importing from there. `topics.ts` here and in ronne-web get the section.
- The **Git repositories** topic's first section (`git-repositories`): one sentence that a
  repository with the Read use appears under External sources.
- Inline helpers: on `/sources`, beside the title, "What are external sources?" → `import#browse`.
- The New item page's "Import from a repository" line names External sources.

## Acceptance criteria

- [ ] External sources is in the sidebar under Governance & reviews only while imports are on and for the
  people *Who may import* allows; the pages refuse everyone else with no repository names.
- [ ] `/sources` lists every `read` repository, with its last read, commit and counts; a push-only
  one isn't listed.
- [ ] A source shows each item with its licence and state (can, can't with why, imported with a
  link, update available), filtered and searched, paged at 50.
- [ ] The listing is stored and shown without fetching; Refresh fetches and counts against the
  60 looks an hour; a failed read keeps the last listing and says why.
- [ ] Changing a repository's URL, host kind or branch, or taking its Read use away, forgets its
  listing; deleting it deletes it.
- [ ] Whether an item can be imported follows the licence list at view time.
- [ ] Import… opens `/import` at step 3 with the ticked items; the server checks each item against
  the listing and permissions, and leaves out what isn't allowed with a notice.
- [ ] Works on SQLite, PostgreSQL, MySQL and MariaDB.
- [ ] Every word on the new screens is a message in en, pt and fr.
- [ ] The Documentation and inline helpers listed above say what the feature does now.

## Open questions

- **The name:** decided (owner, 2026-12-02): *External sources*, in the sidebar and on the
  pages and links (the address stays `/sources`).
- **Imported items from repositories that aren't registered** (imported by URL): a section on
  `/sources` listing them by repository, read only? Default: not in this feature.
