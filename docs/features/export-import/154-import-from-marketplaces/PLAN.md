# 154 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it, once the [state witness](../../../knowledge/state-witness.md) met
it ([WITNESS.md](./WITNESS.md)). Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, migrations, deleting data or security checks: it then needs an adversarial pass too.

## Tasks

- [x] **1. Decision.**
  - MVP.md §14.5 and §2 no longer list importing from external marketplaces as out of scope (only
    federation stays out); §15's "Import" row points at 154 and 155.
  - `docs/features/README.md` lists 154 in M26.
  - Re-check skills.sh, Vercel's `skills` CLI and the search API; the dates go in the spec (done
    2026-11-30; decision 6 drops skills.sh).
  - *Done when:* the docs say this, and `pnpm witness:check` passes.

- [x] **2. Licences.**
  - A matcher from licence texts to SPDX ids for the licences a root can list (their texts from
    their stewards, decision 7: `pnpm data:licence-texts`), and the rules for `license:`, the files
    and disagreements.
  - *Done when:* unit tests cover each listed licence's text (with whitespace and copyright-line
    changes), a modified text (unknown), none, a disagreement, an item's own beside the repository's.

- [x] **3. The repository reader.**
  - `packages/core/src/read`: the places looked at, plugin folders, marketplace files, what can't be
    read; `native-readers.md`'s new section.
  - *Done when:* unit tests over fixture repositories (an Agent Skills repository as skills.sh lists them, with a `skills.sh.json`, a Claude Code
    plugin marketplace, a Cursor one, a repository with hooks and scripts) list the right items and
    run nothing.

- [x] **4. Settings and the table.** [risky]
  - The `item_imports` migration and the Imports settings (on, who, hosts, licences),
    audited.
  - *Done when:* db tests on the four databases cover each setting, who may import, and the audit
    events.

- [ ] **5. Fetching and importing.** [risky]
  - The fetch through 152's `GitRemote` with root's host list (decision 5), 152's URL shape checks
    and the limits, into a
    private temporary folder, removed after each run and on start; `read` repositories for private
    ones; the import action creating or updating drafts (037's and 051's services) with the licence
    file, `license` and provenance; rate limit; `item.imported`.
  - *Done when:* tests against the local git server cover a public import, a private one through a
    `read` repository, a host off the list, an internal host once listed, each limit, a refused licence, an
    update of the same draft, the folder removed after a failure and a restart, and no token in any
    stored value.

- [ ] **6. Permission notes.** [risky]
  - Root only (server check): the note's fields, the proof stored through the `StorageAdapter` with
    size and type limits, the confirmation, `item.import_permission`, the *Unlicensed — permission
    recorded* flag, `push_allowed_at` read by 153, a withdrawal.
  - *Done when:* db tests cover root importing with a note, a moderator and a user refused (server,
    not only hidden), the proof's limits, the flag on the revision, the item left out of a push until
    allowed, and a withdrawal; the proof is readable only by root and the item's moderators.

- [ ] **7. The screens.**
  - `/import` (where from, what's there with licences and what their match set aside, into,
    import), the Imports tab, the provenance line with the set-aside lines (decision 8) and the
    *Imported* flag on the review page and the item page; messages in the three languages.
  - *Done when:* component tests cover each state; an end-to-end test imports a skill from the local
    git server, submits it and sees the flag and the provenance in review; the phone sweep passes.

- [ ] **8. Documentation.** The topics, sections and helpers in the spec's Documentation section,
  in ronne-web's `feat/154-import-from-marketplaces` branch.
  *Done when:* the docs render tests pass, and every new helper's link lands on a real section.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.
