# 142 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 3 — Revision coverage

Witnessed: 2026-12-02 16:31 EST, by a fresh agent (adversarial). Commit: 0ebd0c8. Machine: macOS (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Every write in apps/web (src, scripts) that changes an indexed field raises the catalogue revision in its function | no | confirmed | A `grep` for Kysely writes over src and scripts (tests and migrations left out), plus a dump of the guard's own attribution → 25 writes to items, item_versions, item_aliases, scopes and workspaces. Those changing searched fields all bump: `updateDescription`, `insertVersion`, `setDeprecated`, `setYanked`, `applyItemMove`, `applyMove`, `rename`, `setVisibility`. The `dist_tags` writes in `setTag` and `removeTag` bump too (`kysely-item-repository.ts:325,406`). Raw `sql` writes: only `backup/restore.ts:211`, with the server stopped (`catalogue_revision` restored with it). The dynamic-table writes (`upsert.ts`, `retention-purge.ts:512`, `restore.ts`) never get an indexed table. `packages/*` writes no database |
| 2 | The bumps are in the write's transaction | no | confirmed | `versions.ts:48` runs every tag, deprecate and yank action in `items.transaction`. `publish.ts:375` runs insertItem, insertVersion, updateDescription and setTag in one transaction. `deleteWorkspace` and erase run in `repo.transaction`. "isn't raised by a change that rolls back" passes |
| 3 | There is no scope rename and no item rename or type change outside moves | no | confirmed | `scopes` is written only by insert, updateDescription, `applyMove` (name and workspace) and the erase and test seeds. `items` is written only by insertItem, updateDescription, refreshListing, countDownload and applyItemMove (`scope_id`) |
| 4 | Cascades and deletes can't silently remove or re-own indexed rows | no | confirmed | `items.scope_id`, `scopes.workspace_id` and `workspaces.owner_id` are ON DELETE RESTRICT (`0007_items.ts`, `0019_workspaces.ts`, `0023_personal_workspaces.ts:46,70,76`). No `deleteFrom("items"\|"item_versions")` exists. Erase checks `holdsRecord` before `deleteEmptyWorkspace` (`erase-user.ts:184-195`), otherwise renames through `renameLockedWorkspace` and `repo.rename`, which bumps |
| 5 | Each allowlist reason is true | no | confirmed | refreshListing is called only at `kysely-item-repository.ts:300,324,405,432`, all bumping. insertItem only at `publish.ts:452`, followed by insertVersion in the same transaction. setAliases only at `workspaces.ts:224`, `item-moves.ts:248` and `scope-moves.ts:459`, each beside a bumping rename or move. `deleteWorkspace` refuses when `scopes > 0` (`workspaces.ts:436`). `markReviewed` follows applyMove (`scope-moves.ts:466`), and no feed reads `reviewed` or `download_count`. deleteWaiting can only delete a workspace with no scopes or items (RESTRICT) |
| 6 | A db test per bumping write shows the revision raised, and each fails without the bump | no | confirmed | `catalogue-revision.db.test.ts:56` (release, tag, tag removed, deprecate, undeprecate, yank, unyank, description), `rename.db.test.ts:218`, `visibility.db.test.ts:125`, `scope-move-requests.db.test.ts:170`, `item-move-requests.db.test.ts:222`. Dropping the bump from removeTag, applyItemMove, applyMove and rename in a scratch copy made each of those files report `1 failed`. Remark: erasing a person renames their personal workspace through the same `rename` write, with no revision test of its own |
| 7 | The revision, workspace action and feed tests pass | no | confirmed | `npx vitest run --project db` on catalogue-revision, visibility, rename, scope-move-requests, item-move-requests and feeds → 6 files, 113 passed, 1 skipped; unit run on feeds and the guard → 4 files, 46 passed |
| 8 | The guard runs and fails when a bump is dropped from a tracked write | no | confirmed | The guard → 4 passed; probe M1 (bump dropped from setVisibility) → the guard fails |
| 9 | The guard catches every write to a searched field that doesn't raise the revision | no | partly | `probe-guard.sh` → the guard missed M2 (a table alias), M3 (a non-async method after `rename`, counted as rename's), M4 (raw `sql` update), M5 (a comment naming the bump), M6 and M7 (the bump dropped from removeTag or setTag: `dist_tags` not in TABLES), M8 (a write through `upsert`) and M9 (a new `refreshListing` caller without a bump). Today's code has none of these (row 1), and the db tests of row 6 still catch M6 and M7 |

