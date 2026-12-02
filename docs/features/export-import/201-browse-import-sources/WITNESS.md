# 201 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — The stored listing

Witnessed: 2026-12-02 00:21 EST, by a fresh agent (adversarial). Commit: 02aefe96 + working tree (git diff of 5 files plus the untracked 0051 migration and test, imports/models/source-listing.ts, imports/repositories/). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Migration 0051 creates `import_source_listings` (repository id primary key, `source_commit`, `read_at`, `read_by`, `items` as long text, `last_error`, `last_error_at`) and runs on SQLite, PostgreSQL, MySQL and MariaDB | no | confirmed | `0051_import_source_listings.ts:20-45`, listed in `index.ts:109`, type in `schema.ts:873`; Vitest on SQLite and `pnpm test:db:{postgres,mysql,mariadb}` on the 0051, listing and git-repositories tests → 45/45 on each; typecheck and biome clean |
| 2 | One listing per repository | no | confirmed | the 0051 test's second insert rejected, on all 4; `saveRead` twice → `all()` length 1, on all 4 |
| 3 | Save, read and replace round-trip every field on every dialect | no | confirmed | `toEqual` on the whole listing, on all 4; probe: 5,000 items with emoji, CJK, CRLF, U+2028, quotes, backslashes and SQL text, a 64-character commit, `readAt` with .123 ms → identical on all 4 |
| 4 | A failed read is kept beside the last listing and cleared by the next good read | no | partly | behaviour holds on all 4; but `last_error` is `string(64)` and `saveError(error: string)` doesn't bound it: 200 characters → stored on SQLite, `value too long` on PostgreSQL, `Data too long` on MySQL and MariaDB |
| 5 | Changing the URL, the host kind or the branch through 152's update forgets the listing | no | confirmed | `git-repositories.ts:452-459`, `kysely-git-repository-repository.ts:77` inside the service's locked transaction; tests on all 4; a case-only branch or URL change forgets it too; mutation `if (false && forgetListing)` → 3 tests fail |
| 6 | The listing is kept on a name or token change | no | confirmed | the name, token and use→both tests pass on all 4 |
| 7 | Deleting the repository deletes the listing | no | confirmed | `ON DELETE CASCADE`, checked by the 0051 test with the FK metadata, on all 4; `removeGitRepository` test → no rows left |
| 8 | A read that finishes after a move or a delete keeps nothing (the stale-write guard) | no | confirmed | `whileStill` locks the row and compares in JS; mutation moving the compare into SQL → 2 tests fail on MySQL (case variants); 15 rounds of stale saves against a branch change and 10 against a delete → 0 stale, 0 left, no deadlocks, on all 4 |
| 9 | Nothing in backup, restore, purge or erasure needs to know the new table | no | confirmed | no table list in apps/web/src or scripts names `git_repositories` or `item_imports`; erasure anonymises the `user` row (`kysely-erase-repository.ts:50`); a real delete sets `read_by` null (0051 test) |
| 10 | (Spec, Edge cases) "Root removes the Read use … the listing is gone" | no | partly | `updateGitRepository(… use: "push")` → listing kept on all 4, and back if Read is given again |

**Overall:** not met: storing, replacing, forgetting on a URL, host or branch change, the cascade and the stale-write guard hold on four dialects under races; `last_error` takes more than 64 characters only on SQLite, and a listing outlives losing the Read use.

### Re-check 1

Witnessed: 2026-12-02 00:40 EST, by the same agent (adversarial). Commit: 02aefe96 + working tree (the fixes to models/source-listing.ts, both listing repository files, the listing db test and git/services/git-repositories.ts). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | A failed read is kept beside the last listing and cleared by the next good read, the same on every dialect | no | confirmed | `SOURCE_READ_ERRORS` has 7 codes, the longest 13 characters; `saveError(error: SourceReadError)` makes a 200-character string a type error; listing test plus probe → 26/26 on each of the 4, every code round-trips; an unknown stored code reads as `null` on all 4, but untested: mutation `true \|\| SOURCE_READ_ERRORS.includes(…)` → 19/19 still pass |
| 10 | (Spec, Edge cases) "Root removes the Read use … the listing is gone" | no | partly | the edit forgets it (`after use->push listing: gone` on all 4; removing the condition fails the new test); but a read in progress writes it back: after the change to `push`, `saveRead` and `saveError` with the same URL, host kind and branch → `wrote=true errorWrote=true listing=kept` on all 4 (`whileStill` never compares `use`) |

