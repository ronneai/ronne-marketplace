# 210 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — The limit

Witnessed: 2026-12-06 17:46 EST, by a fresh agent (adversarial). Commit: eb4790c9. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `search-rate-limit.db.test.ts` passes on SQLite, PostgreSQL, MySQL and MariaDB | yes | confirmed | SQLite run → passed; `node scripts/test-db.mjs <postgres\|mysql\|mariadb>` with it and `shared-search.db.test.ts` → 30 passed on each |
| 2 | The test fails without the count | yes | confirmed | `countSearch` commented out in `catalogue.ts` → 3 of 5 tests fail |
| 3 | `catalogue.test.tsx` and the API tests still pass | yes | confirmed | `catalogue.test.tsx`, `registry-api.db.test.ts`, `api-v1.db.test.ts`, `catalogue-search.db.test.ts`, `errors.test.ts` passed |
| 4 | The catalogue and the API share one count per person, each search counted once | yes | confirmed | Probe: 30 catalogue searches (with type counts) and 30 API searches → `hits` 60; the 61st on either is refused, on all four databases |
| 5 | No other route to a text search skips the count | yes | confirmed | Only `/catalogue` and `GET /api/v1/items` call the search, both with the limits; `rmk` and the MCP server call `/items?`; the composer's picker is a database `LIKE`, out of scope by the spec; feeds, resolve and `/scopes?q=` never reach item search |
| 6 | Blank queries never count; anything else with words does | yes | confirmed | At the limit: spaces, tabs, U+3000, NBSP, BOM, U+2028 → 200, nothing counted; `!!!`, `%`, `*`, U+200B → 429 |
| 7 | Each page (`cursor`) counts; an invalid query counts nothing | yes | confirmed | At 59, `q=deploy&cursor=bogus` → 200, hits 60, next → 429; an overlong `q` → 400, nothing counted |
| 8 | A refused search isn't counted | yes | confirmed | At 60, 10 refused calls → hits stays 60 on all four databases |
| 9 | When refused, nothing is asked of the index or the database | yes | confirmed | Fake-deps probe: only `consume`, `workspaces` and `scopes` called; the API path throws `SearchRateLimitedError` |
| 10 | Concurrent searches can't pass 60 | yes | confirmed | 75 parallel API searches → exactly 60 × 200 and 15 × 429 on all four databases |
| 11 | The API answers `429 rate_limited` with `retry-after` and `details.retryAfterSeconds` | yes | confirmed | Test "counts the API's searches…" passes on all four |
| 12 | Each person is counted apart, and the count ends after the minute | yes | confirmed | Tests "each person apart" and "once the minute is over" pass; the first fails under row 2's mutation |
| 13 | Browsing without words works at the limit | yes | confirmed | Test "never counts browsing without words" passes |
| 14 | Link prefetching of links that keep `q` doesn't count searches in production | no | confirmed | Next 16.4.6, no PPR or `cacheComponents`, no `loading.tsx` under `src/app`: a prefetch sends only the router state and renders no page (`walk-tree-with-flight-router-state.js:86-89`) |
| 15 | Over the limit, the catalogue warns, lists nothing and keeps its filters | yes | confirmed | Render probe with `rateLimited: true` → the warning, `value="deploy"`, the scope filter, no entry and no "no match" |
| 16 | A test fails if the catalogue's warning goes | no | partly | No test renders `rateLimited: true`; deleting the `<Notice>` leaves every test green |

**Overall:** not met: the limit holds on every path, database and edge tried, but no test covers the catalogue's warning (row 16). Remarks for the owner, none failing a claim: deleting an index already gone is audited again; starring an item on a page with `q` re-renders it and spends a search.

### Re-check after the warning's test

Witnessed: 2026-12-06 18:05 EST, by a probe re-run. Commit: eb4790c9 + working tree (`catalogue.test.tsx`). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 16 | A test fails if the catalogue's warning goes | yes | confirmed | New test "says when searches are paused, keeping the search and its filters (210)" → passes; with the `<Notice>` replaced by `null` → 1 failed |

**Overall:** met: row 16 now holds; every other row stands from the pass above.

## Task 2 — The audit events

Witnessed: 2026-12-06 17:46 EST, by a fresh agent (adversarial). Commit: eb4790c9. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The 210 test in `shared-search.db.test.ts` passes on all four databases | yes | confirmed | SQLite run and `test-db.mjs postgres\|mysql\|mariadb` → 30 passed each |
| 2 | `sentences.test.ts` passes in en, pt and fr | yes | confirmed | "Rebuilt the search index on OpenSearch", "Deleted the search index on OpenSearch"; pt and fr have both keys with the same placeholders |
| 3 | A rebuild that was asked for is audited with `{ engine }` | yes | confirmed | Test passes; root just choosing Solr → one event, `engine: "solr"` |
| 4 | Built-in, or a rebuild that asks nothing, records nothing | yes | confirmed | Test passes; Built-in chosen → no event |
| 5 | A delete is audited only once the engine deleted the index; a refused delete records nothing | yes | confirmed | The audit call disabled → the 210 test fails; an unreachable Solr delete adds no event |
| 6 | No event when nothing happened | yes | confirmed | Two deletes in a row → two events, as the engine reports the index gone each time (OpenSearch 404, empty Solr): fits "once the engine deleted it" |
| 7 | The action records the actor and IP address, and only root reaches it | yes | confirmed | `search/actions/search.ts:175-185`; `rootDeps` requires `settings.manage` first |

**Overall:** met: rebuilds and deletes are audited with the engine; refused deletes and Built-in record nothing.
