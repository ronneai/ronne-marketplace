# 206 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 3 — Searching, updating, snippets and errors

Witnessed: 2026-12-04 01:12 EST, by a fresh agent (adversarial). Commit: c5315077. Machine: macOS 27.2.0, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The conformance suite (205) passes against a real OpenSearch | no | confirmed | `RONNE_TEST_OPENSEARCH_URL=http://127.0.0.1:19200 pnpm exec vitest run …/opensearch-index.engine.test.ts` on OpenSearch 3.10.1 → 18 passed, 1 skipped (Elasticsearch, no URL); with the unit files 65 passed |
| 2 | The workspace filter is always sent, whatever the input | no | confirmed | `probe-filter.mts`: 18 texts (empty, `...`, 100 × `x`, 50 words, JSON and operator text, CRLF, NUL, private-use marks, `__proto__`, emoji) × 5 workspace sets × 3 type sets → 168 requests, none without exactly `{terms:{workspace:<ids>}}`; no workspace sent nothing |
| 3 | Tests show the filter is always sent | no | confirmed | `opensearch-index.test.ts` checks the filter equals the ids given, and nothing is sent for no workspace or no words; the contract's workspace test passes on the real engine |
| 4 | No hit outside the reader's workspaces; the database re-check drops any that gets through | no | confirmed | `probe-engine.mts`: a `w2` item searched with `["w1"]` as `secret`, `SECRET`, `secret OR thing`, `*`, `{"match_all":{}}` → 0 hits; `services/search.ts` keeps only `visibleItemIds` |
| 5 | Query or document text can't change the request's structure | no | confirmed | Words go only into JSON values; each `_bulk` line is `JSON.stringify`'d, newlines escaped; JSON-looking and operator queries matched as words |
| 6 | Highlights become 144's `contentsTerms`; marks in the text can't inject terms elsewhere | no | confirmed | A false term from private-use marks in an item's own text stays on that item's snippet (`require_field_match`); `matches` comes from which fields highlighted |
| 7 | Results are the built-in engine's for the same documents and queries | no | partly | `probe-compare.mts`, 38 queries × 10 documents → 7 differences: `asciifolding` finds `strasse`→"Straße", `encyclopaedia`, `lodz`→"Łódź", `fi`→"ﬁle", `dzemal`; an emoji counts as one typo (`rocket`→"🚀rocket"). Not in SPEC's differences |
| 8 | A search answers up to the limit asked (205 asks `SEARCH_LIMIT + 1`) | no | not met | `probe-cap.mts`: 1,100 matches, `limit: 1001` → OpenSearch 1000, built-in 1001: `size` fixed at 1,000, so `capped` is never set |
| 9 | `_bulk`: a failed item fails the batch, a missing delete doesn't, nothing written into an index that isn't Ronne's | no | partly | A 404 was accepted for any action, `index` included; `probe-bulk.mts`: after a drop, `put` → ok into an auto-created dynamic index (no marker, contents in `_source`) that then answered searches |
| 10 | Fingerprints are paged without missing or repeating items | no | confirmed | 2,500 items in batches of 500 → 2,500 fingerprints; `search_after` on the unique `id`; a page without `sort` → `bad_answer` |
| 11 | Errors map to 205's kinds, never the body | no | confirmed | 401/403 → unauthorized, 302 → bad_answer, 5xx/418 → failed; `probe-http.mts`: slow drip → `timeout` at 804 ms, endless answer → `bad_answer` in 26 ms |
| 12 | A connection goes only to the checked addresses, with no redirects | no | confirmed | A name pinned to 127.0.0.1 reached it with the address's path kept; a 307 to 169.254.169.254 returned as the status, not followed. Remark: a kept-alive socket was reused by a later request |
| 13 | Too large or too slow an answer can't block a request | no | confirmed | Row 11's timings; searches are also bounded by `guardedExternal`'s 2 s |
| 14 | Basic credentials and API keys are sent as the `Authorization` header | no | confirmed | `search-connectors.test.ts`: every request carried `Basic …` or `ApiKey …` |
| 15 | Searches, updates, snippets and errors work with credentials on a real secured cluster | no | can't check here | The OpenSearch here has its security off, and there's no Elasticsearch |
| 16 | Credentials are never logged or put in errors | no | confirmed | `search-connectors.test.ts` with an engine echoing the header, stdout, stderr and console spied → no secret; a CRLF key → `failed`, no value |
| 17 | The admin e2e test switches to a fake OpenSearch server and back | no | confirmed | `pnpm exec playwright test e2e/search-engine.e2e.ts --project chromium` → 1 passed |
| 18 | The conformance suite passes against Elasticsearch | no | can't check here | Its licence exception covers CI only (E-17) |

**Overall:** not met: `search()` never answers more than 1,000 hits, so `capped` is never set (8); a 404 on an `index` action was a success, and writes went into an index the engine auto-created after a drop (9); folding finds more than the built-in engine, undocumented (7). Elasticsearch and a secured cluster can't be checked here (15, 18).

The fixes, in the commit after c5315077: the search reads at least 1,000 hits and up to the limit asked (10,000 at most), with a contract test asking for 1,001 of 1,100; a 404 is a success only for a delete; before every `_bulk` the adapter checks the index is still this instance's with this mapping (missing → `failed`, otherwise `foreign_index`), and the shared build checks it again (`inspect`) before recording, each with a test; each request opens its own connection (`agent: false`), the remark on row 12; SPEC's differences list the folding and the emoji. Rows 8 and 9 are correctness findings: a re-check pass covers them.
