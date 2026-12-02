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
