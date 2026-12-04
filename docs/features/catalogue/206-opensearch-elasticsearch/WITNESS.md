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

## Task 3 — re-check of rows 8, 9 and 12's remark

Witnessed: 2026-12-04 01:29 EST, by a fresh agent (adversarial). Commit: 60d42791. Machine: macOS 27.2.0, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A search answers up to the limit asked (205 asks `SEARCH_LIMIT + 1`) | no | confirmed | `probe-cap.mts` → OpenSearch 1001, built-in 1001; `probe-recheck.mts`, 1,100 matches, limits 1 … 20,000 → as asked, at most 1,100, 1,001 distinct ids. Mutation `size: MIN_HITS` fails the contract test only against a real engine: no unit test |
| 9a | `_bulk`: a failed item fails the batch, a delete of a missing document doesn't | no | confirmed | `probe-bulk.mts`: a 600-character id → `failed`; `remove(["nope","d00000"])` → ok. Mutation "any 404 is ok" fails a unit test |
| 9b | Nothing written into an index with no marker, another instance's, an older or newer mapping, or a malformed marker | no | confirmed | `probe-recheck.mts`, `probe-recheck2.mts`: each swap after `ensure` → `put` and `remove` `foreign_index`, 0 documents. Mutation removing `stillOurs()` fails 4 tests |
| 9c | An index deleted before a write isn't created again by the write | no | confirmed | Drop then `put` → `failed`, `_mapping` 404; 15 random deletions in a 10-batch build → 15 × `failed`, none auto-created |
| 9d | A shared build whose index stopped being Ronne's is never recorded | no | confirmed | `shared-search.db.test.ts` passes; mutating the `inspect` check makes it fail |
| 9e | Nothing is ever written into an index that isn't Ronne's (a deletion at any moment) | no | partly | `probe-recheck.mts` "window": deleted after `stillOurs()` and before the `_bulk` → `put` ok, the engine auto-created the index (no `_meta`, contents in `_source`), and `search` answered from it |
| 12r | Each request goes to the addresses checked for it, never a reused socket | no | confirmed | `probe-socket.mts`: 7 requests → 7 connections; a sender pinned elsewhere for the same name → `timeout`, nothing reached the live server |

**Overall:** not met: 9e, the window between the marker check and the `_bulk`. Also: the 1,001 cap had no unit test.

The fixes, in 664440cc: `ensure` puts a write alias (`<index>.ronne-write`) on Ronne's index, and every `_bulk` goes through it with `require_alias=true`, so a deleted index (its alias deleted with it) is never created again by a write; a delete's 404 is a success only with `result: "not_found"`; a unit test on `searchBody`'s `size` (1,000 at least, as asked, 10,000 at most). The re-check's probes on 664440cc: the "window" line → `put fail failed; index now 404`, random mid-build deletions → 15 × `failed / index gone`, every swap `foreign_index`; the search tests on OpenSearch 3.10.1 (207 passed) and 2.19.8 (`pnpm test:search`, 19 passed), and the e2e test with its fake OpenSearch taught the alias, pass. 9e is a data-integrity finding: a fresh re-check covers it.

## Task 3 — re-check of row 9e

Witnessed: 2026-12-04 01:38 EST, by a fresh agent (adversarial). Commit: 664440cc. Machine: macOS 27.2.0, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A search answers up to the limit asked | no | confirmed | `probe-recheck.mts` → limits 1 … 20,000 answered as asked, at most 1,100; `searchBody`'s size clamped to 1,000–10,000 |
| 9a | `_bulk`: a failed item fails the batch, a delete of a missing document doesn't | no | confirmed | `probe-bulk.mts`; mutation sending `_bulk` to the index without `require_alias` fails 2 unit tests |
| 9b | Nothing written into an index with no marker, another instance's, an older or newer mapping, or a malformed marker | no | confirmed | `probe-recheck2.mts` → 5 swaps, `foreign_index`, 0 documents |
| 9c | An index deleted before a write isn't created again by the write | no | confirmed | 300 puts under a delete loop → 299 `failed`, final index 404; 15 random mid-build deletions → `failed / index gone` |
| 9d | A shared build whose index stopped being Ronne's is never recorded | no | confirmed | 207 passed; caveat: `inspect` checks the index's marker, not the alias |
| 9e-1 | Deleted between the check and the `_bulk`: nothing auto-created, the write fails | no | confirmed | `probe-9e.mts` D, E and the "window" line → `failed`, 0 documents |
| 9e-2 | A delete-only batch never writes elsewhere | no | partly | F → `failed`; but with the alias moved (A), `remove(["keep"])` deleted another index's document |
| 9e-3 | An alias moved elsewhere is never followed | no | not met | `probe-9e.mts` A: `put ok`, Ronne's document in the other index; `inspect` → `ours` |
| 9e-4 | An alias someone else made with the same name is never joined | no | not met | B: `ensure ok` (alias added to ours too), `put ok` into the other index; B2 and G refused |
| 9e-5 | Deleted and the alias re-made elsewhere between the check and the `_bulk` | no | not met | C: `put ok` into the other index |
| 9e-6 | A write that can't land fails rather than reporting success | no | confirmed | D, E, F, B2, G, 9c → `failed` or `foreign_index` |

