# 205 — Search engine settings and a shared index

> Milestone: M22 · Depends on: 142, 144, 136, 098, 100 · Design: [MVP §9.4](../../../MVP/MVP.md#94-database) ("Search"), [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Global search") · Contracts: none changed (the read API answers as 142 says, whatever the engine)

## Goal

Ronne searches with its built-in engine (142), and some organisations already run a search
cluster they want it to use: Elasticsearch, OpenSearch or Solr (owner, 2026-12-02). This feature is
the switch: root (or the operator) chooses the engine in Admin › Settings › Search, connects it and
rebuilds it, and Ronne keeps one shared index current, falls back when it's down, and still checks
every result itself. The connectors are 206 (OpenSearch and Elasticsearch) and 207 (Solr); all
three engines are released together, with M22 (owner, 2026-12-02).

## Scope

**In:**
- **Admin › Settings › Search** (root only), as 136's Scanner tab:
  - **Engine:** Built-in (the default), OpenSearch, Elasticsearch, Solr;
  - for an external engine: the address, the index (or Solr collection) name, prefilled
    `ronne-<instance id>` so two instances can share a cluster, and the credentials: a username and
    password, or an API key (OpenSearch and Elasticsearch), each write-only;
  - **Test connection**, on the engine saved: reaches the engine, reads its version, and says
    whether it's supported and whether the index exists and is Ronne's (a marker in its settings or
    schema);
  - **Rebuild the index**, once the external engine answers: deletes it and builds it again from
    the database, Built-in answering meanwhile, with its progress (the items copied so far, as the
    process building counts them). Built-in has no Rebuild: every process builds its own at start;
  - **Status**: the engine answering searches now, the revision indexed, the item count, the
    index's size, the last update and the last error (its kind and time, never a response body).
    The size is the engine's own store size for an external engine ("not reported" when it doesn't
    say), and for Built-in the text indexed: MiniSearch can't say what memory it takes, so the label
    says "Text indexed", not "Size".
- **Write-only credentials, encrypted at rest**, exactly as 136's key, sealed with the engine and
  the address's origin they were typed for and kept only while they open for the ones chosen
  (Built-in keeps them, for switching back), the username write-only too: AES-256-GCM under a key
  derived from `AUTH_SECRET` with 136's `info` string for secret settings, the setting's key
  (`search_credentials_enc`) bound in as associated data so the value opens nowhere else, re-encrypted by `rotate-secret`
  (098), "No credentials" with a notice when they no longer decrypt; never sent to the browser,
  written to the audit log or logged.
- **Address checks**, exactly as 136's endpoint: `https://` only, and `http://`, private, loopback,
  link-local and metadata addresses only for a host the operator lists in `RONNE_SEARCH_HTTP_HOSTS`
  (a cluster on the same private network is the usual case, so the install guide says how);
  checked on save and before each connection, stored normalised, no redirects followed, the same
  limit on DNS rebinding written down.
  An address set in `RONNE_SEARCH_URL` is the operator's, so its host passes as if listed (Claude,
  2026-12-04: asking the operator to list the host they just wrote would add nothing). An address
  root types has no query or fragment, and is at most 2,048 characters.
- **Environment variables, which win** (136's rule): `RONNE_SEARCH_ENGINE` (`builtin`,
  `opensearch`, `elasticsearch`, `solr`), `RONNE_SEARCH_URL`, `RONNE_SEARCH_INDEX`,
  `RONNE_SEARCH_USERNAME`, `RONNE_SEARCH_PASSWORD`, `RONNE_SEARCH_API_KEY`; the tab shows them as
  set by the server, read-only, never the secrets.
- **Switching, confirmed and audited:**
  - choosing an external engine shows what it means before Save: every listed item's metadata and
    file contents (144), private workspaces' included, are copied to that engine, and whoever runs
    it can read them; root confirms;
  - the new engine's index is built in the background, and the current engine keeps answering
    until it's complete; then the switch happens, in one step. From one external engine or address
    to another, the built-in engine answers meanwhile: the old one's address and credentials were
    replaced on Save, so Ronne can no longer reach it (Claude, 2026-12-04). An index is known by its
    name and a digest of the engine and address, so an index at a new address is built from
    nothing, never trusted;
  - `settings.search` in the audit log: the engine, the address's host, the index name and
    `credentialsChange` (`set`, `replaced`, `removed`), never the credentials or the full address.
