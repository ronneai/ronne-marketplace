# 142 — Search index in the server

> Milestone: M22 · Depends on: 018, 019, 079, 093, 114, 118 · Design: [MVP §9.4](../../../MVP/MVP.md#94-database) ("Search"), [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Search") · Contracts: [MVP §11](../../../MVP/MVP.md#11-rest-api-sketch-apiv1) (`GET /api/v1/items?q=` ranked, with `matches` and `sort=relevance`)

## Goal

Today the catalogue finds items with a case-insensitive `LIKE` on the name, scope, description and
keywords (`db/search.ts`, MVP §9.4), which knows nothing about relevance, typos or how words are
written. The owner wants a search that finds any content of any item, with the engine shipped
inside Ronne: no new Docker image, no second process (owner, 2026-10-29). Items are searched in one
place, the catalogue, and the same search answers `rmk search` and the MCP server; a box on every
page comes later, as a jump box over more than items (143, on hold; owner, 2026-12-02). This
feature is the engine, the rules every caller relies on (what is indexed, how it stays current on
one replica or many, and that nobody ever finds an item they couldn't open) and the catalogue's
search on it. 144 adds the files' contents and measures it at scale.

## Scope

**In:**
- **An in-process engine behind a port.** `SearchIndex` in `server/domains/search/` (a new domain:
  `models`, `services`, `repositories`, `actions`), with one adapter on
  [MiniSearch](https://github.com/lucaong/minisearch) (`minisearch`, MIT, no dependencies).
  The engine runs inside the web app's Node.js process, so the Docker image (005, 035), the npm
  server (082) and the bundles (084) need nothing new. Nothing outside the adapter imports
  MiniSearch.
- **A port any engine can sit behind** (owner, 2026-12-02: external engines in 205–207): every
  call is async and may fail; it adds or replaces and removes items one by one or in batches,
  searches with the filters below and answers ranked ids with where each matched; each adapter
  says what it supports (snippets, 144), and says whether its index is per process (built-in) or
  shared (external, updated by one process: 205).
- **What is indexed, per item** (the listed version, `items.listed_version_id`, as the catalogue
  shows it):
  - its full name as people write it (118): `@scope/name` in `global`, `@workspace/scope/name`
    elsewhere, and each old name kept as an alias (`item_aliases`), so an old name still finds it;
  - its type, description and keywords;
  - the workspace's id, filtered on but never searched. Which workspaces a viewer may search,
    personal ones included (114), is worked out from the database for each search and passed as a
    list of ids, so the index holds no rule about who sees what.
- **Kept current with the catalogue revision** (079): each search reads the revision (one row);
  when it differs from the index's, an update starts in the background and the search is answered
  from the index it has. The update changes only the items that changed (owner, 2026-12-02); the
  whole index is built once, when the process starts. Every process builds its own index from the
  database, so replicas (M17) need nothing shared.
- **Visibility, twice** ([risky]):
  - the engine's query is limited to the workspaces the viewer sees (093), and for root to all but
    other users' personal workspaces unless one is named (114), as `inVisibleWorkspace` and
    `inListedWorkspace` decide;
  - the ids it returns are then read through the catalogue repository with the same viewer, so an
    index a step behind (a member just removed, a workspace just made private, a scope just moved)
    can't show anything the database wouldn't. A result the database drops is dropped, not shown.
- **Ranking:** name and aliases first, then keywords, then description, by the best field each item
  matched, then by score within it (an engine's score alone weighs a word by how rare it is in a
  field, so a word in every name and one item's keywords would put that item first); prefix matching on the last
  word (for typing as you go); one typo allowed in words of five letters or more; accents and case
  folded alike on every database, unlike `LIKE` on SQLite (092). Words match as written, whole or
  by their start, with no word forms (stemming) in any language: `deploy` finds "deploying",
  `deploying` doesn't find "deploy" (owner, 2026-12-02).
- **Until the first build ends** (a cold start), the search falls back to today's `LIKE` query, so
  results never disappear while the server starts.
- **The catalogue's search uses the index** (owner, 2026-12-02): `?q=` on `/catalogue`, which
  Home's search box leads to. With a query, a new sort, **Best match**, is the default and comes
  first in the sort menu; Recent, Most installed and Name still order the matches. Every filter
  keeps working as it does (type, scope, workspace, tool, favorites). Without a query, nothing
  changes.
- **`GET /api/v1/items?q=`** answers from the same search (no new endpoint): with `q`, the default
  order is `sort=relevance` and each item carries `matches`, where it matched (`name`, `alias`,
  `keywords`, `description`). `sort` accepts `relevance` beside today's `recent` and `name`. Both
  are additions, so `rmk search` and MCP `search_items` get the ranking at once, and an older `rmk`
  reads the answer as before.
- **Matches and filters together:** the engine answers the best 1,000 matching ids (in the allowed
  workspaces, and the workspace and types when given); the catalogue repository reads them with
  every filter and the viewer, keeping the engine's order for Best match and ordering them itself
  for the other sorts.
- **Logs:** the build and each update log their revision, item count (and items changed) and time at `info` (100); the query text is
  never logged.

**Out** (and where it goes instead):
- **A box on every page:** 143, on hold, to come back as a jump box over items, submissions and
  reviews, workspaces, pages and the Documentation's topics.
- **Files' contents, `rmk search` and the MCP server, the benchmark:** 144.
- **Other lists' search boxes** (Admin › Users, the audit log, submissions, reviews, feedback, a
  workspace's scopes) keep `LIKE`: they filter records, not items.
- **Drafts and submissions** (the author's own, or those in review): not indexed in M22 (owner,
  2026-12-02). They change all the time and their readers differ per submission (091); the jump
  box (143) is where they may come, from the database rather than the index.
- **Workspaces, scopes, users, the Documentation:** not indexed here (143's jump box, later).
- **External engines** (OpenSearch, Elasticsearch, Solr), chosen by root: 205–207, in M22. The
  databases' own full-text search: not chosen (Decision 2).
- **Vector or semantic search:** later, if asked; 149 (overlap and redundancy) uses the text index.
  The port leaves room for an engine that has it.

## Behaviour

**Building.** At start, `buildSearchIndex(db)` reads every listed item with its scope, workspace,
listed version and aliases in pages of 500 (keyset, 060), and inserts them into a new MiniSearch
index; when it's done it replaces the empty one in one assignment, with the revision it was read
under, and keeps each item's fingerprint (its listed version id and a hash of its indexed fields).

**Updating.** When the revision moves, `updateSearchIndex(db)` reads the same rows in the same pages
and works out each item's fingerprint, then, in the index it has: removes and inserts again the
items whose fingerprint differs, inserts the new ones and removes those no longer listed. Reading
every listed item's metadata is cheap; what an update saves is re-indexing what didn't change (144's
file contents are read only for the items that changed). One update runs at a time per process; a
revision change during one starts one more after it. It reads the revision first and the rows
after, so a change that lands mid-update raises the revision again and is picked up by the next.
A search during an update can see some items old and some new; step 4 below keeps it from showing
anything the viewer can't open.

**Searching.** The catalogue service (`browseCatalogue`, and the read API's list over the same
action) does this when `q` isn't empty:
1. Trim `q`; as today (`api-query.ts`), one longer than 100 characters is refused as
   `invalid_request` in the API, and the catalogue's field stops at 100.
2. Work out the allowed workspaces from the viewer (none signed out; nothing is public).
3. Ask the engine for the best 1,000 ids, with `where` on the allowed workspaces, and the workspace
   and types when given.
4. Read those ids through the catalogue repository with the viewer and every other filter (visible,
   listed, scope, tool, favorites); drop the ones it doesn't return.
5. Order: Best match keeps the engine's order, paged by rank offset with the revision in the cursor
   (a cursor from another revision starts again at the top); Recent, Most installed and Name order
   in the database with today's keyset cursors.
6. Answer the items with their match fields.

**The port.** `SearchIndex` has `build(documents)`, `search(query, filter, page)` and `revision`.
Tests run against the MiniSearch adapter and an in-memory fake, so services stay engine-free.

## Edge cases

- **A workspace made private, or a member removed:** the next search still uses the old index until
  its update ends, but step 4 drops anything the viewer no longer sees (tested).
- **An item moved or renamed** (113, 115, 134, 118): the revision is raised; the old name finds it
  as an alias once rebuilt, and through the catalogue's alias lookup in the fallback.
- **A yanked or deprecated version:** the listed version decides, as in the catalogue.
- **An update or the first build that fails** (the database is down): logged at `error`, the
  index keeps answering as it is (the `LIKE` fallback before a first build), and the next search
  tries again (at most once a minute). An update that fails halfway leaves its revision unchanged,
  so the next one goes over every item again.
- **A query of only punctuation or `@`:** no words, so no results, not an error.
- **More than 1,000 matches:** only the best 1,000 are listed, in any sort; the page says
  "Showing the best 1,000 matches" so a narrower query or a filter is the way on.
- **A `sort=relevance` without a query:** Recent, the default without one, in the catalogue and in
  the API (accepted, not refused).
- **Root naming another user's personal workspace** (`workspace=`): searched, as the catalogue does.
- **Memory:** the index holds metadata only here (a few hundred bytes per item); 144 measures it
  with contents.

## Data

- No migration. The index lives in each process's memory and is rebuilt from the database.
- `catalogue_revision` is reused. Task 2 checks every write that changes an indexed field raises it
  (descriptions, versions, tags, deprecations, yanks, moves, renames, visibility) and adds the ones
  that don't (scope renames, if missing).

## Documentation

- **Items**, a new section `items#search` ("Searching"): what is searched, how results are ranked,
  Best match and the other sorts, the 1,000-match limit, that only items you can open are found,
  and that results can lag a change by a few seconds.
- **`rmk`** (`rmk search`): results come best match first.
- **MCP**: nothing yet (144 adds where each result matched).
- **API:** the website's API reference, if it lists endpoints: `GET /api/v1/items?q=` gains
  `sort=relevance` and `matches`.
- Helpers: one beside the catalogue's search box, "What does search look in?" → `items#search`.

## Acceptance criteria

- [x] Searching finds items by full name, old name, keywords and description, ranked in that order,
  with prefix matching and one typo, accents and case folded the same on SQLite, PostgreSQL and
  MySQL/MariaDB.
- [x] Nobody finds an item in a workspace they don't see; root doesn't find other users' personal
  items unless the workspace is named. Tests cover a stale index after a member is removed, a
  workspace made private and a scope moved out.
- [x] A change to an indexed field is found after the update that its revision starts, on every
  process; before the first build, the `LIKE` fallback answers.
- [x] The catalogue with a query lists Best match first by default, the other sorts and every filter
  still work, and paging works in each sort; without a query it is unchanged.
- [x] `GET /api/v1/items?q=` answers ranked items with their match fields by default, with the read
  API's errors and limits; without `q` it is unchanged; `rmk search` lists best match first.
- [x] "Best match", the 1,000-match line and the helper are messages in the three languages.
- [x] No new image, process or service: the Docker image, `rmk-server` and the bundles run it as
  they are (the release smoke and the bundle smoke pass).
- [x] The query text is never logged.
- [x] The Documentation lists above say what the feature does.

## Decisions

1. **An in-process JavaScript engine by default, a search server only if root chooses one**
   (owner, 2026-10-29: "natively", no new image; owner, 2026-12-02: external engines optional;
   Claude): a search server Ronne needed would be a second process to start, supervise, back up and
   upgrade, which the npm package (082), the service (083) and the bundles (084) can't carry, and
   an extra container breaks "one image". In memory, rebuilt from the database, the built-in index
   needs no backup (099) and no sharing between replicas. An organisation that already runs
   OpenSearch, Elasticsearch or Solr can point Ronne at it (205–207).
2. **Not the databases' own full-text search** (Claude): SQLite FTS5, PostgreSQL `tsvector` and
   MySQL `FULLTEXT` rank, tokenize and fold differently, and MVP §9.4 keeps one behaviour on all
   three.
3. **MiniSearch, not Orama** (Claude, measured 2026-12-02 in task 2, numbers in PLAN.md's Notes;
   first chosen the other way on 2026-10-29): both have no dependencies and an allowed licence
   (MiniSearch MIT, 7.2.0; Orama Apache-2.0, 3.1.18). At 10,000 items MiniSearch built in half the
   time with about 40% less heap, answered two to three times faster, and changed one item in
   0.02 ms against Orama's 1.2 ms, which the update in steps (Decision 5) repeats per changed item.
   Orama's typo tolerance is off by one (a one-letter typo needs `tolerance: 2`, which also lets in
   two-letter ones), and it matches every word by its start, where the spec wants only the last.
   MiniSearch filters workspaces after scoring rather than inside the engine, which stayed under
   2 ms at 50 workspaces, and folds accents only with a `processTerm` (NFD, marks removed); it has
   no vector index, which nothing here needs.
4. **The database checks every result again** (Claude): the index is a cache and can lag; the
   visibility rule lives in one place (`visible.ts`), and search never becomes a second
   implementation of it.
5. **Update in steps, not rebuild whole** (owner, 2026-12-02): with 144's file contents, a whole
   rebuild on every release, on every process, would re-index up to 64 KiB per item to change one.
   The catalogue revision says *that* something changed, not *what*, so the update compares each
   item's fingerprint, read with the metadata; nothing new is written at publish to track changes.

6. **The catalogue is where items are searched, not a box on every page** (owner, 2026-12-02): a
   box that finds only items repeats the catalogue's; one search, ranked the same everywhere, is
   simpler to use and to explain. A box on every page is worth it when it finds more than items,
   so 143 waits for that (on hold).
7. **`GET /api/v1/items?q=`, not a new `/api/v1/search`** (Claude, following 6): the catalogue and
   the read API are the same action, so they stay one search; the additions keep older `rmk`
   versions working and give newer ones the ranking with no fallback to write.
8. **The best 1,000 matches** (Claude): filters the engine can't apply (scope, tool, favorites) run
   in the database over a bounded list, and the other sorts order a bounded list; past 1,000, a
   ranked list is no longer useful to scroll. 144's benchmark checks the number.
9. **Words as written, no word forms** (owner, 2026-12-02): item content is in English,
   Portuguese, French and more, and a stemmer is per language; matching words and their starts
   behaves the same in every language and is predictable while typing.

## Open questions

None.
