# 207 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. Versions.** Check Solr's current releases and record the supported majors in SPEC.md.
  *Done when:* SPEC.md lists them.

- [x] **2. The adapter: fields and marker.**
  The field type and fields through the Schema API, the marker document, refusing a collection
  that holds something else, new fields for a new schema version, a classic schema reported.
  *Done when:* unit tests with recorded answers cover each, and the fields are added on a real Solr.

- [x] **3. Searching, updating, snippets and errors.** [risky]
  `edismax` with escaped words, fuzzy and prefix forms, the `terms` filter on workspaces, `/update`
  and commits, highlights to 144's snippets, the error kinds, basic credentials.
  *Done when:* the conformance suite passes against a real Solr, and tests show Solr syntax in a
  query (operators, field names, wildcards, `{!...}`) is searched as words and the workspace filter
  is always sent.

- [x] **4. CI.** Solr in 206's search job, the image pinned by tag and digest in the dependency
  policy's table.
  *Done when:* the job passes on a branch.

- [x] **5. Documentation.** `settings#search` (connecting, the collection, versions, differences), the
  install guide.
  *Done when:* the docs render tests pass.

## Notes

- Task 4: the three Solr jobs (9.10, 10.1, 10.1 with basic authentication) passed on #360, run 2026-12-04.