**Overall:** not met.

### Re-check after the guard's fix

Witnessed: 2026-12-02 16:52 EST, by a probe re-run. Commit: c6c98f5. Machine: macOS (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 9 | The guard catches every write to a searched field that doesn't raise the revision | no | confirmed | The fixed guard copied into the witness's scratch repository, then `bash probe-guard.sh <copy>` → M0 (unmutated) passes; M1 to M9 each make the guard fail. The guard now reads `dist_tags`, table aliases, `upsert(…, "<table>")`, raw `update`/`insert into`/`delete from` on these tables and every `refreshListing(` call as writes, starts a function at `name: (` and `const name = (` as well as the async forms, and strips comments before looking for a bump. `npx vitest run src/server/db/catalogue-revision.guard.test.ts` → 6 passed, with a self-test per form and one that 100,000 repetitions of `/*`, `://` and `upsert(` stay under a second (the first version of the comment stripper took 15.7 s on `/*`, now a loop that searches each marker again only once passed) |

**Overall:** met.

## Task 5 — The search service

Witnessed: 2026-12-02 17:12 EST, by a fresh agent (adversarial). Commit: 7c0c489. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Db tests cover a member, a non-member, root and a signed-out viewer, each finding only what they may | yes | confirmed | `vitest run --project db src/server/domains/search/` → 10/10 on SQLite; passes on PostgreSQL 15, MySQL 8.4 and MariaDB 10.11. Mutation M7 (no `inListedWorkspace`) → 2 fail. Signed out: no workspaces → `[]` |
| 2 | Stale index, member removed: nothing leaks | yes | confirmed | Test "a step behind": the viewer rebuilt without `lab` doesn't get its item; the allowed list is read per search |
| 3 | Stale index, workspace made private: nothing leaks | yes | confirmed | Same test, updates held off with `failedAt`; passes on all 4 dialects |
| 4 | Stale index, scope moved from public to private: the database read drops it | yes | confirmed | Same test: the engine still returns it, the search drops it. Mutation M1 (no second read) → 1 fails |
| 5 | Stale index can't show what the database wouldn't: root, scope moved into another user's personal workspace | no | not met | Probe P1: root, unnamed, is shown the moved item; `byIds` applies `inVisibleWorkspace` only, never `inListedWorkspace`. Fails on all 4 dialects |
| 6 | Root naming another user's personal workspace finds it; a user naming another's personal or a private one finds nothing | yes | confirmed | First test; probe P7 (case, padding, `%`, `_`) on all 4 dialects |
| 7 | A named workspace matches byte for byte (MySQL/MariaDB collation) | yes | confirmed | P7 on MySQL and MariaDB: root naming `uma-personál` → `[]`; mutation M8 (no byte compare) makes it match |
| 8 | The db tests guard the byte compare | no | partly | M8 survives the real tests on SQLite and MySQL |
| 9 | `building` before the first build; a search never waits on a build | yes | confirmed | Test "answers `building`"; mutation M4 (await the build) → fails; probe P3: a search during a 2 s update answers in 1 ms |
| 10 | One update at a time; a change during one starts one more | yes | confirmed | Probe P2: 3 concurrent searches → 1 build; a bump mid-update → exactly 2 `search.updated`, ending at the database's revision |
| 11 | The db tests cover row 10 | no | partly | Mutations M2 (no re-check of `running`) and M3 (no loop) survive the real tests |
| 12 | A failed update keeps the index, logs at `error`, retries at most once a minute; a failed first build keeps the fallback | yes | confirmed | Test "keeps the index"; mutation M5 → fails; probes P4 (no retry at +59,999 ms, one at +60,000 ms) and P5 |
| 13 | Best match pages by rank offset; another revision or instance, or a tampered cursor, starts at the top | yes | confirmed | Test "starts the cursor again"; mutation M6 → fails; probe P6 (negative, float, huge, `__proto__`, 10,000 characters) |
| 14 | A query over 100 characters is refused; the query never reaches a log line, error paths included | yes | confirmed | Test "refuses a query"; P4 and P5 after a failed build and a failed revision read; `InvalidSearchError` carries only the limit |
| 15 | An item whose listed version went away is dropped by the second read | no | confirmed | `byIds` reads through `listed()`, an inner join on `listed_version_id` (read only) |
| 16 | The first build starts at the server's start in the background, once set up | yes | confirmed | `instrumentation.ts`: `void startSearchIndex().catch(() => {})`; `getAppAuthIfConfigured()` returns early before setup (read only) |

**Overall:** not met: row 5 (the second read didn't keep to root's listed workspaces, nor to a named one); rows 8 and 11 are test gaps. Minor, not a row: a clock set back held off retries, and a failed revision read logged once per search.

### Re-check after the second read's fix

Witnessed: 2026-12-02 17:25 EST, by a fresh agent (adversarial). Commit: da60e23. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5a | A stale index shows nothing the database wouldn't when a scope moves, in every direction | no | confirmed | Probe R1: 5 scopes each moved into every other workspace with the index a step behind; root, a member, a removed member, a non-member and signed out, every workspace named and not, compared with the catalogue's `list()` → 20/20; 69/69 on PostgreSQL, MySQL and MariaDB |
| 5b | The same when an item moves to another scope | no | confirmed | R2: 20 cases, all 4 dialects |
| 5c | The same when a workspace's visibility changes or it stops being personal | no | confirmed | R3, R5: no extra and no missing hit, all 4 dialects |
| 5d | A hit whose listed version went away is dropped | no | confirmed | R4: every item unlisted → 0 hits. Mutation N2 (no `item_versions` join) fails R4, not the repository's tests (gap) |
| 5e | A named workspace's search keeps to it from a stale index | no | confirmed | R1/R2; mutation N1 (no allowed-list filter) fails 2 repository tests and 43 of 47 probe cases |
| 5f | Edge inputs never widen the result | no | confirmed | R6: empty lists → empty; 1,000 ids → only the allowed ones; a workspace the viewer can't see is dropped; lower-case ids on MySQL return the database's ids, so can only drop a hit |
| 6 | A clock set back doesn't hold off a retry, nor start one per search | no | confirmed | `since < 0` retries; a failed retry sets `failedAt = now()`. Mutation N5 fails the repository test |
| 7 | `failedAt` on a failed revision read can't make a search wait or skip the first build | no | confirmed | With no index the revision isn't read; `keepSearchCurrent` hands back `{ running }` unawaited. Mutation N4 fails the repository test |

**Overall:** met. The N2 gap is closed by the test "drops a hit whose listed version went away" (N2 now fails it: 1 failed, 12 passed).

## Task 6 — The catalogue and the API on the search

Witnessed: 2026-12-02 18:01 EST, by a fresh agent (adversarial). Commit: 7382860. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | With a query, the catalogue and the API take the engine's best 1,000 ids, then the repository with the viewer and every filter | no | confirmed | `services/catalogue.ts`: `ids` and `filterOf(query)` go to `catalogue.list`; dropping the filters fails "keeps every filter"; `catalogue-search.db.test.ts` 11/11 on all 4 dialects |
| 2 | Best match is the default with a query; the other sorts order the matches; every sort pages each item once | no | confirmed | Test "pages every sort"; probe P8 (Best match, `scope=team`, `limit=1`) → each item once; `orderOf` always relevance → 2 tests fail |
| 3 | `sort=relevance` without a query is Recent; old sorts work; no `q` unchanged | no | confirmed | Tests "orders `relevance` without a query" and "leaves a list without a query"; `parseSort` refuses other values as before |
| 4 | `matches` only when the index answered | no | confirmed | P3 before the build → no `matches` key; after it, an old name → `["alias"]` |
| 5 | Ranking: name and aliases, then keywords, then description, then score | no | confirmed | Removing the tier comparison → 2 tests fail |
| 6 | Cursors across sorts and across the `LIKE` and index paths don't break | no | confirmed | P3: a `LIKE` cursor reused after the build continues (Recent) or restarts (Best match); a hit cursor on `LIKE` → top |
| 7 | Every filter with a query: type, types, scope, workspace, tool, favorites | no | confirmed | Test passes on 4 dialects; P8 |
| 8 | Type counts agree with what's listed | no | partly | P2: 1,001 skills and one agent; `type=agent` lists the agent but counts 0: counts took the best 1,000 of every type |
| 9 | Only the best 1,000 listed; `capped` only past 1,000 | no | partly | 1,001 → 1,000 listed; but exactly 1,000 → `capped: true` (P1), `hits.length >= SEARCH_LIMIT` |
| 10 | Over 100 characters refused in the API, cut in the catalogue | no | confirmed | Test; P11 (50 emoji → 200, 51 → 400) |
| 11 | Unknown workspace, one the caller isn't in, a token seeing none of the matches → nothing | no | confirmed | Tests |
| 12 | Nobody finds items in a workspace they don't see; root finds other users' personal items only when named | no | confirmed | P5 on SQLite, PostgreSQL, MySQL |
| 13 | Punctuation, `@`, `%`, `_`, NUL, CRLF, full and old names | no | confirmed | P4 on SQLite, PostgreSQL, MySQL |
| 14 | The index state is per database handle | no | partly | P7 shows it holds; no repository test fails with one shared state |
| 15 | No query text in any log line | no | confirmed | Test; logging the query in `searchItems` → it fails; `api-route.ts` logs the route template |
| 16 | The pickers keep `LIKE` | no | confirmed | `composer.ts` gives no `search` |
| 17 | `catalogueHref`: Best match left out with a query, Recent written, cleared query drops the sort | no | confirmed | `href-probe.test.ts`; reverting the condition fails `catalogue.test.tsx` |

**Overall:** not met: rows 8 and 9 (counts against the list past the cap; `capped` at exactly 1,000), and row 14's missing test. For task 7: the sort summary reads Recent on a Best match page, and the search form drops Recent chosen with a query.

### Re-check after the counts and cap fix

Witnessed: 2026-12-02 18:14 EST, by a fresh agent (adversarial). Commit: f661f97. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Each type's count equals what choosing it lists, past the cap | no | confirmed | Probe R1: agents matching only in descriptions → listed 3, counted 3, skill 1000. Mutation (types dropped in `matchedIdsByType`) → the repository test fails |
| 2 | Counts agree with the list under every filter and viewer | no | confirmed | R2: 12 combinations (root and a member; scope, tool, favorites, workspaces named, several types) → no mismatch |
| 3 | Counts never include an item the viewer can't see | no | confirmed | R3: private and personal workspaces, named and not; the count query applies `inVisibleWorkspace` and `inListedWorkspace` or the named workspace |
| 4 | A stale index leaks nothing into the counts | no | confirmed | R4: scope moved into a personal workspace and into a private one after the build |
| 5 | `capped` false at exactly 1,000, true at 1,001 | no | confirmed | The test asserts both; `>` → `>=` fails it |
| 6 | The per-type counts cost only in-memory searches | no | confirmed | One workspace query, 11 engine searches, the one count query; ~100 pages in 1.7 s on SQLite |
| 7 | One database's index never answers another's, and a test fails otherwise | no | confirmed | `search/actions/search.db.test.ts` passes; one shared state → it fails |

**Overall:** met. Run on SQLite only (no new SQL). Remarks: past the cap a scope filter can't reach items below the best 1,000 (as the spec says); with several types chosen, the counts can add up to more than the list, as each type counts what choosing it alone lists.

