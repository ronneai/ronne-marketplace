# 207 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).


## Task 3 — Searching, updating, snippets and errors

Witnessed: 2026-12-04 10:53 EST, by a fresh agent (adversarial). Commit: 154b2cfb. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The conformance suite passes against a real Solr: 10.1.0, 9.10.1, and 10.1.0 with basic credentials | no | confirmed | `RONNE_TEST_SOLR_URL=… npx vitest run …/solr-index.engine.test.ts` on :18983, :18984 and :18985 (with `ronne`/`ronne-ci-only`) → 19 passed, 0 skipped, on each of the three |
| 2 | What people type is searched as words, never as Solr syntax: operators, field names, wildcards, `{!...}`, `_query_` | no | confirmed | Probe on Solr 10, a 2-shard collection, 5 documents: `*:*`, `name:x OR *:*`, `{!lucene}*:*`, `{!terms f=workspace}w2`, `_query_:"{!lucene}*:*"`, `alpha OR zzz`, `alpha \|\| zzz`, `-alpha`, `*`, `?`, `a*`, `alpha~5`, `workspace:w2`, `id:other`, `[* TO *]`, `/re.*/`, `NOT zzz`, `TO`, CRLF, NUL, emoji, full-width and zero-width characters → each matched only the documents holding the words themselves; none widened the results or raised an error. `solrSearchParams` turns `{!lucene}*:* name:x` into `(lucene OR lucene~1) name (x OR x*)` |
| 3 | Tests show claim 2 | no | confirmed | `solr-index.test.ts:247`; mutations in a scratch copy (`escapeSolr` returning the word, `uf: "*"`, no `foldTerm` in `wordsOf`) → each fails "searches what people type as words". The tests check the parameters sent; the probe in row 2 covers the real Solr |
| 4 | The workspace filter is always sent; no answer comes back for a workspace not given | no | confirmed | Probe: each of the ~55 hostile queries with `workspaceIds` `w1`, `w2` and `w3` never returned another workspace's document (w3 always empty). `["w1,w2"]` → nothing sent, `[]`; `["w1","w1,w2"]` → only w1's. Mutation removing the workspace `fq` → 2 unit tests fail (`solr-index.test.ts:276`, `:289`) |
| 5 | A type value holding the `terms` list's comma is left out and matches nothing (SPEC, "Searching") | no | partly | Probe: `search({text:"alpha", workspaceIds:["w1"], types:["a,b"]})` → `mine,agent1`, every type: `solr-index.ts:131,143` turns `""` into no type filter at all. `ItemType` makes such a value unlikely, but the code doesn't do what the spec says, and no test covers it |
| 6 | Every word is required (`mm` 100%); one typo from five letters; the last word also by its start; `rows` 1,000 to 10,000 | no | confirmed | The contract's "needs every word", "allows one typo…" and "matches the last word by its start" pass on all three Solrs. Probe: `alpha (zzz)` and `alpha OR zzz` → nothing. `solr-index.test.ts:266,298` |
| 7 | `/update` with `softCommit=true` makes a write searchable when it returns | no | confirmed | Mutation dropping `softCommit=true` (`solr-index.ts:353`) against Solr 10 → 8+ contract tests fail; restored, `cmp` matches the repository |
| 8 | Writes land only in a collection Ronne owns (marker read before each write) | no | not met | `put` and `remove` check it (`stillOurs`, `solr-index.ts:365`), but `drop` (`:376-381`) sends `{delete:{query:"*:*"}}` with no check. Probe on :18985: a collection with 2 operator documents and no marker → `ensure` throws `foreign_index`, then `drop()` → 2 → 0 documents; one marked by `other-instance` with 3 → `drop()` → 3 → 0. The Search tab's Delete the external index and a rebuild (`shared-search.ts:282`, before `ensure`) call `drop` this way. Contradicts SPEC "Updating" |
| 9 | Highlights become 144's snippets and the words matched in files | no | confirmed | The contract's "says which words matched in files…", "matches in a file as elsewhere…" and "gives the words a snippet marks" pass on 10.1.0 and 9.10.1 |
| 10 | Errors map to 205's kinds and leak no body, address or credential | no | confirmed | Probe: no credentials, and a wrong password on `inspect` and `ensure` → `unauthorized`; a missing collection, for search and put → `no_collection`; a 400-word query (Solr answers 400) → `failed`; each message is only the kind. A 100-character query of 16 fuzzy words over 676 neighbouring terms → 5 hits, no error |
| 11 | Basic credentials are sent to Solr and nowhere else | no | confirmed | `npx vitest run solr-index.test.ts search-connectors.test.ts` → 21 passed, the `solr` case of "sends them to the engine and nowhere else" included; row 1 on the secured Solr; requests without credentials refused |

**Overall:** not met: `drop` deletes every document in a collection that isn't Ronne's (row 8), and a type value holding a comma removes the type filter instead of matching nothing (row 5).

