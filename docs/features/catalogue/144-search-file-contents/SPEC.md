# 144 — File contents in search, at scale

> Milestone: M22 · Depends on: 142, 044, 015, 022, 027 · Design: [MVP §9.4](../../../MVP/MVP.md#94-database) ("Search"), [MVP §6](../../../MVP/MVP.md#6-cli--rmk), [MVP §7](../../../MVP/MVP.md#7-registry-mcp-server), [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Search") · Contracts: `GET /api/v1/items?q=` (142) gains file matches; `rmk search` and the MCP `search_items` show them

## Goal

"Search any content of any item" (owner, 2026-10-29) means the files too: the words inside a
`SKILL.md`, an agent's prompt, a rule, a command or an MCP server's config. This feature adds the
listed version's text files to 142's index, shows where in a file a word was found, gives `rmk
search` and the MCP server the same search, and measures it all at 1,000–10,000 items the way 079
measured the feeds, so its limits are numbers rather than guesses.

## Scope

**In:**
- **Text kept for search, in the database.** When a version is published (015, `publish.ts`), in
  the same transaction, Ronne writes its text files into `search_texts`: one row per version, the
  files' paths and text, at most 512 KiB of text in all (the most the cap can be, below). The index is built from these
  rows, never from the artifacts, so building or updating costs a database read on every replica and works the
  same with S3 storage (110).
- **Which files:** valid UTF-8 without NUL bytes, in path order, `ronne.yaml` and the body file
  first; binaries and files past the cap are skipped and the row says how many were left out.
- **Backfill:** versions published before this feature get their row from their artifact (044's
  `artifactFiles`, checked against its sha256), in batches of 50 in the background after start;
  any process may do it, as rows are upserted (`db/upsert.ts`) and a version already done is
  skipped. A missing or damaged artifact gets an empty row and a `warn` line. Its progress is in
  the log only (owner, 2026-12-02): an `info` line when it starts with the count left, one every
  20 batches with the count done, and one when it ends; an `error` line if a batch can't be
  written, after which it stops and goes on at the next start.
- **The index:** each item's listed version adds a `contents` field, ranked below the description
  (142's order).
- **Snippets:** a result that matched in a file shows the file's path and up to 160 characters around
  the first match, with the matched words marked, in the catalogue's cards (one line in the grid,
  up to three in the list). Snippets are made after 142's visibility check, from the version's row,
  for the page shown only, its items' rows read again through the viewer.
- **`GET /api/v1/items?q=`** adds `contents` matches: `{ field: "contents", path, snippet, marks }`,
  `marks` the matched words' `[start, end)` offsets in `snippet`; the other matches stay field
  names. A file match whose text no longer has the words (the index a step behind) is left out.
- **`rmk search` and MCP `search_items` show them** (MVP §6, §7): same arguments as now; each result
  says where it matched (`matched in SKILL.md`), and `--json` and the tool's output carry the
  matches. An older server answers without `matches`, and `rmk` prints what it does today.
- **Settings for the operator:** `RONNE_SEARCH_CONTENTS` (`on` by default, `off` to index metadata
  only) and `RONNE_SEARCH_CONTENTS_MAX_KIB` (8, from 8 to 512), for servers with memory to spare;
  read at start, listed in the install guide. Rows keep up to 512 KiB, and the cap applies when
  the index reads them, so raising or lowering it works for every version at the next start.
- **The benchmark:** `pnpm --filter @ronneai/web bench:search [--items 1000,5000,10000]
  [--db sqlite|postgres|mysql] [--contents-kib 2,16,64]` (`apps/web/scripts/search-benchmark.ts`,
  079's throwaway database and seeding). It prints, per size: the first build time, an update after one release, heap after
  build, the median and 95th-percentile query time for one-word, three-word, prefix and typo
  queries, with a 1- and a 50-workspace viewer.
- **Targets the numbers are judged against** (at 10,000 items with 16 KiB of text each, on the CI
  runner): a query's 95th percentile under 50 ms, the first build under 10 s, an update after one
  release under 1 s, the index under 512 MiB of heap. The default cap is then set from the numbers
  (64 KiB until then); if a target is still missed, the fix (a lower cap, contents off by default)
  is chosen with the numbers and recorded here before release.
- **What the benchmark found, and the fix chosen** (owner, 2026-12-03; the numbers are in
  PLAN.md's Notes): at 10,000 items, 16 KiB each held 737 MiB and took 31–38 s to build, and
  64 KiB 2.3 GiB and over two minutes; queries (under 22 ms at the 95th percentile) and updates
  (under 0.2 s) met their targets at every size. The default cap is **8 KiB**: about 410 MiB at
  10,000 items, so the memory target is met; the first build takes 16–19 s, past the 10 s target,
  accepted, as search answers as before 142 until it ends. Measured on the owner's machine, not
  the CI runner, with made-up text richer in distinct words than real prose.

**Out** (and where it goes instead):
- **Older versions' contents:** only the listed version is searched; the item page's Files viewer
  (044) reads any version.
- **Drafts and submissions:** as 142, not indexed.
- **Code-aware search** (symbols, regular expressions): later, if asked.
- **Binary files and archives inside items:** skipped.

## Behaviour

- **At publish:** `publish.ts` passes the files it just packed, read back from the archive (the
  manifest with its version, no `.ronne/` files: what the backfill reads from an artifact), to
  `searchText(files, bodyPath, maxBytes)` in the search domain, before the release's transaction,
  and inserts the row with the version in it.
  A failure to build the row fails the release, as any other insert would; the text step can't
  throw on content (a file that can't be decoded is skipped).
- **Building and updating (142):** the first build joins `search_texts` on the listed version; an
  update reads `search_texts` only for the items it re-indexes. A version without a row (the
  backfill hasn't reached it) is indexed without contents until it has one: whether it has one is
  part of the item's fingerprint, and the backfill's batch raises the catalogue revision, so the
  next update picks those items up.
- **Matching:** words in `contents` are matched as in other fields (prefix on the last word, one
  typo from five letters). A query that matches the name and a file shows the name match first and
  the file's snippet under it. A match only in files ranks below any match in another field, as
  142's fields rank among themselves.
- **`rmk search`** prints, under each item's line, `  matched in <path>: …<snippet>…` for contents
  matches (plain text, the marks dropped); nothing changes for name or description matches.

## Edge cases

- **An item whose text is mostly one huge file:** the cap cuts it; the row counts it as truncated,
  and words past the cap aren't found (documented).
- **A version yanked and the listed version changed:** the next update indexes the new listed
  version's row.
- **`RONNE_SEARCH_CONTENTS=off`:** rows are still written (so turning it on needs no backfill),
  only the index leaves them out.
- **A file that looks like a secret** (a `.env` someone published): it's published content anyone
  who sees the item can already read in the Files viewer; search shows no more than that. The scan
  (135, 137) is what flags it.
- **Backfill on a large instance:** batches yield between each other (no long transaction), and a
  restart resumes where it stopped (versions without a row).
- **Restore (099):** `search_texts` is in the dump like any table; restored rows are used as they
  are.
- **Erase a user (103):** nothing personal is in `search_texts` beyond what the published files say,
  which 103 doesn't change.

## Data

- **Migration:** `search_texts` (`version_id` primary key and foreign key to `item_versions` with
  cascade, `files` (a large text column on every dialect, `longText` in `column-types.ts`),
  `files_indexed`, `files_skipped`, `truncated` (boolean), `created_at`). One migration, all three
  dialects.
- `files` is JSON, a list of `{ path, text }`, so snippets can name the file (not `path\0text`
  blocks: PostgreSQL's `text` refuses NUL; Claude, 2026-12-03).

## Documentation

- **Items › Searching** (`items#search`): file contents are searched for the listed version, up to
  the cap; snippets; what isn't found.
- **`rmk`** (`rmk#search`, or the topic's search section): "matched in", and older servers.
- **MCP** (`mcp`): `search_items` returns where it matched.
- **Install guide** and the **Settings** runbook: `RONNE_SEARCH_CONTENTS` and
  `RONNE_SEARCH_CONTENTS_MAX_KIB`, with the benchmark's memory numbers.
- Helpers: none new (142's helper beside the catalogue's search box points at `items#search`).

## Acceptance criteria

- [x] A word that appears only in an item's file finds the item, with the file's path and a snippet,
  in the catalogue, in `GET /api/v1/items?q=`, in `rmk search` and in `search_items`.
- [x] Every newly published version gets its `search_texts` row in the release's transaction;
  existing versions get theirs from the backfill, which resumes after a restart and is safe on
  several processes at once.
- [x] Binary files and text past the cap are left out and counted.
- [x] Contents never show for an item the reader can't open (142's tests extended to snippets).
- [x] `rmk search` and the MCP server work against a server with and without `matches`.
- [x] The benchmark runs on SQLite and PostgreSQL at 1,000, 5,000 and 10,000 items; its numbers are
  in PLAN.md's Notes, and the targets are met or the chosen fix is recorded in this spec.
- [x] `RONNE_SEARCH_CONTENTS` and `RONNE_SEARCH_CONTENTS_MAX_KIB` work as described.
- [x] The migration runs on SQLite, PostgreSQL 15, MySQL 8.4 and MariaDB 10.11.
- [x] The Documentation listed above says what the feature does.

## Decisions

1. **Text stored in the database at publish, not read from artifacts at rebuild** (Claude): 10,000
   artifacts unpacked on every revision change and on every replica would be slow and would hit
   storage; one row per version is a cheap read and survives S3 (110).
2. **Only the listed version** (Claude): it's what the catalogue shows and what `rmk install`
   gets by default; indexing every version multiplies memory for results people rarely want.
3. **A cap per version, settable by the operator** (Claude): the index lives in memory on every
   process, so its size must be bounded. 8 KiB by default since the benchmark (owner,
   2026-12-03): it covers most skills and agents whole (every example in `examples/items/` is
   under 2 KiB); rows keep up to 512 KiB, so an operator with memory to spare raises it for every
   version at once.
4. **`rmk` and MCP show where they matched** (Claude; the endpoint is 142's Decision 7): AI tools
   searching for an item gain the most from contents; `matches` is an addition, so a new `rmk`
   works against an instance not yet upgraded with no fallback.

5. **The backfill's progress in the log, not in Admin** (owner, 2026-12-02): it runs once per
   instance and resumes on its own; search works meanwhile, with contents arriving as it goes.

6. **Marks as offsets, not markup** (Claude, 2026-12-03): the snippet is plain text with the
   marked words' offsets beside it, so the catalogue marks them without parsing anything a file
   holds (no HTML from a published file reaches a page) and `rmk` drops them by ignoring `marks`.

## Open questions

None.