**Overall:** not met: the write alias was trusted without checking where it points (A, B, C).

The fixes, in the commit after 664440cc: `ensure` reads where the alias points and refuses one on any other index (`foreign_index`), never joining it; before each `_bulk` the alias must be on this index alone; `inspect` (and so the build's end check) says `foreign` when it isn't; unit tests for a pre-made and a moved alias. `probe-9e.mts` on it: A and B → `put fail foreign_index`, foreign 1, A's `remove` refused, B's `ensure` `foreign_index`; D–G unchanged; C still `put ok`, now stated in SPEC as what remains (it needs the right to manage the cluster's aliases and indexes, which already reaches every index; the next write and the build's end check fail on it). `probe-recheck2.mts` unchanged; the search tests (209) and the e2e test pass.

## Task 3 — re-check of the write alias

Witnessed: 2026-12-04 01:46 EST, by a fresh agent (adversarial). Commit: 6ba1e17e. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A search answers up to the limit asked | no | confirmed | `probe-recheck.mts` → limits 1 … 20,000 as asked, at most 1,100; 1,001 unique ids |
| 9a | `_bulk`: a failed item fails the batch, a delete of a missing document doesn't | no | confirmed | `probe-bulk.mts` → long-id batch `failed`; a missing id's delete ok |
| 9b | Nothing written into an index with no marker, another instance's, an older or newer mapping, or a malformed marker | no | confirmed | `probe-recheck2.mts` → 5 swaps `foreign_index`, 0 documents |
| 9c | An index deleted before a write isn't created again by the write | no | confirmed | 300 puts under a delete loop → 299 `failed`, index 404; 15 random mid-build deletions → `failed / index gone` |
| 9d | A shared build whose index stopped being Ronne's is never recorded | no | confirmed | 209 passed; the end check needs `inspect` `ours` |
| 9e-1 | Deleted between the check and the `_bulk`: nothing created again, the write fails | no | confirmed | `probe-9e.mts` D, E → `failed`, 0 documents |
| 9e-2 | A write or delete never follows the alias once moved | no | confirmed | A → put and remove `foreign_index`; `probe-alias2.mts` J likewise. Mutation removing the alias check from `stillOurs` → 2 unit tests fail |
| 9e-3 | `ensure` refuses an alias already on another index and never joins it | no | confirmed | B, B2, K → `foreign_index`; a race inside `ensure` (I) leaves two holders, but the next put is `foreign_index`, 0 written. Mutation → 3 unit tests fail |
| 9e-4 | `inspect`, and so the build's end check, says `foreign` when the alias is elsewhere | no | confirmed | A, H, I, J → `foreign`; L (no alias anywhere) → `ours`, writes `failed` until `ensure` puts it back. Mutation → 1 unit test fails |
| 9e-5 | SPEC: only a deletion plus re-aliasing in the window remains, reaching one batch | no | partly | The bound holds (C′: one batch, then `failed`, `inspect` `missing`), but no deletion is needed: H (alias moved, index kept) and `probe-alias3.mts` M (the alias only *added* to another index as its write index) → `put ok` into the other index, contents included; the next put `foreign_index` |
| 9e-6 | A write that can't land fails rather than reporting success | no | confirmed | D, E, F, G, L → `failed` |

**Overall:** not met: SPEC's account of the window is wrong (9e-5): adding the alias to another index as its write index is enough, without touching Ronne's index.

The fixes, in the commit after 6ba1e17e: `ensure` puts the alias as this index's write index (`is_write_index: true`), so the engine refuses a second write index on another (the witness saw `illegal_state_exception … more than one write index`), with a unit test on the alias request's body; SPEC's "Updating" now names what remains, moving the alias off Ronne's index or deleting it and re-aliasing, both needing rights on Ronne's own index. Probe re-run on it: `probe-alias3.mts` M → the add refused (500), `put ok` with ours 1, other 0, the other index without the contents; `probe-alias2.mts` H and C′ → one batch, then `foreign_index` / `failed`, as SPEC says; I, J, K, L and `probe-9e.mts` A–G unchanged; the search tests on OpenSearch 3.10.1 → 209 passed.

## Task 3 — re-check of the write index

Witnessed: 2026-12-04 01:54 EST, by a fresh agent (adversarial). Commit: d2170db1. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A search answers up to the limit asked | no | confirmed | `probe-recheck.mts` → as asked, at most 1,100; 1,001 unique ids |
| 9a | `_bulk`: a failed item fails the batch, a delete of a missing document doesn't | no | confirmed | `probe-bulk.mts` |
| 9b | Nothing written into an index with no marker, another instance's, an older or newer mapping, or a malformed marker | no | confirmed | `probe-recheck2.mts` → 5 swaps `foreign_index`, 0 documents |
| 9c | An index deleted before a write isn't created again by the write | no | confirmed | 300 puts under a delete loop → 299 `failed`; 15 mid-build deletions `failed / index gone` |
| 9d | A shared build whose index stopped being Ronne's is never recorded | no | confirmed | 209 passed; but see 9e-5d |
| 9e-1 | Deleted between the check and the `_bulk`: nothing created again, the write fails | no | confirmed | `probe-9e.mts` D, E, F |
| 9e-2 | A write or delete never follows the alias once moved | no | confirmed | A, H → `foreign_index` |
| 9e-3 | `ensure` refuses an alias already on another index | no | confirmed | B, B2, K; `probe-wi.mts` R (added between `ensure`'s read and PUT) → `ensure` `failed`, 0 written |
| 9e-4 | `inspect` says `foreign` when the alias is elsewhere | no | confirmed | A, H, I, P, U → `foreign` |
| 9e-5a | The alias is the write index, so a second write index on another is refused | no | confirmed | `probe-wi.mts` N, `probe-alias3.mts` M → 500, the put in ours. Mutation → 1 unit test fails |
| 9e-5b | An alias made before d2170db1 is updated by `ensure` | no | confirmed | N → `{}` then `{"is_write_index":true}`; N2 needs a write without `ensure`, which the app never does |
| 9e-5c | SPEC lists exactly what is left in the window | no | partly | Also P (write flag moved off ours, alias kept) and U (rollover) → one batch elsewhere |
| 9e-5d | Nothing that needs no rights on Ronne's index and alias redirects a write | no | not met | `probe-pipe.mts`, `probe-pipe2.mts`: an index template setting `index.default_pipeline` to a pipeline that sets `_index` to another index's alias → every put into the other index, contents in its `_source`, `inspect` `ours` |
| 9e-6 | A write that can't land fails rather than reporting success | no | confirmed | D, E, F, G, L, R → `failed` / `foreign_index` |

**Overall:** not met: an index template plus an ingest pipeline redirects every write (9e-5d); SPEC's window leaves out P and U (9e-5c).

The fixes, in the commit after d2170db1: the index is created with `default_pipeline` and `final_pipeline` `_none` (a template can't override the create request's settings); each `_bulk` sends `pipeline=_none`; `ensure`, each write and `inspect` refuse an index with a pipeline set (`foreign_index`); a batch any item of which the engine reports in another `_index` fails; SPEC's window names taking the write index away (moving, rolling over, deleting and re-aliasing), reported as a failed batch. Unit tests for each. Probe re-run on it: `probe-pipe.mts`, all four variants → `put ok; ours 1, other 0`; `probe-wi.mts` V → ours 1, other's copy null, ours `default_pipeline` `"_none"`; P and U → `put fail failed` (one batch elsewhere, reported, as SPEC says), next `foreign_index`; N, R, M and `probe-9e.mts` A–G, `probe-recheck2.mts` unchanged; the search tests on OpenSearch 3.10.1 (211 passed) and 2.19.8 (`pnpm test:search`) pass.

## Task 3 — re-check of the pipelines

Witnessed: 2026-12-04 02:05 EST, by a fresh agent (adversarial). Commit: 4acd2d45. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A search answers up to the limit asked | no | confirmed | `probe-recheck.mts` → as asked, at most 1,100 |
| 9a | `_bulk`: a failed item fails the batch, a delete of a missing document doesn't | no | confirmed | `probe-bulk.mts` |
| 9b | Nothing written into an index with no marker, another instance's, an older or newer mapping, or a malformed marker | no | confirmed | `probe-recheck2.mts` → `foreign_index`, 0 documents |
| 9c | An index deleted before a write isn't created again by the write | no | confirmed | 300 puts under a delete loop → 299 `failed`; mid-build deletions `failed / index gone` |
| 9d | A shared build whose index stopped being Ronne's is never recorded | no | confirmed | 211 passed |
| 9e-1 | Deleted between the check and the `_bulk`: nothing created again | no | confirmed | `probe-9e.mts` D, E, F |
| 9e-2 | A write or delete never follows the alias once moved | no | confirmed | A, H → `foreign_index` |
| 9e-3 | `ensure` refuses an alias already on another index | no | confirmed | B, B2, K, R |
| 9e-4 | `inspect` says `foreign` when the alias is elsewhere | no | confirmed | A, H, I, P, U |
| 9e-5a | The alias is the write index; a second write index elsewhere is refused | no | confirmed | M, N → 500, the put in ours |
| 9e-5b | An alias made before d2170db1 is updated by `ensure` | no | confirmed | N |
| 9e-5c | SPEC states exactly what remains for writes | no | confirmed | P, U, H, C′ → one batch, `failed`, then `foreign_index` / `failed`; each needs rights on Ronne's index or alias |
| 9e-5d | No ingest pipeline runs on Ronne's index or redirects its writes | no | confirmed | `probe-pipe.mts` 4 variants → ours 1, other 0; `probe-after.mts` → `foreign_index` until set back to `_none`. Mutations fail 1–3 tests each |
| 9e-5e | A batch any item of which lands in another index is reported failed | no | confirmed | P, U → `failed`; mutation fails 1 test |
| 9e-5f | `inspect` never says `ours` for an index whose writes can be sent elsewhere | no | confirmed | A, H, I, P, U, a pipeline → `foreign`; T4 (`index.blocks.write`) → `ours`, but every put `failed` |
| 9e-6 | A write that can't land fails rather than reporting success | no | confirmed | D, E, F, G, L, R, T4 |
| 9e-7 | No other route without rights on Ronne's index or alias reaches its documents or changes its answers | no | not met | `probe-tpl.mts` T1: a template's `index.search.default_pipeline` (a `filter_query`) → `search("zeta")` `[]` for a document that's there, `inspect` `ours`. T2: a template's `aliases` → a reader alias on Ronne's index returning contents, `inspect` `ours`. Harmless: T3 (mappings merge an extra field; `copy_to` dropped), T5 (data stream → `ensure failed`), T6 (a template's write alias replaced) |

**Overall:** not met: a template can put a search pipeline (T1) or a reader alias (T2) on Ronne's index.

The fixes, in the commit after 4acd2d45: on OpenSearch the index is created with `index.search.default_pipeline` `_none` and each `_search` (searches and fingerprints) sends `search_pipeline=_none` (Elasticsearch has no search pipelines, and refuses the setting); `ensure`, each write and `inspect` refuse an index with a search pipeline set, or with any alias but its write alias (`foreign_index`); unit tests for each, and for both flavours' create body and search path. Probe re-run on it: `probe-tpl.mts` T1 → `search 'zeta'` finds `z`, `search.default_pipeline` `_none`; T2 → `ensure` `foreign_index`, put `failed`, nothing read through the alias; `probe-after.mts`, `probe-pipe.mts`, `probe-wi.mts`, `probe-9e.mts` unchanged; the search tests on OpenSearch 3.10.1 (214 passed) and 2.19.8 (`pnpm test:search`) pass.

## Task 3 — re-check of the templates

Witnessed: 2026-12-04 02:14 EST, by a fresh agent (adversarial). Commit: 46928424. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A search answers up to the limit asked | no | confirmed | `probe-recheck.mts` → as asked, at most 1,100 |
| 9a | `_bulk`: a failed item fails the batch, a delete of a missing document doesn't | no | confirmed | `probe-bulk.mts` |
| 9b | Nothing written into an index with no marker, another instance's, an older or newer mapping, or a malformed marker | no | confirmed | `probe-recheck2.mts` |
| 9c | An index deleted before a write isn't created again by the write | no | confirmed | `probe-recheck.mts`, `probe-recheck2.mts` |
| 9d | A shared build whose index stopped being Ronne's is never recorded | no | confirmed | 214 passed |
| 9e-1 to 9e-6 | The write alias, the write index, ingest pipelines, redirected items, `inspect`, failures | no | confirmed | `probe-9e.mts`, `probe-wi.mts`, `probe-pipe.mts`, `probe-after.mts` as in the previous pass |
| 9e-7a | A template's search pipeline doesn't change answers (T1) | no | confirmed | `probe-tpl.mts` T1 → finds z; mutations fail 1–2 tests each |
| 9e-7b | An alias a template adds is refused: composable, legacy, hidden (T2) | no | confirmed | T2, `probe-analysis.mts` A9, A12 → `foreign_index`, nothing read through it |
| 9e-7c | No other template setting, with no rights on Ronne's index, changes its answers | no | not met | `probe-analysis.mts` A2 (`analysis.analyzer.default_search`), A2b (the same through a legacy `_template`), A1b (`group: 0` merged into `ronne_words`) → every search `[]`, `inspect` `ours`. A11 (`similarity.default`) → found, ranking not checked |
| 9e-7d | No template setting makes Ronne's searches fail silently | no | confirmed | A5 (`max_result_window: 5`), A6 (`highlight.max_analyzed_offset: 3`) → searches `failed`, reported; T4 → put `failed`; T5 → `ensure` `failed` |
| 9e-7e | SPEC's "Updating" is accurate and complete | no | partly | Says nothing changes the answers; A2, A2b, A1b contradict it; nothing on templates merging into the analysis and mapping (T3), or on A5 and A6 |

**Overall:** not met: a template's analysis settings merge into Ronne's index and empty every answer while `inspect` says `ours` (9e-7c); SPEC is wrong on it (9e-7e).

The fixes, in the commit after 46928424: `ensure`, each write and `inspect` compare the index's analysis settings and mapping (but its marker) exactly with what Ronne sent (`sameShape`: key order ignored, values as text, anything added, missing or changed a difference), and refuse a similarity, so any template merge refuses the index (`foreign_index`); unit tests for the comparison and for a default search analyzer, a key on the tokenizer, a similarity and a mapping field; SPEC's "Updating" names the merge, what is refused, and the limits that make requests fail (A5, A6, a write block). The e2e test's fake keeps its settings and mapping as created. Probe re-run on it: `probe-analysis.mts` A2, A2b, A1b, A4b, A4c, A11, A12 → `ensure fail foreign_index`, `inspect foreign`, A0 (no template) `z | z | z`, A10 (the create request wins) `ours` and found; `probe-tpl.mts` T1 finds z, T2 and T3 `foreign_index`, T4 put `failed`, T5 `failed`; `probe-after.mts`, `probe-pipe.mts`, `probe-9e.mts` unchanged; the search tests on OpenSearch 3.10.1 (219 passed) and 2.19.8 (`pnpm test:search`), and the e2e test, pass.

## Task 3 — re-check of the index's shape

Witnessed: 2026-12-04 02:28 EST, by a fresh agent (adversarial). Commit: a5aedc63. Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 8 | A search answers up to the limit asked | no | confirmed | `probe-recheck.mts` |
| 9a–9d | `_bulk` failures, foreign markers, deletions, the build's end check | no | confirmed | `probe-bulk.mts`, `probe-recheck2.mts`, `probe-recheck.mts`; 219 passed |
| 9e-1 to 9e-6 | The write alias, the write index, ingest pipelines, redirected items, `inspect`, failures | no | confirmed | `probe-9e.mts`, `probe-wi.mts`, `probe-pipe.mts`, `probe-after.mts` |
| 9e-7a | A template's search pipeline doesn't change answers | no | confirmed | `probe-tpl.mts` T1 |
| 9e-7b | An alias a template adds is refused | no | confirmed | T2, A12 |
| 9e-7c | No other template setting changes answers without the index being refused | no | not met | Analysis, similarity, mapping refused (A2, A2b, A1b, A4b, A4c, A11, T3). But `probe-shards.mts`: a template's `number_of_shards: 4` → `search 'foo'` `b, a` instead of `a, b`, `inspect` `ours` (term statistics per shard). Harmless or refused: `index.sort`, `query.default_field`, `ignore_malformed`, `coerce`, a template `_meta`, `derived_source` |
| 9e-7d | No template setting makes Ronne's requests fail silently | no | confirmed | `probe-shape.mts` B2 (`refresh_interval -1`) → `timeout`; B3 (`append_only`), B5, T4 → `failed`; T5 → `ensure failed` |
| 9e-7f | No template setting lets the documents, file text included, be reached without rights on Ronne's index | no | not met | `probe-shape.mts` B6: a template's `indexing.slowlog.threshold.index.warn: 0ms` → the engine's log holds each document's source, `contents` included |
| 9e-7g | Setting families not tried: OpenSearch pull-based ingestion, Elasticsearch `index.mapping.ignore_above` | no | can't check here | The ingestion plugin isn't installed; Elasticsearch can't run (E-17). Also not compared: `index.opendistro.index_state_management.policy_id`, `index.lifecycle.name` |
| 9e-7h | The comparison doesn't refuse an index Ronne made on an untouched cluster | no | partly | OpenSearch 3.10.1 confirmed; 2.19 and Elasticsearch reasoned only |
| 9e-7e | SPEC's "Updating" is accurate and complete | no | partly | Contradicted by 9e-7c and 9e-7f; doesn't name 9e-7g's families or cluster-wide rights (snapshots) |

**Overall:** not met: a template's shard count reorders answers (9e-7c), its slow log copies file text into the engine's log (9e-7f), and SPEC says neither can happen (9e-7e).

The fixes, in the commit after a5aedc63: the create request pins one shard and turns the slow logs off (`indexing.slowlog.source: false`, every indexing and search threshold `-1`), which a template's settings can't override; a unit test on the create body; SPEC's "Updating" says so, lists the limits that make requests fail, and names what stays the operator's: plugin and policy settings (OpenSearch pull-based ingestion and ISM, Elasticsearch index lifecycle and `index.mapping.ignore_above`) and rights over the whole cluster; "Out" now says one shard. Probe re-run on it: `probe-shards.mts` C1 (template, 4 shards) → `a, b` like C0; `probe-shape.mts` B6 → `ensure ok`, found, and `docker logs --since 3m ronne-206-opensearch | grep -c topsecret` → 0; the search tests on OpenSearch 3.10.1 (219 passed) and 2.19.8 (`pnpm test:search`) pass. 9e-7h for 2.19 is now run: the suite passes there.

## Task 3 — final re-check

Witnessed: 2026-12-04 09:05 EST, by a fresh agent (adversarial). Commit: a715d149. Machine: macOS 27.2.1, Node 26.13.1. Scope, set by the owner: what SPEC's "Updating" names as the operator's (rights on Ronne's own index or write alias, plugin and policy settings, rights over the whole cluster) is out of scope.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The conformance suite and the search tests pass against a real OpenSearch | no | confirmed | `vitest run src/server/domains/search` on 3.10.1 → 219 passed; the engine test on the witness's own 2.19.8 → 19 passed |
| 8 | A search answers up to the limit asked | no | confirmed | `probe-recheck.mts`, `probe-cap.mts` → OpenSearch 1001, built-in 1001 |
| 2 | The workspace filter is always sent | no | confirmed | `probe-filter.mts` → 168 requests, 0 without it |
| 4 | No hit outside the reader's workspaces | no | confirmed | `probe-engine.mts` → 0 hits from another workspace |
| 5 | Query or document text can't change a request's structure | no | confirmed | `probe-engine.mts`, `probe-bulk.mts` |
| 6 | Highlights become `contentsTerms` | no | confirmed | `probe-engine.mts` |
| 9a | `_bulk` failures | no | confirmed | `probe-bulk.mts` |
| 10 | Fingerprints are paged | no | confirmed | 2,500 of 2,500 |
| 11 | Errors map to kinds, never the body | no | confirmed | `probe-http.mts` → `timeout` 803 ms, `bad_answer` 26 ms; a CRLF key → `failed` |
| 12 | Only the checked addresses, no redirects | no | confirmed | `probe-http.mts` |
| 13 | Size and time limits hold | no | confirmed | Row 11; B2 → `timeout`, reported |
| 16 | Credentials only in the `Authorization` header, never logged | no | confirmed | `search-connectors.test.ts`; `engine-request.ts` |
| 9b–9d | Nothing written into, or read from, an index that isn't this Ronne's | no | confirmed | `probe-recheck.mts`, `probe-recheck2.mts` |
| 9e | The write alias, the write index, deleting in the window, rollover | no | confirmed | `probe-9e.mts`, `probe-alias2.mts`, `probe-alias3.mts`, `probe-wi.mts`: only SPEC's window cases send one batch elsewhere, reported `failed` |
| 9f | No ingest or search pipeline changes answers or redirects writes | no | confirmed | `probe-pipe.mts`, `probe-after.mts`, `probe-tpl.mts` T1, T7 |
| 9g | Template aliases, analysis, similarity and mappings get the index refused | no | confirmed | `probe-tpl.mts` T2, T3; `probe-analysis.mts` |
| 9h | One shard whatever a template says | no | confirmed | `probe-shards.mts`; `probe-final.mts` composable, component, legacy → 1 shard on 3.10.1 and 2.19.8 |
| 9i | Slow logs off whatever a template says | no | confirmed | `probe-final.mts` → every threshold `-1`, `source=false`; the run's marker in `docker logs` → 0 on both versions |
| 9i-t | A unit test fails without the pins | no | partly | Only `number_of_shards` and `indexing.slowlog.source` asserted; dropping the thresholds fails no test |
| 9j | Settings not refused make requests fail, reported, or leave answers unchanged | no | confirmed | `probe-shape.mts` B2–B12, T4, T6, T7 |
| 9k | The create settings work on every supported version | no | can't check here | OpenSearch 3.10.1 and 2.19.8 confirmed; Elasticsearch can't run here (E-17) |
| 17 | SPEC's "Updating" is accurate | no | confirmed | Every statement matched 9a–9j |
| 15 | Works with credentials on a real secured cluster | no | can't check here | Security off here; no Elasticsearch |

**Overall:** not met: only 9i-t (a test finding) is open; 9k and 15 can't be checked here.

### Probe re-run after the final re-check

Witnessed: 2026-12-04 09:40 EST, by a probe re-run. Commit: 026ee6cd. Machine: macOS 27.2.1, Node 26.13.1; GitHub Actions (ubuntu-latest).

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 9i-t | A unit test fails without the pins | no | confirmed | The create-body test now asserts every indexing and search slow-log threshold `-1` and `source: false`. With the search thresholds taken out of `opensearch-index.ts` → 3 failed; restored → 56 passed. `probe-final.mts` on 3.10.1 → composable, component and legacy templates: `shards 1`, every threshold `-1`, `source=false`; `docker logs --since 10m ronne-206-opensearch \| grep -c qx584fb221` → 0 |
| 9k | The create settings work on every supported version | no | confirmed | The search job on pull request #359, run 47352452453 (026ee6cd): the conformance suite, with the index created by these settings, passed on OpenSearch 2.19.8 and 3.10.1 and Elasticsearch 8.19.22 and 9.5.7, 19 passed each. The first run of 355bff54 timed out once on Elasticsearch 8.19's first index (5 s, a cold engine); the engine tests now allow 30 s |
| 15 | Searches, updates, snippets and errors work with credentials on a real secured cluster | no | confirmed | Basic: an OpenSearch 3.10.1 with its security plugin on, over https with its demo certificates (`NODE_EXTRA_CA_CERTS`), `RONNE_TEST_OPENSEARCH_USERNAME`/`_PASSWORD` sent through the registered connector → 19 passed; a wrong password → every test `unauthorized`; no test index left. API key: the search job's secured Elasticsearch 9.5.7 (security on, a key made by the superuser, `RONNE_TEST_ELASTICSEARCH_API_KEY`) → 19 passed in run 47352452453 |

**Overall:** met.
