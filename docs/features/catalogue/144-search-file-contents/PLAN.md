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

- [x] **8. The benchmark.**
  - `apps/web/scripts/search-benchmark.ts` and the `bench:search` script, reusing 079's seeding.
  - Run on SQLite and PostgreSQL at 1,000, 5,000 and 10,000 items with 2, 16 and 64 KiB of text,
    measuring the first build and an update after one release; the default cap is set from them.
  - *Done when:* the numbers are in Notes, each target is met or SPEC.md records the chosen fix, and
    the fix (if any) is built and measured again.

- [x] **9. Documentation.**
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

**Task 8, the benchmark (2026-12-03).** `pnpm --filter @ronneai/web bench:search` on the owner's
Mac (Node 26.13.1, a shared machine; load average 5–20 during the runs), SQLite and PostgreSQL 15.
The text is made up: words drawn from 30,000, skewed so a few are common, which gives more
distinct words per item than real prose, so these numbers are on the heavy side. Build is the
first build; update is after one release; heap is what the built index holds; queries are p50/p95
in ms for a viewer allowed one workspace (50 workspaces: at most 1 ms more); snippets are one
page of 24.

| Database | Items | KiB | Build (s) | Update (ms) | Heap (MiB) | One word | Three words | Prefix | Typo | Snippets (ms) |
|---|---|---|---|---|---|---|---|---|---|---|
| SQLite | 1,000 | 2 | 0.4 | 6 | 26 | 0.2/0.3 | 0.3/0.4 | 0.1/0.1 | 0.2/0.2 | 1.5 |
| SQLite | 1,000 | 8 | 1.6 | 8 | 52 | 0.5/0.8 | 0.5/0.8 | 0.3/0.4 | 0.5/0.8 | 3.7 |
| SQLite | 1,000 | 16 | 2.9 | 10 | 85 | 0.8/1.0 | 0.8/1.1 | 0.4/0.5 | 0.7/1.1 | 8.4 |
| SQLite | 1,000 | 64 | 11.6 | 23 | 234 | 1.0/1.4 | 1.5/1.9 | 0.8/1.0 | 0.9/1.1 | 24.6 |
| SQLite | 5,000 | 2 | 2.3 | 26 | 76 | 0.8/1.2 | 0.8/1.4 | 0.4/0.7 | 0.9/1.5 | 1.3 |
| SQLite | 5,000 | 8 | 9.4 | 29 | 210 | 2.4/4.0 | 2.5/3.0 | 1.6/2.2 | 3.0/5.7 | 3.8 |
| SQLite | 5,000 | 16 | 18.7 | 32 | 376 | 4.2/5.6 | 5.1/6.1 | 3.1/4.0 | 4.5/5.4 | 7.8 |
| SQLite | 5,000 | 64 | 61.5 | 67 | 1,171 | 5.3/7.1 | 9.5/11.3 | 4.6/6.3 | 4.8/6.3 | 22.6 |
| SQLite | 10,000 | 2 | 4.9 | 45 | 137 | 1.6/2.3 | 1.6/2.1 | 0.9/1.3 | 1.9/2.4 | 1.5 |
| SQLite | 10,000 | 8 | 19.2 | 49 | 407 | 4.8/6.4 | 5.3/6.9 | 3.2/4.1 | 6.3/7.0 | 3.6 |
| SQLite | 10,000 | 16 | 38.4 | 56 | 737 | 9.2/11.6 | 11.7/13.2 | 7.2/8.3 | 10.8/13.7 | 8.2 |
| SQLite | 10,000 | 64 | 135.3 | 102 | 2,326 | 14.3/17.8 | 19.2/20.5 | 12.4/13.5 | 13.1/15.5 | 25.5 |
| PostgreSQL | 1,000 | 2 | 0.4 | 20 | 27 | 0.8/1.1 | 0.9/1.1 | 0.6/0.8 | 0.9/1.1 | 2.8 |
| PostgreSQL | 1,000 | 8 | 1.5 | 25 | 53 | 1.6/2.5 | 1.0/1.4 | 0.8/0.9 | 1.0/1.3 | 6.0 |
| PostgreSQL | 1,000 | 16 | 3.2 | 23 | 85 | 1.6/1.9 | 1.6/1.7 | 1.1/1.2 | 1.5/1.6 | 9.7 |
| PostgreSQL | 1,000 | 64 | 10.6 | 32 | 237 | 1.7/2.2 | 2.2/2.6 | 1.4/1.8 | 1.6/1.9 | 29.5 |
| PostgreSQL | 5,000 | 2 | 2.0 | 77 | 76 | 1.4/2.2 | 1.3/1.6 | 0.9/1.1 | 1.3/1.5 | 2.6 |
| PostgreSQL | 5,000 | 8 | 7.9 | 83 | 210 | 2.8/3.5 | 2.8/3.1 | 2.0/2.2 | 3.3/3.6 | 6.4 |
| PostgreSQL | 5,000 | 16 | 15.3 | 82 | 376 | 4.4/6.2 | 5.3/5.5 | 3.4/3.7 | 5.0/5.7 | 8.8 |
| PostgreSQL | 5,000 | 64 | 58.5 | 92 | 1,172 | 5.9/8.1 | 8.4/9.3 | 5.6/6.0 | 5.8/7.1 | 32.0 |
| PostgreSQL | 10,000 | 2 | 4.1 | 147 | 138 | 2.5/3.2 | 2.0/2.9 | 1.4/1.6 | 2.6/3.0 | 2.0 |
| PostgreSQL | 10,000 | 8 | 16.0 | 162 | 407 | 5.0/6.4 | 5.2/5.5 | 3.7/3.9 | 6.0/8.3 | 5.1 |
| PostgreSQL | 10,000 | 16 | 31.1 | 143 | 737 | 9.6/12.9 | 10.0/12.0 | 6.7/8.2 | 9.9/11.8 | 9.5 |
| PostgreSQL | 10,000 | 64 | 120.1 | 172 | 2,326 | 12.8/16.1 | 17.4/20.0 | 11.7/14.0 | 12.5/14.3 | 29.8 |

Against the targets (10,000 items, 16 KiB): queries and updates met them; the build (31–38 s) and
the heap (737 MiB) didn't. A profile of the build put its time in MiniSearch itself (its word tree,
`createPath`, and the field callbacks); skipping Unicode normalisation for ASCII words in
`foldTerm` took about 10% off (18.7 s to 16.8 s at 5,000 × 16 KiB) and is kept. The fix chosen
(owner): the default cap is 8 KiB, measured again above (407 MiB, 16–19 s). Rows now keep up to
512 KiB and the cap applies when the index reads them, so raising it later reaches every version.
Heap grows about 25–46 MiB per KiB of cap per 10,000 items, which the install guide gives the
operator.

**Task 9, Documentation (2026-12-03).** ronne-web branch `docs/144-search-file-contents`: Items ›
Searching gains "In an item's files" (`items#search-files`), files in Best match's order, and the
API's `contents` match, `rmk search`'s "matched in" line and older servers under "In rmk and the
API"; MCP's `search_items` row says it searches files and says where it matched; all in English,
Portuguese and French. The rmk topic has no search section, so its line is in Items › Searching,
as the spec allows. The install guide (`docs/runbooks/install.md`) lists both settings with the
benchmark's memory numbers. `compose.yaml` didn't pass either setting to the server, so a Docker
install couldn't set them: it does now, and `.env.example` describes them.
