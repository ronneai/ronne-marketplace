# 206 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. Versions and decision.** Check the vendors' current OpenSearch and Elasticsearch
  releases and record the supported majors in SPEC.md (Elasticsearch in CI is decided: E-17).
  *Done when:* SPEC.md lists the versions.

- [x] **2. The adapter: index, mapping and marker.**
  Creating the index, `_meta`, refusing one that isn't Ronne's, a new index for a new mapping
  version, the flavour check; 205's port: `ensure`, `drop`, `inspect` (Test connection: the
  version, whether it's supported, whose index), and the index port's `stats` (the items, and the index's store size from
  `_stats`), registered in `SEARCH_CONNECTORS`.
  *Done when:* unit tests with recorded answers cover both flavours, and the index is created on a
  real OpenSearch.

- [ ] **3. Searching, updating, snippets and errors.** [risky]
  The query with the workspace filter, `_bulk`, highlights to 144's snippets, the error kinds,
  basic credentials and API keys.
  *Done when:* the conformance suite passes against a real OpenSearch, and tests show the workspace
  filter is always sent and credentials never logged; the admin e2e test switches to a fake
  OpenSearch server (as `fake-skillspector.mjs` stands in for the scanner) and back (205's task 7
  left this here: it needs a connector).

- [ ] **4. CI.** The search job (when the search code changes, and nightly), the images pinned by
  tag and digest in the dependency policy's table, Docker Hub pulls counted (docker-hub-pulls.md);
  Elasticsearch from `docker.elastic.co` under E-17, used by this job only.
  *Done when:* the job passes on a branch, and `docs/knowledge/test-runs.md` lists it.

- [ ] **5. Documentation.** `settings#search` (connecting, versions, differences), the install guide.
  *Done when:* the docs render tests pass.

## Notes
