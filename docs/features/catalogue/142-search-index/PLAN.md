# 142 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it, once the [state witness](../../../knowledge/state-witness.md) met
it ([WITNESS.md](./WITNESS.md)). Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, migrations, deleting data or security checks: it then needs an adversarial pass too.

## Tasks

- [x] **1. Decision.**
  - MVP.md §9.4's "Search" row, §11's `GET /items?q=` and §15's "Search" row say what SPEC.md's
    Decisions say (the catalogue is where items are searched; 143 on hold).
  - `docs/features/README.md` lists 142 in M22 with its dependencies.
  - *Done when:* the docs say this, and `pnpm witness:check` passes.

- [x] **2. Engine check and the dependency.**
  - A throwaway script builds Orama and MiniSearch indexes from 10,000 generated items (names,
    descriptions, keywords) and prints build time, heap used, and the median and 95th-percentile
    query time with a workspace filter of 1 and of 50 workspaces.
  - If Orama holds, add `@orama/orama` to `apps/web` through
    [the dependency policy](../../../policies/dependencies.md) checklist (latest stable, licence,
    `minimumReleaseAge`, no install scripts); if not, MiniSearch, and SPEC.md's Decision 3 changes.
  - *Done when:* the numbers are in this plan's Notes, `pnpm install --frozen-lockfile`,
    `pnpm licenses:check` and `pnpm audit --audit-level high` pass.

- [x] **3. Revision coverage.** [risky]
  - List every write that changes an indexed field (description, listed version, tags, deprecation,
    yank, item and scope moves, renames, aliases, workspace visibility) and check each raises the
    catalogue revision in its transaction; add the ones that don't.
  - *Done when:* a db test per write shows the revision raised, and the existing feed tests pass.

- [x] **4. The port, the adapter and the builder.**
  - `server/domains/search/`: `SearchIndex` (async, engine-neutral, saying what it supports and
    whether its index is per process or shared, so 205–207 fit) and its documents in `models`, the MiniSearch adapter and a
    fake in `repositories`, `buildSearchIndex` reading listed items in keyset pages, and
    `updateSearchIndex` changing only the items whose fingerprint differs.
  - Ranking, prefix, one typo, accent and case folding as SPEC.md says.
  - *Done when:* unit tests on the adapter cover ranking order, prefix, typo, accents, aliases and
    the `where` filter, and no stemming; db tests on the four databases build from a seeded
    database and update it after an edit, a rename, a move, a new item and an unlisted one (only
    those items re-indexed).

- [x] **5. The search service.** [risky]
  - The process's index, its revision check, one background update at a time, the `LIKE` fallback
    before the first build, and a failed update keeping the index as it is.
  - Visibility: the allowed workspaces in the engine's query, then the ids read again through the
    catalogue repository with the viewer.
  - *Done when:* db tests cover a member, a non-member, root and a signed-out viewer; a stale index
    after a member is removed, a workspace made private and a scope moved out (nothing leaks); root
    and another user's personal workspace named and not; the fallback; a failed update; the cursor
    across a revision change.

- [x] **6. The catalogue and `GET /api/v1/items?q=` on the search.** [risky]
  - `browseCatalogue` and the read API's list use the search service when `q` isn't empty: the best
    1,000 ids, then the repository with the viewer and every filter; Best match (`relevance`) by
    default with a query, the other sorts over the matches; `matches` in the API's items.
  - No query text in any log line.
  - *Done when:* db and route tests cover each sort with a query and its paging, every filter with a
    query, `relevance` without a query, a query past 100 characters, an unknown workspace, a token whose user sees nothing, more than 1,000
    matches, no `q` unchanged, and a log capture without the query.

- [x] **7. The catalogue's screen.**
  - Best match in the sort menu (first, and the default with a query), the 1,000-match line, the
    helper beside the search box; messages in the `catalogue` namespace in the three languages.
  - *Done when:* component tests cover the sort menu with and without a query and the line; the
    parity and raw-text tests pass; the catalogue e2e test finds an item by a typo.

- [x] **8. Documentation.**
  - The `items#search` section (website, three languages), `rmk search`, and the API reference, if
    it lists endpoints; `topics.ts` here and in ronne-web; the helper's link.
  - *Done when:* the docs render tests pass, and the section is reachable from `topics.ts`.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.

**Task 2, the engine check (2026-12-02).** A throwaway script (not kept) built both engines from
generated items: names, an alias on 5%, a type, a 12-word description and 4 keywords from a
~100-word vocabulary (English, with a few Portuguese and French words), spread over 200 workspaces.
Node.js 26.13.1 on the owner's Mac (Apple silicon); 30 runs of each query, median / 95th percentile,
the workspace filter allowing 1 or 50 workspaces, at most 1,000 hits; boosts name and aliases 8,
keywords 4, description 2.

