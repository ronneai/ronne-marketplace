# 206 — OpenSearch and Elasticsearch connector

> Milestone: M22 · Depends on: 205, 142, 144 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Global search") · Contracts: none changed

## Goal

One connector for OpenSearch and Elasticsearch, whose search APIs are still close enough to share
it, so root can point Ronne's search at either (205), with results that behave like the built-in
engine's (142, 144).

## Scope

**In:**
- **One adapter, two flavours** behind 142's port, talking to the engines' REST API with `fetch`
  (no client library, so no new dependency): the flavour is the engine chosen in 205, checked
  against what the cluster reports (`GET /`).
- **Versions** (task 1, checked 2026-12-04): the current major and the one before it of each.
  | Engine | Supported | Latest seen | Why the older one |
  |---|---|---|---|
  | OpenSearch | 3.x, and 2.19 | 3.10.1 (2026-11-24) | 2.x is maintained until 4.0 ships; 2.19 is its last minor, the one hosted services keep (AWS to 2027-11 standard) |
  | Elasticsearch | 9.x, and 8.19 | 9.5.7 (2026-11) | 8.19 is 8's last minor, maintained until 2027-01-15, supported to 2027-07-15; the upgrade path to 9 goes through it |

  Test connection reads the version from `GET /` (`version.number`, and `version.distribution`
  `opensearch` for OpenSearch), and so does every build before it writes: any 3.x or 2.19+ for
  OpenSearch, any 9.x or 8.19+ for Elasticsearch, is supported; anything else (an older minor, an
  unknown major, the other flavour than the one chosen) stops the build as `unsupported_version`,
  Built-in answering, and Test connection says so. CI runs the oldest and newest of each (OpenSearch
  2.19 and 3.10, Elasticsearch 8.19 and 9.5), pinned in task 4. A new major gets a row here, and the
  oldest one leaves when its vendor stops maintaining it.
- **The index, created by Ronne** when 205 saves: one index named as 205 says, its settings marking
  it Ronne's (`_meta`: the instance id and the mapping's version), and a mapping that matches the
  built-in engine:
  - an analyzer splitting words as the built-in engine and 144's snippets do (a `pattern`
    tokenizer on white space, Unicode separators and punctuation, not the standard tokenizer,
    which keeps `k8s.io` or `a_b` whole), then `lowercase` and `asciifolding`, and no stemmer, for
    `name`, `aliases`, `keywords`, `description` and `contents` (144);
  - `id`, `workspace` and `type` as `keyword` (the workspace filter covers personal workspaces:
    there is no separate owner field);
  - the fingerprint (142) kept, not searched; `contents` stored for highlighting and kept out of
    `_source`;
  - `dynamic: strict`, so nothing else lands in it.
