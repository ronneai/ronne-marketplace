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
