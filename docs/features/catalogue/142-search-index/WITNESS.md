# 142 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 3 — Revision coverage

Witnessed: 2026-12-02 16:31 EST, by a fresh agent (adversarial). Commit: 0ebd0c8. Machine: macOS (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Every write in apps/web (src, scripts) that changes an indexed field raises the catalogue revision in its function | no | confirmed | A `grep` for Kysely writes over src and scripts (tests and migrations left out), plus a dump of the guard's own attribution → 25 writes to items, item_versions, item_aliases, scopes and workspaces. Those changing searched fields all bump: `updateDescription`, `insertVersion`, `setDeprecated`, `setYanked`, `applyItemMove`, `applyMove`, `rename`, `setVisibility`. The `dist_tags` writes in `setTag` and `removeTag` bump too (`kysely-item-repository.ts:325,406`). Raw `sql` writes: only `backup/restore.ts:211`, with the server stopped (`catalogue_revision` restored with it). The dynamic-table writes (`upsert.ts`, `retention-purge.ts:512`, `restore.ts`) never get an indexed table. `packages/*` writes no database |
| 2 | The bumps are in the write's transaction | no | confirmed | `versions.ts:48` runs every tag, deprecate and yank action in `items.transaction`. `publish.ts:375` runs insertItem, insertVersion, updateDescription and setTag in one transaction. `deleteWorkspace` and erase run in `repo.transaction`. "isn't raised by a change that rolls back" passes |
| 3 | There is no scope rename and no item rename or type change outside moves | no | confirmed | `scopes` is written only by insert, updateDescription, `applyMove` (name and workspace) and the erase and test seeds. `items` is written only by insertItem, updateDescription, refreshListing, countDownload and applyItemMove (`scope_id`) |
| 4 | Cascades and deletes can't silently remove or re-own indexed rows | no | confirmed | `items.scope_id`, `scopes.workspace_id` and `workspaces.owner_id` are ON DELETE RESTRICT (`0007_items.ts`, `0019_workspaces.ts`, `0023_personal_workspaces.ts:46,70,76`). No `deleteFrom("items"\|"item_versions")` exists. Erase checks `holdsRecord` before `deleteEmptyWorkspace` (`erase-user.ts:184-195`), otherwise renames through `renameLockedWorkspace` and `repo.rename`, which bumps |
| 5 | Each allowlist reason is true | no | confirmed | refreshListing is called only at `kysely-item-repository.ts:300,324,405,432`, all bumping. insertItem only at `publish.ts:452`, followed by insertVersion in the same transaction. setAliases only at `workspaces.ts:224`, `item-moves.ts:248` and `scope-moves.ts:459`, each beside a bumping rename or move. `deleteWorkspace` refuses when `scopes > 0` (`workspaces.ts:436`). `markReviewed` follows applyMove (`scope-moves.ts:466`), and no feed reads `reviewed` or `download_count`. deleteWaiting can only delete a workspace with no scopes or items (RESTRICT) |
| 6 | A db test per bumping write shows the revision raised, and each fails without the bump | no | confirmed | `catalogue-revision.db.test.ts:56` (release, tag, tag removed, deprecate, undeprecate, yank, unyank, description), `rename.db.test.ts:218`, `visibility.db.test.ts:125`, `scope-move-requests.db.test.ts:170`, `item-move-requests.db.test.ts:222`. Dropping the bump from removeTag, applyItemMove, applyMove and rename in a scratch copy made each of those files report `1 failed`. Remark: erasing a person renames their personal workspace through the same `rename` write, with no revision test of its own |
| 7 | The revision, workspace action and feed tests pass | no | confirmed | `npx vitest run --project db` on catalogue-revision, visibility, rename, scope-move-requests, item-move-requests and feeds → 6 files, 113 passed, 1 skipped; unit run on feeds and the guard → 4 files, 46 passed |
| 8 | The guard runs and fails when a bump is dropped from a tracked write | no | confirmed | The guard → 4 passed; probe M1 (bump dropped from setVisibility) → the guard fails |
| 9 | The guard catches every write to a searched field that doesn't raise the revision | no | partly | `probe-guard.sh` → the guard missed M2 (a table alias), M3 (a non-async method after `rename`, counted as rename's), M4 (raw `sql` update), M5 (a comment naming the bump), M6 and M7 (the bump dropped from removeTag or setTag: `dist_tags` not in TABLES), M8 (a write through `upsert`) and M9 (a new `refreshListing` caller without a bump). Today's code has none of these (row 1), and the db tests of row 6 still catch M6 and M7 |

**Overall:** not met.

### Re-check after the guard's fix

Witnessed: 2026-12-02 16:52 EST, by a probe re-run. Commit: c6c98f5. Machine: macOS (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 9 | The guard catches every write to a searched field that doesn't raise the revision | no | confirmed | The fixed guard copied into the witness's scratch repository, then `bash probe-guard.sh <copy>` → M0 (unmutated) passes; M1 to M9 each make the guard fail. The guard now reads `dist_tags`, table aliases, `upsert(…, "<table>")`, raw `update`/`insert into`/`delete from` on these tables and every `refreshListing(` call as writes, starts a function at `name: (` and `const name = (` as well as the async forms, and strips comments before looking for a bump. `npx vitest run src/server/db/catalogue-revision.guard.test.ts` → 6 passed, with a self-test per form and one that 100,000 repetitions of `/*`, `://` and `upsert(` stay under a second (the first version of the comment stripper took 15.7 s on `/*`, now a loop that searches each marker again only once passed) |

**Overall:** met.