**Overall:** not met: losing the Read use forgets the listing and `last_error` takes only short codes, but a read that finishes after the use became `push` writes the listing back.

### Re-check 2

Witnessed: 2026-12-02 00:52 EST, by the same agent (adversarial). Commit: 02aefe96 + working tree (the fixes to `whileStill` in kysely-source-listing-repository.ts and to kysely-source-listing-repository.db.test.ts). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | A failed read is kept beside the last listing and cleared by the next good read, the same on every dialect | no | confirmed | listing test plus probe → 28/28 on each of the 4; `"Imports can't fetch"` written into `last_error` → reads as `null` on all 4; mutation `lastError: true \|\| …` → "reads a failed read's code it doesn't know as none" fails |
| 10 | (Spec, Edge cases) "Root removes the Read use … the listing is gone" | no | confirmed | `whileStill` selects `use` and refuses unless `read` or `both`; on all 4: `after use->push listing: gone`, `stale save after use->push: wrote=false errorWrote=false listing=gone`; races still 0/15 stale and 0/10 left; mutation replacing the use condition with `false` → "keeps nothing read before the repository lost the Read use" fails |

**Overall:** met: losing the Read use forgets the listing and a late read can't bring it back, `last_error` holds only known codes (an unknown one reads as none), and both new tests fail without their fixes and hold on all four databases. Not a finding: a read that began with Read, finishing after root went to push and back to read on the same URL, host kind and branch, is still saved; it is that repository's real content.

## Task 2 — Reading a source

Witnessed: 2026-12-02 08:58 EST, by a fresh agent (adversarial). Commit: c2206676 + working tree (12 modified files, the untracked 0052 migration, services/sources.ts and its db test). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `sourcesPage` lists every `read` or `both` repository by name with its listing and counts; push-only ones aren't listed; counts are null before a read that worked | no | confirmed | `isSource` (`sources.ts`); mutation accepting push fails the listing test; probe: a failed first read → counts null, `lastError` refused |
| 2 | A source with no listing is read when first opened, then shown without fetching; a first read that failed isn't read again on opening | no | confirmed | probe: second open after the remote recovers → still refused, snapshots 1; the licence-list test keeps snapshots at 1 over three views |
| 3 | Refresh goes through 154's reader (own token and branch, host list, limits); a host off the list can't be refreshed, and the source says so | no | confirmed | `readSourceItems` → `listSource` → `remoteFor` → `fetchSnapshot`; test → `{kept:true, error:"hostNotListed"}`, 3 rows kept |
| 4 | Each refresh and first open spends one of the 60 looks; past them Refresh is refused and the listing still shows; no read without a look | no | confirmed | `spendLook` before every `readNow`; both rate-limit tests pass; "Not a source" and imports off refuse before a look is spent |
| 5 | One read at a time per repository; the entry is cleared after an error | no | partly | the two-at-once test passes and fails without the single flight; a thrown error clears the entry; **but** a refresh made after root changed the URL joins the read of the old URL: both get `{kept:false}`, the new URL is never read, the second caller lost a look (keyed by id only) |
| 6 | A failed refresh keeps the last listing and records why and when | no | confirmed | test → `{kept:true, error:"refused"}`, 3 rows, `lastErrorAt` a Date, cleared by the next good read |
| 7 | A read that ends after root moved the repository or took its Read use away keeps nothing | no | confirmed | test after a URL change; probe with use→push mid-read → `{kept:false}`, listing null |
| 8 | Each row's state is worked out at view time from the licence list, never stored | no | confirmed | `verdictOf` on each view; xlsx cant→can and pdf can→cant with snapshots 1; root's `noteWouldAdmit` tested |
| 9 | *Imported* and *Changed* match `item_imports` by URL (with or without `.git` or `/`), path (`#name` for an MCP server) and the source's branch; case differences don't match on MySQL | no | partly | URL spellings and case probes hold on SQLite, MySQL and PostgreSQL; **but** an import from the `main` registration records `ref` null, so it shows as imported on a `dev` registration of the same URL |
| 10 | The fingerprint covers only the item's own files; an MCP server's is its own entry | no | confirmed | sibling folder and README changes → not changed, a new file in the item's folder → changed; reordered keys and a sibling server's edit → not changed, own args → changed |
| 11 | An import shows only to its author and, once not a draft, to whoever reviews in its workspace | no | confirmed | `maySee` matches `getReview`; mutation making it always true fails the visibility test; another person's draft adds nothing to counts or gone rows |
| 12 | Every call checks imports on and *Who may import*; a refused or signed-out person gets the same answer for an existing and a missing repository | no | confirmed | `allowed()` runs before any lookup; tests for `who: moderators`, signed out and imports off; snapshots 0 |
| 13 | "Not a source" is the same for push-only, missing and malformed ids, with no look spent | no | confirmed | ids push, missing, `../etc`, empty → the same error with a constant message, snapshots 0 |
| 14 | Migration 0052 adds `item_imports.source_fingerprint`, and imports write it | no | confirmed | a probe import records 64 hex characters; the 0050 test writes the column on all 4 |
| 15 | The tests cover what *Done when* lists | no | partly | covered; **but** removing the branch check and hashing the whole `.mcp.json` both leave every test passing |
| 16 | Filters, search and paging at 50 handle edge inputs | no | confirmed | 120 items → 3 pages; page 99 → 3, -1 → 1, NaN → 1; search trimmed and case-insensitive; unknown filters → none |
| 17 | Works on SQLite, PostgreSQL, MySQL and MariaDB, and 154's git path still works | no | confirmed | 42/42 on each server, 328/328 on SQLite, the git project's import tests 20/20 |

