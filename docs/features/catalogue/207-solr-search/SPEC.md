# 207 — Solr connector

> Milestone: M22 · Depends on: 205, 142, 144 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Global search") · Contracts: none changed

## Goal

A connector for Apache Solr, so root can point Ronne's search at a Solr collection (205), with
results that behave like the built-in engine's (142, 144).

## Scope

**In:**
- **An adapter behind 142's port**, on Solr's JSON APIs with `fetch` (no client library).
- **Versions** (task 1, checked 2026-12-04): the current major and the one before it, as 206.
  | Engine | Supported | Latest seen | Why the older one |
  |---|---|---|---|
  | Solr | 10.x, and 9.10+ | 10.1.0 (2026-10-27) | Solr gives the previous major occasional critical fixes; 9.10 (9.10.1) and 9.11 (2026-10-04) are the 9.x minors still released, 9.11 a month before 10.1 |

  SolrCloud and a standalone core alike (the collection or core name is 205's index name).
  Test connection reads the version from `GET <address>/admin/info/system` (`lucene.solr-spec-version`),
  and so does every build before it writes: any 10.x or 9.10+ is supported; anything else stops the
  build as `unsupported_version`, Built-in answering, and Test connection says so. CI runs the
  oldest and newest (9.10.1 and 10.1.0, the official `solr` image), pinned in task 4. A new major
  gets a row here, and the older of the two then leaves.
- **The collection is the operator's, the fields are Ronne's:** the operator creates the collection
  or core (with the `_default` configset, the install guide shows the command); when 205 saves,
  Ronne adds its field type and fields through the Schema API, if missing, and a marker document
  (the instance id and the schema's version) that says the collection is Ronne's. A collection with
  documents and no marker is refused. (Claude, task 2:) the marker is the document `ronne-marker`
  (item ids are ULIDs, never that), with the fields `ronne_instance` and `ronne_schema`, read in
  real time (`/get`) before every write, so a write never follows a marker another instance took
  or that's gone. A field or the field type of Ronne's name defined otherwise, or a unique key other
  than a string `id`, refuses the collection (`foreign_index`), never changes it. Two new failure
  kinds, with words on the Search tab: `no_collection` (the collection doesn't exist: the operator
  creates it) and `schema_not_managed` (below). Test connection says "missing" for an empty
  collection without Ronne's fields, in Solr's own words (Ronne adds the fields, never the
  collection). The collection should have a configset of its own (`solr create` copies `_default`
  for it): Ronne's fields go into the configset's schema, so a shared one would get them too.
- **The field type:** the standard tokenizer, `LowerCaseFilter` and `ASCIIFoldingFilter`, no stemmer,
  for `name`, `aliases`, `keywords`, `description` and `contents` (144); `workspace`,
  `personal_owner` and `type` as strings; the fingerprint stored, not indexed.
- **Searching:** `edismax` with `qf` boosted as 142 ranks the fields, every word required (`mm`
  100%), a word of five letters or more with `~1`, the last word also by its start (`word*`); the
  query's words escaped, never passed as Solr syntax; `fq` with the `terms` parser on the allowed
  workspaces, and on the workspace and the types; `rows` 1,000; the highlighter on `contents` for
  144's snippets. (Claude, task 3:) the words are split as the built-in engine splits them and
  folded before they're sent, so Solr's upper-case operators (`AND`, `OR`, `NOT`) never reach it;
  every character Solr's syntax reads is escaped; `uf=-*` (no field names) and
  `lowercaseOperators=false` are sent too, and a query never starts with `{!`. A workspace or type
  value holding the `terms` list's comma is left out (it matches nothing), so the list can't be
  widened; a filter asked for is always sent, and with no workspace or type left nothing is sent
  (witness, task 3). `rows` is 1,000, more when 205 asks (one over
  its limit), up to 10,000, as 206. The highlighter (unified, marks from Unicode's private use area)
  runs on every field, so the hits are ranked as the built-in engine ranks them (best field matched,
  Solr's score, then the name), and reads up to 144's largest stored text.
  Not Ronne's to pin, as 206's plugin settings: the collection's `solrconfig.xml` (a request
  handler's `invariants` or `appends`, update processor chains) is the operator's, with rights on
  the collection itself, which already reach its documents.
- **Updating:** `/update` with JSON for 205's batches (add, and delete by id), each with
  `softCommit=true` (Claude, task 2: 205's contract needs a write searchable when it returns, which
  `commitWithin` doesn't give; Solr's own hard commits keep it on disk). Delete the external index
  (205) and a rebuild delete Ronne's documents and its marker (`workspace:[* TO *]` and the marker's
  id), only when the marker is this instance's (witness, task 3: 205's `drop` takes the instance);
  another's collection, or one holding documents without a marker, is refused (`foreign_index`)
  and left as it is. The collection and its fields stay, the operator's.
- **Authentication:** basic (Solr's Basic Authentication plugin); no credentials when the
  operator's Solr has none and the address is one they allowed.
- **Errors mapped** to 205's kinds.
- **Tests:** the conformance suite (205) against a real Solr (the official `solr` image, Apache-2.0)
  in CI, in the same job as 206's.

**Out** (and where it goes instead):
- **Creating the collection or core:** the operator's (Solr's Collections API needs admin rights a
  search connection shouldn't have).
- **Kerberos, JWT and PKI authentication:** later, if asked.
- **Solr's dense vector search:** later, as 142.

## Behaviour

- **Differences from the built-in engine,** for the Documentation: scores are Solr's (BM25);
  a fuzzy word and a prefix word are scored without Solr's term statistics, so they rank below an
  exact match of the same word; highlighting marks Solr's matches. Folding goes further, as 206's
  (`ASCIIFoldingFilter`: ß to ss, ł to l). Two letters swapped are one typo to Solr and two to
  the built-in engine (Claude, task 2): Ronne drops a hit whose only match for a word is such a
  swap, read from the highlights; a word whose match it can't see there keeps its hit.
- **Size** on the Search tab and the System page: not reported (Solr gives a core's size, not a
  collection's across its shards).
- **A schema that changes in a later Ronne:** new fields are added; a field whose type changes gets
  a new name (`contents_v2`), and 205's rebuild fills it, as Solr can't change a field in place.

## Edge cases

- **Query syntax in what people type** (`name:x OR *:*`, quotes, brackets): escaped, so it is
  searched as words; tested.
- **A managed schema turned off** (`ClassicIndexSchemaFactory`): the Schema API refuses; Test
  connection says the collection's schema must be managed, or the fields added by hand as the
  install guide lists them (`schema_not_managed`, told by the collection's `schemaFactory`, never
  by the answer's text). A classic schema with the fields added by hand works.
- **SolrCloud with a collection on several shards:** works as one collection; nothing shard-aware.

## Documentation

- **Settings › Search engine** (`settings#search`): connecting Solr, creating the collection, the
  versions, credentials, and the differences above.
- **Install guide:** the `solr create` command and the fields for a classic schema.
- Helpers: none new (205's).

## Acceptance criteria

- [ ] The conformance suite passes against Solr (each supported major) in CI.
- [ ] Ronne adds its fields to the operator's collection, marks it as its own, refuses one that
  holds something else, and adds new fields when the schema's version changes.
- [ ] What people type is never read as Solr syntax (tested with operators, field names, wildcards
  and local parameters such as `{!...}`).
- [ ] Searches, updates, snippets and errors work as above, with and without basic credentials.
- [ ] The Documentation says what the connector does and how it differs.

## Decisions

1. **The operator creates the collection** (Claude): creating collections takes Solr admin rights;
   a connection that only reads, writes documents and edits its own fields is the least it needs.
2. **`edismax` with escaped words, not the standard parser** (Claude): the standard parser reads
   what people type as Solr syntax; escaping every word and building the fuzzy and prefix forms in
   Ronne keeps the query to what 142 says.

## Open questions

None.