- **One shared index, one writer.** An external index is shared by every process, so only one
  updates it: a lease in a new `search_state` row (engine, index, revision indexed, holder,
  `lease_expires_at`), taken and renewed in the database (109's `writeTransaction`, the row locked), with a
  holder that stops updating as soon as it loses it: it renews before each batch, and records the
  revision only while it still holds the lease, checked in the same transaction. The processes'
  clocks are compared, so they must agree to well within the lease's 30 s. The update is 142's: fingerprints compared,
  changed items sent, in batches (the connector's bulk call), the revision recorded after the last
  batch. The built-in engine keeps one index per process, as 142.
- **The port, as 142 defines it, with a shared conformance suite**: `searchIndexContract(adapter)`
  runs the same tests against every adapter (ranking order, the last word by its start, one typo
  from five letters, accents and case, no word forms, workspace and type filters, update, remove,
  matches, snippets), so 206 and 207 prove they behave as the built-in engine; differences an
  engine can't avoid are listed in its spec and the Documentation.
- **Falling back.** A search the external engine doesn't answer within 2 s, or answers with an
  error, is answered by the built-in engine if this process has one built, else by 142's `LIKE`;
  logged at `warn` (at most once a minute per process, never the query), counted in Status, and
  root sees a warning notice on the Search tab. The built-in index is kept current in every process
  while an external engine is chosen, for this (`RONNE_SEARCH_BUILTIN_FALLBACK=off` drops it, for
  large instances short on memory, falling back straight to `LIKE`).
- **The engine on the System page** (owner, 2026-12-04): with an external engine chosen, 203's
  Services panel on Admin › System gets a row for it ("Search engine (OpenSearch)"), probed as 203
  probes the others: one bare GET with no credentials, `checkSearchAddress` run again first and the
  request sent to the checked addresses only, no redirect followed. OpenSearch and Elasticsearch
  are asked at the address's root and are up with a JSON `version`; Solr at `admin/info/system`
  (the address being Solr's base, `…/solr/`), up with a JSON `lucene`; a 401 or 403 is a secured
  cluster answering, so up too (the Search tab's Status says whether Ronne's credentials work).
  The card also shows the index (owner, 2026-12-04): its items, its size, when it last caught up,
  and "building" while an external index is built, Built-in answering. With Built-in chosen, the
  panel shows a "Search engine (Built-in)" card, always up (it runs inside Ronne: nothing to probe)
  with its index's items, text indexed and last update. The index's state is read at most twice a
  minute, as the probes are, an external engine given 3 seconds to count; when it can't be read,
  the card shows no index details (Built-in's card is left out).
  Built-in runs inside Ronne: no row.
- **Every result is checked again in the database** (142's Decision 4), whatever answers: an
  external index that is stale, misconfigured or written by someone else can't show an item the
  reader can't open.

**Out** (and where it goes instead):
- **The connectors themselves:** 206 (OpenSearch, Elasticsearch) and 207 (Solr).
- **Other engines** (Meilisearch, Typesense, Vespa, a database's own full-text search): later, if
  asked; the port and the conformance suite are what a new connector needs.
- **Managed clouds' own sign-in** (AWS SigV4 and IAM roles for Amazon OpenSearch Service, Azure
  identities): later. A managed cluster with a username and password or an API key works.
- **Client certificates (mutual TLS) and a custom CA:** later; a cluster whose certificate the
  system trusts works. `NODE_EXTRA_CA_CERTS` covers a private CA today, and the install guide says so.
- **Searching anything but items:** as 142.

## Behaviour

- **Saving an external engine** checks the address (before asking to confirm the copy, and again
  on Save) and saves; the build starts at the next search or process start, in whichever process
  takes the lease (Claude, 2026-12-04: Save doesn't connect, so a slow engine never holds up the
  request, and the build has one place to start). The build creates the index if it doesn't exist
  (the connector's mapping or schema) and stops at an index that exists and isn't Ronne's, the
  Status saying "the index holds something else, or another Ronne's: choose another name"; Test
  connection says the same beforehand.
- **While the build runs** the tab shows its progress and Built-in still answering. There is no
  Cancel button: choosing another engine, or Built-in, stops it at its next batch
  (`search.build_cancelled`). A build that fails keeps Built-in answering, shows why, and is tried
  again after a minute.
- **Switching back to Built-in** takes effect at once (every process has its built-in index, unless
  `RONNE_SEARCH_BUILTIN_FALLBACK=off`, when it is built first, `LIKE` answering meanwhile). The
  external index is left as it is unless root ticks **Also delete the index** on the same Save: it
  is deleted first, and if it can't be, nothing is saved.
- **A process that starts** reads the engine from the settings (or the environment), at most every
  5 seconds after that, and asks the external engine once its index is built, falling back as any
  search does.

## Edge cases

- **Two instances pointed at the same index name:** the marker holds the instance id; the second is
  refused ("This index belongs to another Ronne").
- **The external index deleted or emptied from outside:** the lease holder compares every
  fingerprint after it starts and every 10 minutes, besides each catalogue change, and creates the
  index again if it's missing, so it refills it; meanwhile searches find less, or fall back while a
  deleted index answers with an error.
- **The lease holder dies:** another process takes the lease once `lease_expires_at` passes (30 s) and
  goes on from the revision recorded.
- **An engine version the connector doesn't support:** Test connection and Save say which versions
  are; nothing is written.
- **Credentials rejected (401, 403):** the update stops and retries at most once a minute; the tab
  shows "The engine refused the credentials".
- **Restore (099):** `search_state` is restored with the database, so its revision matches the
  restored catalogue revision while the external index still holds what it had before the restore;
  a revision check alone would never update it. So the first lease holder after a process starts
  always compares every fingerprint once, whatever the revisions say, and corrects the index
  (found in 142's task 3).
- **Erase a user (103):** nothing personal is indexed beyond published content and item names.

## Data

- **Migration:** `search_state` (`id` = 1, `engine`, `index_name`, `revision`, `holder`,
  `lease_expires_at`, `last_error_kind`, `last_error_at`, `updated_at`); the engine settings and the
  encrypted credentials in `instance_settings`, as 136's.

## Documentation

- **Settings**, a new section `settings#search` ("Search engine"; Settings has been its own topic
  since the Administration topic was split, so not `admin#search`): Built-in and the external engines,
  what switching copies where, Test connection, Rebuild, Status, falling back, what each engine
  does differently (from 206 and 207).
- **Install guide** and the **Settings** runbook: the `RONNE_SEARCH_*` variables,
  `RONNE_SEARCH_HTTP_HOSTS` for a cluster on a private network, `NODE_EXTRA_CA_CERTS`, and the
  memory the built-in fallback takes.
- **Running Ronne › Monitoring** (`operations#monitoring`), the *Services* part: the search engine's
  row, what it asks and why a secured cluster's 401 shows as up, Built-in's card, and the index's
  items, size (the text indexed, for Built-in) and last update.
- Helpers: on the Search tab, "What changes with another engine?" → `settings#search`.

## Acceptance criteria

- [ ] Root chooses an engine, connects, tests, rebuilds and sees its status in Admin › Settings ›
  Search; the environment variables win and show read-only.
- [ ] Credentials are never in the page, the action's answer, the audit metadata or the logs
  (tested); `rotate-secret` re-encrypts them.
- [ ] An address that is `http://`, private, loopback, link-local or a metadata address is refused
  on save and before each connection unless its host is in `RONNE_SEARCH_HTTP_HOSTS`.
- [ ] A switch asks first, is audited, builds in the background and takes effect only when the new
  index is complete; switching back to Built-in takes effect at once.
- [ ] With several processes, exactly one updates the external index at a time, and another takes
  over when it stops (db tests with two holders).
- [ ] With the external engine down or slow, searches are answered by the built-in engine or
  `LIKE`, root sees the warning, and nothing is shown that the database wouldn't.
- [ ] With an external engine chosen, Admin › System's Services panel shows it up, slow or down, from
  a request with no credentials to an address checked again (probe tests); every card for search
  shows the index's items, size and last update, Built-in's card included (reader and page tests).
- [ ] The conformance suite passes on the built-in adapter (and, in 206 and 207, on theirs).
- [ ] Every word is a message in the three languages; the Documentation and the helper say what the
  feature does.

## Decisions

1. **Built-in by default, an external engine optional** (owner, 2026-12-02): this changes 142's
   Decision 1 from "not a search server" to "not one Ronne needs": a fresh install still needs
   nothing more, and an organisation with a cluster can use it.
2. **Settings and environment variables, the environment winning** (Claude, 136's rule): root can
   switch without a restart; an operator who manages servers by configuration keeps that.
3. **Ronne still checks every result** (Claude): the external engine is a cache someone else runs.
4. **A built-in index kept as the fallback** (Claude): a search that disappears when a cluster is
   down is worse than a slower one; the setting to drop it is for instances that measure the cost.

## Open questions

None.