| 10,000 items, metadata only | Orama 3.1.18 | MiniSearch 7.2.0 |
|---|---|---|
| Build | 194 ms | 92 ms |
| Heap after build | 27.3 MiB | 17.1 MiB |
| One word, 1 / 50 workspaces | 1.8 / 3.5 ms; 2.5 / 4.1 ms | 0.8 / 1.7 ms; 0.9 / 1.9 ms |
| Three words, 1 / 50 workspaces | 5.5 / 5.9 ms; 6.6 / 7.4 ms | 1.7 / 2.0 ms; 1.9 / 2.2 ms |
| Prefix, 50 workspaces | 2.7 / 4.6 ms | 1.1 / 2.2 ms |
| Typo (`deplyment`, `secruity`), 50 workspaces | no hits with `tolerance: 1` | 0.02 / 0.9 ms, found |
| Change one item (remove, add) | 1.2 / 1.9 ms | 0.02 / 0.04 ms |

With 16 KiB of generated text per item (2,000 items), MiniSearch built in 1.2 s (Orama 0.9 s),
answered a word in 0.8 / 1.2 ms (Orama 3.4 / 6.3 ms) and changed one item in 0.6 ms (Orama
1.4 ms). The heap numbers for contents mean little: the vocabulary is tiny, and real files have
far more distinct words. 144's benchmark should seed real text (the `examples/items/` files and
item-like prose), not words drawn from a short list.

MiniSearch behaves as SPEC.md asks with `processTerm: (t) => t.normalize("NFD").replace(/\p{M}/gu,
"").toLowerCase()`, `prefix` on the last term only and `fuzzy: 1` from five letters: `deploiement`
finds "Déploiement", `deplying` finds "deploying", `deploy` finds "deploying", and `deploying`
doesn't find "deploy". Its `combineWith` defaults to `OR`; `AND` is what a catalogue search
expects when every word is typed (task 4 decides, with the ranking tests).

`minisearch@7.2.0` was added exactly to `apps/web` (released 2025-09-16, no dependencies, no
install scripts). Adding it also let pnpm settle Vite's `postcss` on 8.5.34, the version the rest
of the tree already used (8.5.33 dropped from the lockfile). `pnpm install --frozen-lockfile`,
`pnpm licenses:check` (385 packages) and `pnpm audit --audit-level high` (none high or critical:
3 low, 10 moderate, as before) pass.

**Task 3, revision coverage (2026-12-02).** Every write that changes a searched field already raises
the catalogue revision in its own transaction: `insertVersion`, `setTag`, `removeTag`,
`setDeprecated`, `setYanked` and `updateDescription` in the item repository (all through
`refreshListing` where the listing changes), and `rename`, `setVisibility`, `applyMove` (scope
moves) and `applyItemMove` in the workspace repositories; erasing a person renames their personal
workspace through `renameLockedWorkspace`, so through `rename`. Each already had a test
(`catalogue-revision.db.test.ts`, and the rename, visibility, scope-move and item-move action
tests). Nothing needed adding: there is no scope rename (a scope's name changes only by a move),
an item's name and type never change, and old names (`setAliases`) are written only beside a
rename or a move. What was missing was a guard: `src/server/db/catalogue-revision.guard.test.ts`
finds every write to `items`, `item_versions`, `item_aliases`, `dist_tags`, `scopes` and
`workspaces` outside the migrations and tests (Kysely with or without a table alias, `upsert`, raw
SQL, and every `refreshListing` call), names the function it's in, and fails unless that function
raises the revision, comments aside, or is listed with why it needn't (new and empty workspaces and scopes, descriptions of
scopes and workspaces, the download count, the reviewed flag, empty workspaces deleted, the
test and benchmark seeds). A restore (099) needs the server stopped, so the built-in index is
rebuilt after one; an external index isn't, which 205's Restore edge case now covers.

**Task 4, the port, the adapter and the builder (2026-12-02).** `server/domains/search/`:
`models/search.ts` (`SearchDocument`, `SearchQuery`, `SearchHit`, the `SearchIndex` port and
`fingerprintOf`), `repositories/minisearch-index.ts` (the adapter), `fake-search-index.ts` (for the
service's tests, task 5), `kysely-search-source-repository.ts` (listed items in id order, 500 a
page, with their old names) and `services/search-index.ts` (`buildSearchIndex`,
`updateSearchIndex`). Choices made here:
- Every word must match (`combineWith: "AND"`): a catalogue search narrows as words are added.
- The viewer's workspaces reach the index as a list of ids, so the document carries no personal
  owner (SPEC.md now says so); the service (task 5) works the list out from `visible.ts`.
- The fingerprint is a SHA-256 of the listed version's id and every indexed field (old names
  sorted), cut to 22 characters.
- An item is listed once it has a version, yanked or not (`listingOf`); no path in the app unlists
  one today, so the update's removal is tested by clearing `listed_version_id` directly.