- **Searching** (Claude, task 2: a `multi_match` with the operator `and` needs every word in the
  same field, where the built-in engine needs each word in some field): a `bool` query with one
  `must` clause per word, each a `should` over the fields boosted as 142 ranks them: a `match` with
  `fuzziness: "AUTO:5,1000"` (one typo from five letters, a transposition counting as two, as the
  built-in engine counts) and, for the last word, a `match_bool_prefix` too (its start). `filter`:
  the allowed workspaces (`terms`), always sent, and the types. `size` 1,000; `highlight` on every
  field (with marks from Unicode's private use area) says which fields matched and which words in
  the files, which Ronne folds into 144's `contentsTerms`; 144's snippets are cut by Ronne, as for
  the built-in engine. The hits are ranked as the built-in engine ranks them: the best field
  matched, then the engine's score, then the name.
- **Updating:** the `_bulk` API for 205's batches (index and delete by item id), each with
  `refresh=wait_for`, so a search after a write finds it (205's contract); an item that fails
  fails the batch, a delete of a missing one doesn't. Writes never land in an index that isn't
  this Ronne's (witness, task 3): before each batch the marker is checked, and the batch goes
  through the index's write alias (`<index>.ronne-write`, put on it by every `ensure`) with
  `require_alias=true`, so an index deleted at any moment is never created again by a write; a
  shared build is recorded only if the index is still this instance's at its end. The alias must
  be on this index alone, as its write index (`is_write_index`, so the engine refuses a second
  write index added on another): one already on another index is refused by `ensure`, and each
  write and `inspect` checks it again, so a moved alias is never followed. No ingest pipeline runs
  on it: the index is created with `default_pipeline` and `final_pipeline` set to `_none` (an
  index template's can't override them), each `_bulk` sends `pipeline=_none`, and an index with a
  pipeline set afterwards is refused like another's. On OpenSearch no search pipeline runs either
  (`index.search.default_pipeline` `_none` at creation, `search_pipeline=_none` on each `_search`,
  one set afterwards refused). An index template's settings and mappings merge into the index
  Ronne creates, so `ensure`, each write and `inspect` compare the index with what Ronne sent: its
  analysis settings and mapping exactly (a default search analyzer, a key added to its tokenizer,
  a field added to its mapping), no similarity, and no alias but its write alias (one would read
  Ronne's documents, file text included). Any difference refuses the index (`foreign_index`) until
  the operator removes the template and Ronne builds the index again. The create request also
  pins what a template would otherwise set: one shard (scores are counted per shard, so more would
  rank Ronne's hits by the documents beside them) and no slow log (it would copy documents, file
  text included, and readers' words into the engine's log). A template's limits that Ronne's
  requests exceed (`index.max_result_window`, `index.highlight.max_analyzed_offset`, a write block,
  `refresh_interval: -1`) make searches or writes fail, reported, never answer differently. Not
  pinned or compared, and so the operator's to keep off Ronne's index: settings of plugins and
  policies (OpenSearch's pull-based ingestion and Index State Management, Elasticsearch's index
  lifecycle and, from 8.16, `index.mapping.ignore_above`), and rights over the whole cluster
  (snapshots, cluster settings), which reach every index whatever Ronne does. A batch any item
  of which the engine reports in another index fails. What remains: someone who, in the milliseconds between the check and the
  `_bulk`, takes the write index away from this one (moving the alias, rolling it over, or deleting
  the index and re-aliasing) gets that one batch written elsewhere; the batch is reported failed,
  and the next write and the build's end check fail too. Each needs alias or delete rights on
  Ronne's own index, which already reach its documents, so Ronne doesn't defend against it.
- **Authentication:** a username and password (basic) on both; an API key (`Authorization: ApiKey`)
  on Elasticsearch, and on OpenSearch where its security plugin accepts one.
- **Errors mapped** to 205's kinds: unreachable, timeout, refused credentials, unsupported version,
  index not Ronne's, other (the status, never the body).
- **Tests:** the conformance suite (205) against a real OpenSearch in CI, in a job that runs when
  the search code changes and every night, as the database tests (test-runs.md), and a real
  Elasticsearch in the same job (Decision 3).

**Out** (and where it goes instead):
- **AWS SigV4, Elastic Cloud's own sign-in flows, client certificates:** 205's Out.
- **Index aliases, shards and replicas tuning:** one shard, always (a template's count is
  overridden); replicas are the cluster's default, and the operator can change them afterwards.
- **Elasticsearch's and OpenSearch's semantic and vector search:** later, as 142.

## Behaviour

- **Differences from the built-in engine,** for the Documentation: scores are the engine's own
  (BM25), so equal-looking results can order differently; the last word is also read as a start,
  as the built-in engine does, so matching is the same there; highlights mark the engine's
  matches, which may include a fuzzy one.
  Folding goes further (witness, task 3): `asciifolding` also maps letters that aren't a base
  letter and an accent, such as ß to ss, æ to ae, ø to o, ł to l and the ligature ﬁ to fi, so
  "strasse" finds "Straße" and "lodz" finds "Łódź", which the built-in engine (NFD, accents taken
  off) doesn't; and an emoji stuck to a word counts as one typo, so "rocket" finds "🚀rocket".
  Matching the built-in engine exactly would need the ICU plugin, which a cluster may not have; the
  engine finding more is the safer side, every hit being checked again in the database.
- **A mapping that changes in a later Ronne** gets a new version in `_meta` and in 205's index key
  (`mappingVersion`, Claude, task 2): the new key is a switch, so Built-in answers while `ensure`
  deletes this instance's index with the older mapping and builds it again from nothing; a mapping
  is never edited in place. An index with a newer mapping than this Ronne knows is not its to
  write (`foreign_index`).
- **Size** on the Search tab and the System page is the index's store size (`_stats/store`, the
  primaries), which changes as the engine writes its segments, not with each item.

## Edge cases

- **Elasticsearch 8+'s compatibility headers:** the adapter sends plain `application/json`, which
  Elasticsearch 8 and 9 and OpenSearch take, and reads both engines' answers; it never sends
  `compatible-with` headers, which none of the supported versions needs.
- **A security plugin off (a local cluster over `http://` the operator allowed):** works without
  credentials; the tab says none are set.
- **Very large `contents`:** 144's cap applies before sending; the mapping doesn't store the
  contents' source beyond what highlighting needs (`contents` stored for highlighting only).

## Documentation

- **Settings › Search engine** (`settings#search`): connecting OpenSearch and Elasticsearch, the versions,
  the credentials each takes, and the differences above.
- **Install guide:** pointing Ronne at an existing cluster, and a cluster on a private network.
- Helpers: none new (205's).

## Acceptance criteria

- [ ] The conformance suite passes in CI against OpenSearch and Elasticsearch, each supported
  major.
- [ ] Ronne creates its index with the mapping above, refuses one that isn't its own, and builds a
  new one when the mapping's version changes.
- [ ] Searches, updates, snippets and errors work as above with basic credentials and with an API
  key.
- [ ] The Documentation says what the connector does and how it differs.

## Decisions

1. **One connector for both** (Claude): the query, mapping and bulk APIs Ronne uses are the same in
   both; the differences are authentication and version checks, kept inside the adapter.
2. **`fetch`, not the vendors' clients** (Claude): two clients (`@opensearch-project/opensearch`,
   `@elastic/elasticsearch`, both Apache-2.0) for a handful of calls would be two dependencies to
   keep current, each pinned to its own engine's versions.

3. **Elasticsearch runs in CI, under an exception** (owner, 2026-12-02): its licences (Elastic
   License 2.0, SSPL, AGPL) are on the policy's not-allowed list, but only a real Elasticsearch
   proves the connector. The dependency policy's E-17 allows its image as a CI test service for this
   job only, as MySQL and MariaDB run; Ronne never ships, links or needs it, and adds no Elastic
   package.

## Open questions

None.
