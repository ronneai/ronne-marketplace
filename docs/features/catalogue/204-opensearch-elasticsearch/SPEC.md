# 204 — OpenSearch and Elasticsearch connector

> Milestone: M22 · Depends on: 203, 142, 144 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Global search") · Contracts: none changed

## Goal

One connector for OpenSearch and Elasticsearch, whose search APIs are still close enough to share
it, so root can point Ronne's search at either (203), with results that behave like the built-in
engine's (142, 144).

## Scope

**In:**
- **One adapter, two flavours** behind 142's port, talking to the engines' REST API with `fetch`
  (no client library, so no new dependency): the flavour is the engine chosen in 203, checked
  against what the cluster reports (`GET /`).
- **Versions:** the current major and the one before it of each (OpenSearch 2 and 3, Elasticsearch
  8 and 9 when this was written); task 1 checks the vendors' current releases and the spec records
  the list before the adapter lands.
- **The index, created by Ronne** when 203 saves: one index named as 203 says, its settings marking
  it Ronne's (`_meta`: the instance id and the mapping's version), and a mapping that matches the
  built-in engine:
  - an analyzer with the standard tokenizer, `lowercase` and `asciifolding`, and no stemmer, for
    `name`, `aliases`, `keywords`, `description` and `contents` (144);
  - `workspace`, `personal_owner` and `type` as `keyword`;
  - the fingerprint (142) stored, not indexed.
- **Searching:** a `bool` query whose `must` is a `multi_match` of type `bool_prefix` (the last word
  by its start) over the fields boosted as 142 ranks them, `fuzziness: "AUTO:5,1000"` (one typo
  from five letters), the operator `and`; `filter` on the allowed workspaces (`terms`), the
  workspace and the types; `size` 1,000; `highlight` on `contents` for 144's snippets (160
  characters, one fragment per file match), turned into 144's `{ path, snippet }`.
- **Updating:** the `_bulk` API for 203's batches (index and delete by item id), with
  `refresh=wait_for` on the last batch so a search after an update finds it.
- **Authentication:** a username and password (basic) on both; an API key (`Authorization: ApiKey`)
  on Elasticsearch, and on OpenSearch where its security plugin accepts one.
- **Errors mapped** to 203's kinds: unreachable, timeout, refused credentials, unsupported version,
  index not Ronne's, other (the status, never the body).
- **Tests:** the conformance suite (203) against a real OpenSearch in CI, in a job that runs when
  the search code changes and every night, as the database tests (test-runs.md); Elasticsearch as
  the open question below decides.

**Out** (and where it goes instead):
- **AWS SigV4, Elastic Cloud's own sign-in flows, client certificates:** 203's Out.
- **Index aliases, shards and replicas tuning:** the cluster's defaults; the operator can change
  them on the index Ronne created.
- **Elasticsearch's and OpenSearch's semantic and vector search:** later, as 142.

## Behaviour

- **Differences from the built-in engine,** for the Documentation: scores are the engine's own
  (BM25), so equal-looking results can order differently; `bool_prefix` reads every word's start
  as well, so a word typed in full is also found as the start of a longer one (as with the
  built-in engine's last word); highlights mark the engine's matches, which may include a fuzzy one.
- **A mapping that changes in a later Ronne** gets a new version in `_meta`: the adapter builds a new
  index beside the old one, then swaps (203's build), never editing a mapping in place.

## Edge cases

- **Elasticsearch 8+'s compatibility headers:** the adapter sends plain JSON and reads both
  engines' answers; a cluster that requires `compatible-with` headers is answered by sending them.
- **A security plugin off (a local cluster over `http://` the operator allowed):** works without
  credentials; the tab says none are set.
- **Very large `contents`:** 144's cap applies before sending; the mapping doesn't store the
  contents' source beyond what highlighting needs (`contents` stored for highlighting only).

## Documentation

- **Admin › Search engine** (`admin#search`): connecting OpenSearch and Elasticsearch, the versions,
  the credentials each takes, and the differences above.
- **Install guide:** pointing Ronne at an existing cluster, and a cluster on a private network.
- Helpers: none new (203's).

## Acceptance criteria

- [ ] The conformance suite passes against OpenSearch (both supported majors) and Elasticsearch, as
  the open question decides.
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

## Open questions

- **Testing against Elasticsearch.** Elasticsearch itself is under the Elastic License, SSPL and
  AGPL, which the dependency policy forbids "including as a dev dependency". Ronne never ships or
  links it (the operator runs it, as MySQL), but a CI job pulling its image is closer to using it.
  Options: (a) an exception recorded in the policy, for a CI test service only, as MySQL and MariaDB
  are run today; (b) test Elasticsearch by hand before each release, with recorded answers in unit
  tests, and only OpenSearch in CI. Owner to decide before task 4.