- Equal scores answer in name order, so the same query always answers in the same order.
The db tests passed on SQLite, PostgreSQL 15, MySQL 8.4 and MariaDB 10.11 (`pnpm test:db:up`, then
`pnpm test:db:<server> -- src/server/domains/search/`).

**Task 5, the search service (2026-12-02).** `services/search.ts`, `actions/search.ts` and
`repositories/kysely-search-view-repository.ts`:
- One `SearchState` per process, on `globalThis` (a module reloaded in development keeps it); the
  first build starts in `instrumentation.ts` once the instance is set up, and again from the first
  search if it failed or hadn't started.
- `keepSearchCurrent` reads the revision (one row) and starts a build or an update in the
  background, one at a time, looping while the revision moved meanwhile; after a failure it waits a
  minute. It returns the running promise inside an object: returned bare from an async function,
  the search would wait for the whole build (a test caught it).
- `searchItems` answers `building` until the first build ends; the caller uses `LIKE` then (wired in
  task 6). Otherwise the engine gets the workspaces the viewer may search (`inVisibleWorkspace`, and
  `inListedWorkspace` unless one is named, the name compared byte for byte), and the hits are read
  again through the catalogue's `byIds` with the viewer.
- `pageOfHits` pages Best match by rank offset; the cursor holds the revision and the instance, and
  one from another revision starts at the top.
- New log events: `search.built`, `search.updated`, `search.update_failed` (never the query); the
  Documentation's events table gets them in task 8.
The db tests passed on SQLite, PostgreSQL 15, MySQL 8.4 and MariaDB 10.11.
After the witness (2026-12-02): the second read keeps to the workspaces the search allows (root's
listed ones, or the one named), not only the viewer's, so an item just moved into another user's
personal workspace isn't shown to root from a stale index; a failed revision read waits a minute
like a failed update (once-a-minute logs), and a clock set back retries rather than waiting.

**Task 6, the catalogue and the API on the search (2026-12-02).**
- `searchCatalogue` (`items/services/catalogue.ts`) takes an optional `search` dependency: the
  catalogue's and the read API's actions give it, the pickers (031, `composer.ts`) don't and keep
  `LIKE`. With a query and a built index, the engine's ids go to the repository as a new
  `ids` filter with every other filter; Best match keeps the engine's order and pages with
  `pageOfHits`; Recent, Most installed and Name order the matches with their keyset cursors. Until
  the first build ends, `LIKE` answers, Best match as Recent.
- The type counts with a query come from a second engine search without the types, so they count
  every type's matches.
- `sort` is `relevance` by default with a query; `relevance` without one is Recent. The API's
  `parseSort` takes `relevance` and leaves the default to the service; items carry `matches` only
  when the index answered. `CataloguePage.capped` says more than 1,000 matched (the line is task 7).
- The catalogue's URLs (`features/catalogue/query.ts`) leave out the default sort, now Best match
  with a query, so Recent with a query is written. The sort menu itself is task 7.
- The index state is kept per database handle, not per process: a process serves one database,
  but tests open many, and one test's index answered another's search (a test caught it).
  `searchIndexReady(app)` waits for the build; tests that search more than once call it first, so
  they don't depend on whether the background build has ended.
- Ranking: the MiniSearch adapter orders by the best field matched, then the score (SPEC's
  Ranking): with the score alone, a word in every name and in one item's keywords put that item
  first, against the acceptance criterion's order.
- The old catalogue test of `LIKE`'s substring matches (`e_q`) now runs on the fallback (the service
  without the index); the catalogue's own test checks whole words and their start.
The db tests passed on SQLite, PostgreSQL 15, MySQL 8.4 and MariaDB 10.11.
After the witness (2026-12-02): the type counts take each type's own best 1,000 from the engine
(`matchedIdsByType`), so a type counts what choosing it lists, also past the cap; `capped` asks the
engine for one more than the limit, so exactly 1,000 matches isn't "more than 1,000"; a test with
two databases checks neither answers from the other's index.

**Task 7, the screen (2026-12-02).** The sort the search and Filters forms carry is left out when
it's the default the next page picks anyway (Best match with a query, Recent without), so Recent
chosen with a query survives a new search; the menu, its tick and the summary follow the sort the
page shows, not the address. The helper links to the Items topic until task 8 adds `items#search`
here and on the website (the links check compares the two). The e2e search, `scaner`, is in no
name, so only the index finds `secret-scanner`; it retries until the first build ends, and signs in
as its own user (`searcher`), sign-ins being limited per email.

**Task 8, the Documentation (2026-12-02).** In ronne-web `docs/marketplace-142-search`, checked out
in `../ronne-web`: `items#search` ("Searching") in the three languages, with how words match, Best
match and the 1,000 limit, what you find and when, and `rmk search`, the MCP server and
`GET /api/v1/items?q=` (the website has no endpoint list, so the API's `sort=relevance` and
`matches` are told there); the three `search.*` events in the Logs topic's table. The website's
section is plain, not marked "Coming in": the branch goes live with M22's release.