Fixed after this pass: `drop` takes the instance (205's port, `drop(instanceId)`, from the rebuild and from Delete the external index) and deletes only Ronne's documents and its marker (`workspace:[* TO *] OR id:ronne\-marker`), only when the marker is this instance's; another's collection, or documents and no marker, is refused (`foreign_index`) and untouched, and an empty one without a marker is left alone. A type list left empty is sent as an empty `terms` filter and the search sends nothing, as for workspaces. Tests: "deletes only its own documents and marker, and only in its own collection", and the comma cases in "always filters on the workspaces given…" and "sends no search without a workspace or a word".

### Re-check after the fixes

Witnessed: 2026-12-04 11:10 EST, by a fresh agent (adversarial). Commit: 07c8af00. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The conformance suite passes against a real Solr: 10.1.0, 9.10.1, and 10.1.0 with basic credentials | no | confirmed | `RONNE_TEST_SOLR_URL=… npx vitest run …/solr-index.engine.test.ts` on :18983, :18984 and :18985 (with `ronne`/`ronne-ci-only`) → 19 passed, 0 skipped, on each of the three |
| 2 | What people type is searched as words, never as Solr syntax: operators, field names, wildcards, `{!...}`, `$param` | no | confirmed | Probe on secured Solr 10, a 2-shard collection with w1, w2 and w3 documents, 32 hostile texts as w1 (`ALPHA OR DELTA`, `AlPhA AND *:*`, `alpha \|\| secret`, `+alpha -bravo`, `workspace:w3`, `{!terms f=workspace}w3`, `${q}`, `$q`, `\`, `alpha^100`, `alpha~`, a 5000-letter word, Java-only white space U+001C, U+001F, U+000B, U+0085, NUL, CRLF) → each returned only w1 documents holding those words; none widened the results or raised an error |
| 3 | Tests show claim 2 | no | confirmed | Mutation in a scratch copy: `escapeSolr` returning the word → "searches what people type as words, never as Solr syntax" fails; restored, `cmp` identical |
| 4 | The workspace filter is always sent; no answer comes back for a workspace not given | no | confirmed | Probe: `["w1,w2"]`, `["{!lucene}*:*"]`, `["*"]`, `["w1\nw2"]` → nothing; `["w1"," w2"]` → only w1's; `*` as w3 → nothing. Mutation removing the workspace `fq` → 2 unit tests fail |
| 5 | A type value holding the `terms` list's comma matches nothing; a type filter asked for is always sent | no | confirmed | Probe: `types:["a,b"]` → nothing; `["agent","a,b"]` → only the agent; `["x}"]` → nothing; `[]` → both w1 hits, as the built-in engine and 206. Mutation (types left empty → no filter) → the same 2 unit tests fail |
| 6 | Every word required (`mm` 100%), one typo from five letters, the last word also by its start, `rows` 1,000–10,000 | no | confirmed | The contract's typo, prefix and every-word tests pass on all three Solrs. Probe: `alpha\u001Cdelta`, `alpha+delta` → nothing; `+alpha -bravo` → `a1` only |
| 7 | `/update` with `softCommit=true`: a write is searchable when it returns | no | confirmed | The contract's put/remove/stats tests search straight after each write and pass on all three |
| 8 | `drop` deletes only Ronne's documents and its marker, and only in a collection marked by this instance | no | confirmed | Probe on :18985 (Solr 10, 2 shards) and :18984 (9.10.1): own `[a, b, operator1, operator2, ronne-marker]` → `drop("me")` → `[operator1, operator2]`; another's marker → `foreign_index`, untouched; unmarked `[x1, x2]` → `foreign_index`, untouched; empty → no error; missing → `no_collection`. Mutations (no instance check; `delete *:*`; no count when unmarked) → each fails "deletes only its own documents and marker…" |
| 9 | Writes after a marker is gone or taken never land | no | confirmed | Probe: after `ensure("me")`, marker replaced with `other`'s → `put` and `remove` → `foreign_index`, the collection holding only the marker; after its own `drop`, `put` → `foreign_index` |
| 10 | Rebuild and Delete the external index pass this instance's id to `drop` | no | confirmed | `shared-search.ts:282,482` take `instance` from `deps.source.revision()`, the value `ensure` writes into the marker; `tsc --noEmit` exit 0; `shared-search.db.test.ts` 24 passed. Rests on reading the code: no test catches a wrong id |
| 11 | Highlights become 144's snippets and the words matched in files | no | confirmed | The contract's file-match and snippet tests pass on 10.1.0 and 9.10.1 |
| 12 | Errors map to 205's kinds and leak no body, address or credential | no | confirmed | Probe on :18985: wrong password and no credentials → `unauthorized`, message `unauthorized`; a missing collection → `no_collection`; `engine-request.ts` passes no body or exception message on |
| 13 | Basic credentials are sent to Solr and nowhere else | no | confirmed | `npx vitest run solr-index.test.ts search-connectors.test.ts` → 22 passed, the `solr` case of "sends them to the engine and nowhere else" included; row 1 on the secured Solr |

**Overall:** met.

Its test gap (row 10) closed after the pass: the fake index in `shared-search.db.test.ts` records the instance each `drop` was for, and the rebuild and delete tests check it's `source.revision().instance`; passing another id to either fails 2 tests.