**Overall:** not met: access checks, "Not a source", the looks, failures, the licence list at view time and fingerprints hold; a refresh after a repository change joins the old read, imports from one branch's registration show on another's, and two matching rules have no test.

### Re-check 1

Witnessed: 2026-12-02 09:03 EST, by a fresh agent (adversarial). Commit: c2206676 + working tree (the fixes to sources.ts, imports.ts and sources.db.test.ts). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | A refresh after root changed the repository's URL, host kind or branch mid-read starts a new read and keeps its listing | no | confirmed | the single flight is keyed on id, URL, host kind and branch, cleared on both outcomes; 20/20 on all 4; key back to id → the new test fails; probe with a branch change mid-read → `[{kept:false},{kept:true}]`, 3 snapshots; a delete mid-read settles; **test gap:** keying on `[id, url]` alone still passes every test |
| 9 | An import from a registered repository records the branch read, and shows only on that branch's source | no | partly | `ref` = the ref asked for, else the repository's branch; mutation back → the two-registrations test fails; `ref: "dev"` from the main registration → shows on dev only; a URL import with no ref → shows on both, as SPEC says; 154's update of the same draft unaffected, git tests 20/20; **but** `ref: "refs/heads/main"` from the main registration → `can` on the main source |
| 15a | A test fails when an import whose ref names another branch is shown | no | confirmed | removing the branch check → the two-registrations test fails |
| 15b | A test fails when the MCP fingerprint hashes the whole `.mcp.json` or ignores key order | no | confirmed | both mutations → the sibling-server test fails |

**Overall:** not met: the single flight and the test gaps are fixed on all 4, but an import from a source's own branch named `refs/heads/<branch>` doesn't show as imported there, and no test changes the branch or host kind mid-read.

### Re-check 2

Witnessed: 2026-12-02 09:07 EST, by a fresh agent (adversarial). Commit: c2206676 + working tree (`branchOf` in sources.ts, the new tests in sources.db.test.ts). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 9 | An import from a registered repository with `refs/heads/main` shows as imported on the `main` source; other branches' refs don't match | no | confirmed | probe with a `dev` registration of the same URL: `refs/heads/main`, ` refs/heads/main ` and `main` → main imported, dev can; `refs/heads/dev` and `dev` → the other way; mutation back to the plain compare → the full-ref test fails |
| 9b | A ref that doesn't name the source's branch doesn't match it | no | confirmed | `refs/tags/main`, `refs/remotes/origin/main`, `heads/main`, `refs/heads/main/`, `REFS/HEADS/main` and nested refs → can on both; **test gap:** widening `branchOf` to any `refs/<x>/` still passed 23/23 |
| 5 | Changing the URL, the branch or the host kind mid-read makes the next refresh read again, each with a test | no | confirmed | the key without the URL, the branch or the host kind each fails its own case; `[id, url]` fails two |
| 17 | The tests pass on every database | no | confirmed | 23/23 on SQLite, PostgreSQL, MySQL and MariaDB |

