# 201 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. The stored listing.** [risky] Migration for `import_source_listings` (repository id
  unique, commit, read at, read by, last error and when, rows as JSON), its repository interface and
  Kysely repository; 152's repository update forgets the listing when the URL, host kind or branch
  changes, or the Read use is taken away, and its delete deletes it.
  *Done when:* `*.db.test.ts` on SQLite and the three servers: save, read, replace, forget on each
  of the three changes, kept on a name or token change, gone with the repository.

- [x] **2. Reading a source.** [risky] An `imports` service: list the `read` repositories with
  their stored listing and counts; read one source (stored, or fetched when none); refresh through
  154's reader (hosts list, limits, the 60 looks an hour), one read at a time per repository; a
  failed read kept with its error; each row's state worked out at view time from the licence list
  and `item_imports`. Every call checks imports are on and *Who may import*, and answers "Not a
  source" for push-only, missing or unseen repositories alike.
  *Done when:* service tests cover each state, the licence list changing between views, a failed
  refresh keeping the listing, the rate limit, two refreshes at once reading once, and a refused
  person, a push-only repository and a missing one answering the same.

- [x] **3. The handoff to `/import`.** [risky] `/import?source=…&item=…` opens at step 3 with
  those items; the server checks each item is in the listing and can be imported by this person,
  and leaves out the rest with a notice.
  *Done when:* tests for a good handoff, an item not in the listing, one that can't be imported, a
  repository the person can't see, and root's permission-note rows.

- [x] **4. The pages.** Sidebar entry under Governance & reviews (shown by the same check),
  `/sources` and `/sources/<id>` with states, filters, search, paging at 50, Refresh, *No longer
  in the repository*, Import…; the New item line and `/import`'s step 1 link to Sources; messages
  in en, pt and fr.
  *Done when:* component tests for each state and the empty page, the nav test for who sees the
  entry, the translation tests, and an end-to-end run: open a source, tick two items, Import…,
  land on step 3 with both.

- [x] **5. Documentation.** The Import topic's **External sources** section (`#browse`) (website and both `topics.ts`),
  the Git repositories sentence in Settings, the helper on `/sources`, the New item line.
  *Done when:* the docs render tests pass, `docs-links` finds the section, and the helper's link
  lands on it.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.
