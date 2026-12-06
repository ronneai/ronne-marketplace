# M22 — Global search

> [All milestones](README.md) · [Features index](../README.md)

Planned on 2026-10-29, with M21, M23, M24, M25, M26, M27: why, and in what order, in [the milestones](README.md#planned-on-2026-10-29).

Changed on 2026-12-02 (owner): items are searched in the catalogue, the box on every page (143)
waits as a jump box over more than items, and root may point the search at OpenSearch,
Elasticsearch or Solr instead of the built-in engine (205–207). Built in the order 142, 144, 205,
206, 207; **released together**: the milestone ships with every engine or not at all.

| ID | Feature | Depends on | Status |
|---|---|---|---|
| [142](../catalogue/142-search-index/SPEC.md) | Search index in the server: MiniSearch inside the web app's process (no new image or service) over each item's listed version (full name, old names, type, description, keywords); rebuilt in the background per catalogue revision, by each replica; filtered by the workspaces the reader sees and every hit checked again; today's `LIKE` until the first build; the catalogue's search and `GET /api/v1/items?q=` on it, Best match first, every filter and sort kept | 018, 019, 079, 093, 114, 118 | done (the Documentation in ronne-web `docs/marketplace-142-search`) |
| [143](../catalogue/143-search-everywhere/SPEC.md) | Search on every page: on hold (owner, 2026-12-02), to come back as a jump box (⌘K) over items, submissions and reviews, workspaces, pages and the Documentation's topics; items are searched in the catalogue meanwhile | 142, 119, 120, 066, 067, 129 | on hold |
| [144](../catalogue/144-search-file-contents/SPEC.md) | File contents in search, at scale: `search_texts` holds each version's text files (8 KiB of each indexed by default), written at publish and backfilled; snippets with the file path in the catalogue; `rmk search` and MCP `search_items` say where they matched; `RONNE_SEARCH_CONTENTS`; `bench:search` at 1k, 5k and 10k items | 142, 044, 015, 022, 027 | done |
| [205](../catalogue/205-search-engine-settings/SPEC.md) | Search engine settings and a shared index: Admin › Settings › Search to choose Built-in, OpenSearch, Elasticsearch or Solr (environment variables win), write-only encrypted credentials, address checks as 136's, Test connection, Rebuild and Status; a confirmed, audited switch built in the background; one process updating a shared index under a lease; the built-in index or `LIKE` when the engine is down; every result still checked in the database; a conformance suite every adapter passes | 142, 144, 136, 098, 100 | done (the Documentation in ronne-web `docs/marketplace-205-search-engine`) |
| [206](../catalogue/206-opensearch-elasticsearch/SPEC.md) | OpenSearch and Elasticsearch connector: one adapter on their REST API (no client library), the index and mapping created by Ronne (accents folded, no stemming), `bool_prefix` with one typo from five letters, workspace filters, `_bulk` updates, highlights as snippets, basic credentials or an API key; the conformance suite in CI | 205, 142, 144 | done |
| [207](../catalogue/207-solr-search/SPEC.md) | Solr connector: the operator's collection, Ronne's fields through the Schema API, `edismax` with escaped words, fuzzy and prefix forms, `terms` filters on workspaces, JSON updates, highlights as snippets, basic credentials; the conformance suite in CI | 205, 142, 144 | done |
| [210](../catalogue/210-search-rate-limit/SPEC.md) | Search rate limit and audited index changes: 60 searches with words a minute per person, the catalogue and the API together (109's limiter), the catalogue's warning and the API's 429; rebuilding and deleting the external index in the audit log (owner, 2026-12-06, from the 0.8.0 threat model) | 109, 142, 205 | in progress |