**Overall:** met: a full `refs/heads/<branch>` counts as that branch and nothing else does, and each part of the single-flight key has a test that fails without it. Note outside this task: 154's real git reader resolves `main` as `refs/heads/main` or `refs/tags/main`, so `/import` refuses a typed `refs/heads/main` before anything is recorded; 201's handling of a full ref only matters if 154 starts accepting one.

Test gap 9b closed by a probe re-run (2026-12-02 09:12 EST): `doesn't take an import read at %s for one from the main branch` for `refs/tags/main`, `refs/heads/dev` and `heads/main` → 26/26; the same mutation (`branchOf` stripping any `refs/<x>/`) → `refs/tags/main` fails, 25/26; file restored.

## Task 3 — The handoff to `/import`

Witnessed: 2026-12-02 09:13 EST, by a fresh agent (adversarial). Commit: f17c3007 + working tree (16 modified files and the untracked `imports/actions/sources.ts`). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A good handoff gives the ticked items at the stored listing's commit, without fetching, duplicates dropped | no | confirmed | `sources.db.test.ts` and `import.test.tsx` → 55 passed; the source moved to commit 2 still hands over commit 1 with snapshots 1; 35/35 on PostgreSQL, MySQL and MariaDB |
| 2 | A key not in the listing is left out as `missing`; nothing from the URL is trusted | no | confirmed | probe with `__proto__`, `constructor`, spaces, case, `/`, `./`, CRLF and markup → only `skill:skills/pdf` handed over; mutation reporting missing as refused fails the test |
| 3 | An item this person can't import is left out as `refused` | no | confirmed | dropping the `selectable` check fails 2 tests; the import refuses an off-list licence again anyway (`imports.ts`) |
| 4 | Root's permission-note rows are handed over only while notes are on | no | confirmed | test with notes on and off; mutation ignoring `permissionNotes` fails it; the component shows the note on the handed-over item |
| 5 | A repository the person can't see answers the same, and nothing is read | no | confirmed | push-only and missing → Not a source; a refused person → not allowed for a real and a fake id; skipping `allowed()` fails the test; odd ids (empty, spaces, case, `../x`, 10,000 characters) → Not a source; imports off → off |
| 6 | At most 500 items are handed over | no | confirmed | the test fails without the slice; React escapes every key echoed |
| 7 | A source never read is read once, as one look, under the rate limit | no | confirmed | snapshots 1, then `ImportRateLimitedError` once looks are spent; a failed first read isn't read again |
| 8 | The import reads the repository again and refuses if it moved since the listing | no | confirmed | draft made, then `ImportSourceChangedError` after the source moves |
| 9 | `/import?source=…&item=…` opens at step 3 with the repository chosen and named and the items ticked, only for who may import | no | partly | the page gates the call; the component test shows it; **but** with no listing (first read failed) the page shows only a count, no reason, name or error; and the handoff's notices stay after the person looks at another repository |
| 10 | Every key left out is shown with why | no | partly | holds with a listing; not when there's none, where every key would also read "not in the source's last listing" |
| 11 | Every new string is a message in en, pt and fr | no | confirmed | `npx vitest run src/i18n` → 422 passed; the keys and placeholders match in all three |

**Overall:** not met: the server's checks hold on all four databases and catch every mutation tried, but `/import` gives no reasons when the source couldn't be read, and the handoff's notices outlive a new look. Low: keys not in the listing are echoed verbatim (plain text), unbounded in length.

### Re-check 1

