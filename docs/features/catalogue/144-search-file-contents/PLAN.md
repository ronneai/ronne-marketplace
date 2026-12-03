# 144 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it, once the [state witness](../../../knowledge/state-witness.md) met
it ([WITNESS.md](./WITNESS.md)). Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, migrations, deleting data or security checks: it then needs an adversarial pass too.

## Tasks

- [x] **1. Decision.**
  - MVP.md §9.4's "Search" row covers file contents and the cap, §6 and §7 say `rmk search` and
    `search_items` show where they matched, and §15's "Search" row is current.
  - `docs/features/README.md` lists 144 in M22 with its dependencies.
  - *Done when:* the docs say this, and `pnpm witness:check` passes.

- [x] **2. The `search_texts` migration.** [risky]
  - The table as SPEC.md's Data says, with the cascade on `item_versions`.
  - *Done when:* the migration's db tests pass on SQLite and on the servers (`pnpm test:db:up`,
    then the migration files on PostgreSQL, MySQL and MariaDB), and `migrations.guard.test.ts` passes.

- [x] **3. The text step and publish.**
  - `searchText(files, maxBytes)`: UTF-8 check, NUL check, order, cap, counts.
  - `publish.ts` writes the row in the version's transaction.
  - *Done when:* unit tests cover binaries, invalid UTF-8, the order, the cap and truncation; db
    tests show a release (single and bulk, 055, 112) writes the row and a failed release writes none.

- [x] **4. The backfill.**
  - Batches of 50 from the artifacts, upserted, resumable, a revision raise per batch, `warn` for a
    missing or damaged artifact, the progress lines at `info`.
  - *Done when:* db tests cover a fresh instance, a restart mid-way, two processes at once (no
    duplicate rows, no error) and a damaged artifact.

- [x] **5. Contents in the index and the snippets.** [risky]
  - The builder joins `search_texts`; `contents` ranked below the description; snippets after the
    visibility check; `RONNE_SEARCH_CONTENTS` and `RONNE_SEARCH_CONTENTS_MAX_KIB`.
  - `GET /api/v1/items?q=` adds contents matches.
  - *Done when:* db tests cover a word only in a file, the ranking against a name match, snippets with
    the path, the setting off, and no snippet for an item the viewer can't open (142's stale-index
    cases rerun with contents).

- [x] **6. Snippets in the catalogue.**
  - One line in the grid's cards, up to three in the list's, marks as `<mark>` with the theme's
    tokens.
  - *Done when:* component tests show the path and the marked words in both layouts, and the
    catalogue e2e test finds an item by a word in its file.

- [x] **7. `rmk search` and `search_items`.**
  - "matched in" lines from `GET /api/v1/items?q=`'s `matches`, and the matches in `--json` and the
    tool's output.
  - *Done when:* CLI and MCP tests cover an answer with matches, one without (an older server), and
    the output; `pnpm release:smoke` passes after `pnpm build` and `pnpm build:server`.

- [ ] **8. The benchmark.**
  - `apps/web/scripts/search-benchmark.ts` and the `bench:search` script, reusing 079's seeding.
  - Run on SQLite and PostgreSQL at 1,000, 5,000 and 10,000 items with 2, 16 and 64 KiB of text,
    measuring the first build and an update after one release; the default cap is set from them.
  - *Done when:* the numbers are in Notes, each target is met or SPEC.md records the chosen fix, and
    the fix (if any) is built and measured again.

- [ ] **9. Documentation.**
  - `items#search`, `rmk`, `mcp`, the install guide and the Settings runbook, in three languages.
  - *Done when:* the docs render tests pass, and every changed section is reachable from `topics.ts`.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.

**Task 2, the migration (2026-12-03).** `files` is JSON (`[{ path, text }]`), not the spec's first
`path\0text` blocks: PostgreSQL's `text` refuses NUL (the witness saw `invalid byte sequence for
encoding "UTF8": 0x00`). `longText`, because 512 KiB of text escapes to over 3 MiB of JSON at
worst, past MySQL's 64 KB `text`.

**Task 3, the text step (2026-12-03).** The text comes from the archive just packed, read back with
`unpackItem` before the release's transaction, not from the revision's files: the packer adds
`version:` to `ronne.yaml` and leaves `.ronne/` out, and the backfill reads the artifact, so both
give a version the same row. "The body file" is `bodyPathOf` (044's main file), moved from the item
page's model to `domains/items/models/body-path.ts` so the server can use it. The cap counts UTF-8
bytes, cuts on a character, and a file filling it exactly isn't truncated. The settings are in
`config.ts` (`searchContents`, `searchContentsMaxKib`) and read once per process
(`search/actions/contents-settings.ts`). The publish and bulk-release db tests pass on SQLite,
PostgreSQL, MySQL and MariaDB.

**Task 4, the backfill (2026-12-03).** `search/services/search-text-backfill.ts`, started from
`instrumentation.ts` after the index's first build, once per database a process serves. It always
takes the versions still without a row, so a restart resumes and two processes at once only write
some rows twice (an upsert of the same text; the batch's transaction is retried on a deadlock). A
missing or damaged package gets an empty row, so it isn't tried at every start. Five events:
`search.backfill_started`, `_progress`, `_finished` (`info`), `_unreadable` (`warn`, the version's
id only) and `_failed` (`error`). The db tests pass on SQLite, PostgreSQL, MySQL and MariaDB.

**Task 5, contents and snippets (2026-12-03).** `contents` is a fifth MiniSearch field (boost 0.5,
and its own last tier, so a file match ranks below any other). `listedPage` reads only whether the
version has a row (its time, in the fingerprint); the text is read for the documents being put, cut
to today's cap. Each hit carries the words it matched in `contents`; snippets are made for the page
shown only, from the listed version's row read again through the viewer
(`SearchViewRepository.listedTexts`), plain text with `marks` offsets (Decision 6). Words split on
any white space and punctuation, in the index and the snippets alike (the witness found tabs
weren't). The API's `contents` entry is an object; the other matches stay field names.

**Task 6, snippets in the catalogue (2026-12-03).** `ItemCard` takes the page's snippet: "In
`SKILL.md`:" then the text, its words in `<mark>` on the teal tint (`bg-tint`), one line in the
grid, up to three in the list. The text is rendered as text, never as markup; a mark out of order
is skipped. The e2e test finds the seeded skill by a word only in its `SKILL.md`: the seed writes
no row, so it also shows the backfill at the server's start.

**Task 7, `rmk search` and `search_items` (2026-12-03).** One helper, `matchedInLines` in
`registry-commands.ts` (exported from `@ronneai/rmk/lib`), gives both the `  matched in <path>:
<snippet>` lines; it reads only a well-formed `contents` entry, so an older server's answer (no
`matches`) or an entry it doesn't know prints what it always did. `--json` and the tool's data
already passed the items through, `matches` included. The tool's description now says it searches
the files' text. `pnpm release:smoke` passes after `pnpm build` and `pnpm build:server`.
