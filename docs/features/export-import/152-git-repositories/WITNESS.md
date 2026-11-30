# 152 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — Decision

Witnessed: 2026-11-30 16:54 EST, by a fresh agent (blind). Commit: 168ee81a + working-tree diff (read from the working tree; git was blocked in the witness's shell). Machine: macOS (Darwin 27.2.0), Node v24.0.0 (the checks are plain Node scripts).

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | MVP.md §15's "Git export" row points at 152 and 153 | no | confirmed | `grep -n "Git export" docs/MVP/MVP.md` → line 1044, inside `## 15. Decision log` (line 957): "…planned, [152](…), [153](…), building on 078's feeds and `rmk feed build`" |
| 2 | §3.3 says the instance can push the git mirror itself (153) | no | confirmed | `sed -n 262,278p docs/MVP/MVP.md` → lines 272–274, under `#### Native plugin feeds (M11)` in `### 3.3 Platform renderers`: "The instance can also push that tree itself, on every catalogue change, to a git repository root links in Admin › Settings with an encrypted token ([152], [153], planned)" |
| 3 | §3.3 keeps `rmk feed build` (078) for mirrors built outside the instance | no | confirmed | MVP.md:275 → "`rmk feed build` stays for a mirror built outside the instance."; 078 linked in the bullet above (lines 270–271) |
| 4 | `docs/features/README.md` lists 152 in M25 | no | confirmed | `grep -n 152 docs/features/README.md` → line 283: "Git repositories and their credentials \| export-import \| M25 \| specified"; M25-git-export.md:9 the same |
| 5 | The new links resolve | no | confirmed | both linked SPEC.md files exist; `pnpm docs:check` → exit 0, no errors |
| 6 | `pnpm witness:check` passes | no | confirmed | `pnpm witness:check` → exit 0, no errors |

**Overall:** met: §15 and §3.3 link 152 and 153, §3.3 says the instance can push the mirror itself and keeps `rmk feed build` for mirrors built outside it, the index lists 152 in M25, and both checks pass.