Witnessed: 2026-12-02 09:20 EST, by a fresh agent (adversarial). Commit: f17c3007 + working tree (the fixes to sources.ts, ImportFlow.tsx, the import page, author.json in three languages and their tests). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 9/10 | With no listing, each key is left out as `unread`, nothing handed over, the message naming the repository and pointing to Sources | no | partly | 36/36 on SQLite and PostgreSQL; `unread` → `missing` fails the test; the component shows the line with the name and no "From …"; **but** a key over 1,024 characters and every key past the 500th still read "not in the source's last listing" there |
| 9 | The handoff's notices go once the person looks again, and show when the page opens | no | confirmed | `import.test.tsx` 22/22; removing `setHandedOver(false)` fails the new test |
| 12 | A key over 1,024 characters is left out, cut short; one of exactly 1,024 is still checked | no | partly | probes hold; **test gap:** no limit, or `<` for `<=`, still pass 36/36; two long keys sharing 80 characters show as the same line with a duplicate React key |
| 11 | The new messages exist in en, pt and fr with the same placeholders | no | confirmed | `npx vitest run src/i18n` → 422 passed |
| 13 | A key past the 500 cap is left out with the right reason | no | not met | 500 other keys, then `skill:skills/pdf`, which is in the listing → `missing` ("not in the source's last listing"), which is false |

**Overall:** not met: the unread reason and the notices are fixed with tests, but keys left out for size or count get the wrong reason, the 1,024 boundary has no test, and cut keys can repeat as React keys.

### Re-check 2

Witnessed: 2026-12-02 09:25 EST, by a fresh agent (adversarial). Commit: f17c3007 + working tree (the `tooMany` and `tooLong` reasons, list items keyed by place, the boundary tests). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 13 | Keys past the 500 cap get `tooMany`, with its own message, even when in the listing | no | confirmed | probe: 500 keys not listed, then `pdf`, `docx`, a missing key and a repeat → the three `tooMany`, the repeat dropped; `tooMany` → `missing` fails 2 tests |
| 9/10 | With no listing, keys are `tooLong` or `tooMany` whatever the listing, the rest `unread`, never `missing` | no | confirmed | probe with every read failing → `{unread:500, tooLong:3, tooMany:3}`, preview null; each reason mutated to `missing` fails 2 tests |
| 12 | Long keys sharing 80 characters show as distinct items; cutting counts characters | no | partly | 1,100 emoji cut to 81 code points, no lone surrogate; list keyed by place, `key={entry.key}` fails the new test; **test gap:** cutting with `split("")` passes every test |
| 12b | The 1,024 boundary is pinned | no | confirmed | a listed key of 1,024 handed over, 1,025 `tooLong`; the limit at 1,023 or 1,025 fails the test |
| 14 | (new) The 1,024 limit is in characters, as SPEC says | no | not met | a listed item whose key is 583 characters, 1,143 UTF-16 units, is listed by `sourcePage` but refused by the handoff as `tooLong` (`key.length`) |
| 17 | Nothing else broke | no | confirmed | 37/37 on SQLite and each server; `import.test.tsx` and `src/i18n` 445 passed |

**Overall:** not met: the reasons, the list keys and the boundary are fixed, each pinned by a test; the limit counts UTF-16 units, so an emoji-heavy item under 1,024 characters is refused, and cutting by characters has no test.

Fix after re-check 2 (2026-12-02 09:31 EST, implementer; the owner asked for a third re-check): the limit counts characters (`[...key].length`); the test "counts a key's length in characters, and cuts it short by characters" hands over a listed key of 1,024 emoji and cuts a 1,100-emoji key to 80 characters with no lone surrogate. 38/38 on SQLite, PostgreSQL, MySQL and MariaDB; measuring with `key.length` fails it, and cutting with `split("")` fails it.

### Re-check 3

Witnessed: 2026-12-02 09:44 EST, by a fresh agent (adversarial; the owner asked for it). Commit: f17c3007 + working tree (`lengthOf` in sources.ts and its test). Machine: macOS 27.2.1, Node 26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 14 | The 1,024 limit counts characters: a listed key under 1,024 characters but over 1,024 UTF-16 units is handed over | no | confirmed | `lengthOf = [...key].length` in both filters; probe with a 583-character, 1,143-unit key → handed over, nothing left; an over-length emoji key still `tooLong`; `<=` → `<` fails both length tests |
| 12 | A test fails when a shown key is cut by UTF-16 units | no | confirmed | "counts a key's length in characters, and cuts it short by characters": `split("")` fails it, `key.length` fails it, cutting at 79 fails 2 tests |
| 17 | Nothing else broke | no | confirmed | 38/38 on SQLite, PostgreSQL, MySQL and MariaDB (the emoji key stored in the listing); `import.test.tsx` 23 passed; the earlier probes behave as before; SPEC and the `tooLong` message agree |

**Overall:** met: keys are measured and cut by characters, both pinned by tests, on all four databases. No new findings.
