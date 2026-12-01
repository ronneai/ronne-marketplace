# The state witness

Before a `[risky]` feature task is ticked, an agent that didn't do the work tries to break it
against the real state: the files, and commands it runs itself (owner, 2026-10-04, from feature
082; narrowed to risky tasks on 2026-12-01, below). Its record goes in the feature's `WITNESS.md`,
in the same commit as the task. A risky task is ticked only when its latest adversarial pass is met
with every claim confirmed. Other tasks are ticked on their *Done when*, the tests, CI and the
owner's review, with no pass. `pnpm witness:check` enforces the record (below); the pre-commit hook
runs it on every commit, documentation only included, and so does CI.

The agent is [`.claude/agents/state-witness.md`](../../.claude/agents/state-witness.md), so every
pass gets the same instructions, whoever starts it.

Where things are (199): a feature's folder is `docs/features/<domain>/NNN-slug/`, its domain given
by [`docs/features/domains.json`](../features/domains.json), and it has a row in the
[index](../features/README.md) and one in its milestone's file in
[`docs/features/milestones/`](../features/milestones/README.md). The witness reads the task's
feature `SPEC.md` and `PLAN.md`, and its `WITNESS.md` only for the task's earlier passes; it
doesn't need the whole index. Ticking the last task of a feature also sets its status in both rows.

## Only risky tasks, one adversarial pass (owner, 2026-12-01)

A review of every record up to then (1,893 passes, 15,866 claims; roughly 400–500 agent-hours at
the budgets below) kept the witness but cut what it costs:

- **The value is in the adversarial passes on risky work.** A first adversarial pass found a
  problem in 17% of its claims, a first blind pass in 10%. The findings that would have shipped were
  security bugs on risky tasks: a scan gate bypassed through a personal workspace, a SCIM race that
  adopted and disabled a root, credentials reaching uploaded items, a rate limit beaten at the
  window's edge, a 24-hour session that lasted 720.
- **Re-checks were 45% of the passes** and found less (8% blind, 15% adversarial).
- **About a fifth of the findings were wording, translations or docs** (a bullet only in English, a
  missing `font-mono`), which a test or a lint finds for nothing once written.

So, from 2026-12-01:

1. A task that isn't `[risky]` gets no pass. `pnpm witness:check` lets it be ticked without one.
   The owner can still ask for a pass on any task (a blind one, `model: sonnet`).
2. A `[risky]` task gets **one adversarial pass**, no blind pass first.
3. After a fix, rerun the witness's probes. A finding about a test, wording, docs or the UI closes
   on that: a **probe re-run** record (below), written by the implementer. Only a security or
   correctness finding gets an agent re-check, scoped to its rows, on `model: sonnet` unless the
   fix changed how the code works.
4. A finding that a script could have caught becomes a test, a lint rule or a `docs:check` rule in
   the same change, where it's cheap enough, so it isn't paid for again.

Records made before keep their blind passes; the checker still reads them (a latest blind pass that
isn't met still fails).

## Why it works this way

Changed on 2026-10-06 after a review of the STATEWITNESS paper (Chen et al., *Decoding Hidden
Deception in Reasoning LLMs*, [arXiv:2606.17478](https://arxiv.org/abs/2606.17478)) and of the
first 55 passes (082–097: 376 claims, 24 partly, 5 not met, 11 re-checks after fixes). The paper
reads a model's activations, which we can't, but four of its findings carry over:

- **The implementer's story anchors the checker.** A monitor reading the model's reasoning did no
  better than one reading only the answer (0.809 → 0.789 AUROC on one model). So the witness
  starts **blind**: the task's *Done when*, the spec lines and where to look, never the notes. Only
  after its own verdicts does it read the notes and mark which claims they made.
- **"Said it was done" is its own failure.** The paper's reports separate "not done, claimed done"
  from "not done, reported". The *In the notes?* column does that: a `partly` or `not met` with
  `yes` is a claim the implementer got wrong.
- **Two different checkers miss less than one.** Combining two monitors that fail differently, and
  failing on either, raised recall at 1% false positives from 0.430 to 0.562. A task marked
  `[risky]` gets a second, **adversarial** pass, told only to break the claims. (Since 2026-12-01
  the adversarial pass is the only one: the second checker cost more than it added, above.)
- **A checker can sound sure on weak evidence.** Every claim needs evidence (a command and what it
  showed, or `file:line`), and every pass names the commit it checked, so it can be repeated.
  Once a milestone, a planted bug tests the witness itself (below).

## Running a pass

Only for a `[risky]` task, or one the owner asks to have checked.

1. Finish the task's work, with the checks green. Commit nothing yet.
2. Start the `state-witness` agent with `mode: adversarial` and: the feature and task number, the task's *Done when*, the
   spec lines it covers, where to look, and the commit or working tree to check
   (`git rev-parse --short HEAD`; uncommitted work counts as that commit plus the diff).
   **Don't** pass PLAN.md's notes, the conversation or your summary of the work.
3. It answers with a pass in the format below. Paste it into `WITNESS.md`. Then give it the notes'
   claims for the task, and it fills *In the notes?*.
4. Fix what it found and **rerun the witness's own probes** (it leaves them in the scratchpad) to
   see the fix hold. Then, under `### Re-check …` in the same task:
   - **Findings about a test, wording, docs or the UI:** write a probe re-run yourself, a pass whose
     line says `by a probe re-run` (no agent), with a row per finding: the probe you reran and what
     it showed. It counts as the kind of the pass above it.
   - **Security or correctness findings:** start a re-check pass, covering only those rows and the
     claims the diff touches; say which in the request, with the diff. Pass `model: sonnet` unless
     the fix changed how the code works.
   The checker reads the latest pass.
5. Tick the task when the latest adversarial pass is met with every claim confirmed. Anything it
   couldn't check here (Windows, GitHub, a release) is `can't check here`, and the task stays
   unticked until a later pass confirms it.

**Keeping passes short** (owner, 2026-10-16, after an adversarial re-check of one row took 48
minutes, sweeping a clock jump through 360 points with a fresh test run each). The aim is the same
findings in less time:

- **Budgets.** An adversarial pass about 25 minutes, a re-check about 10 (a blind pass, when the
  owner asks for one, about 15). The request says the budget. What's left unchecked when it runs out is
  `can't check here` with what remains, never silently skipped; the witness may run over only to
  follow a live lead to a bug.
- **Only the tests that matter.** The task's own test files, on SQLite and on the database servers
  when it touches database code. The full web suite and the end-to-end run already happen on every
  commit (the pre-commit hook) and in CI: a witness reruns them only when the task changes shared
  code (a shared component, the logger, the database layer, the auth setup).
- **Sample, don't sweep.** Each claim still gets a real attempt to break it, and a mutation that
  shows its test fails without the fix. A sweep (a clock jump, a range of inputs, many concurrent
  calls) samples the range or bisects towards a failure instead of trying every point.
- **Reuse.** A re-check reuses the scratch copy, the probes and the harnesses of the pass before
  (copying over only the changed files) instead of building them again.
- **Severity.** Security and correctness findings get a full adversarial re-check of their rows. A
  finding about a test (a flake, a missing mutation) or about wording gets a short, scoped one.
- **Two re-checks, then the owner.** If a risky task's adversarial pass is still not met after two
  re-checks, the owner decides: another round, or the remaining finding moves to a follow-up task or
  issue (with its own *Done when*), so this task's claims can be met.

**Two witnesses at once share the scratchpad** (106, 2026-10-16): a blind and an adversarial pass
run side by side, and both once backed files up to `scratchpad/bak`; one's restore failed, and its
mutations sat in the repository while the other ran. Each pass keeps its backups and probes in a
folder named for itself (`scratchpad/<feature>-t<task>-<blind|adv>/`), checks after every restore
that the file is byte-identical to its backup (`cmp`), and checks untracked files too
(`git status`, not only `git diff`). A pass whose runs overlapped another's mutation reruns them.
Separate folders aren't enough when both mutate the same repository file at the same time (it
happened again an hour later): **mutations go in a scratch copy of the repository** (rsync without
`.git` and `node_modules`, with the `node_modules` folders symlinked), never in the repository
itself, so a pass running alongside always reads the real code. In the copy, `pnpm test:db:*` and
`pnpm exec` refuse to run (pnpm tries to install into the symlinked `node_modules`,
`ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH`); run Vitest directly from the copy's `apps/web`:
`TEST_DATABASE_URL=<url from scripts/test-db.mjs> node <repo>/node_modules/vitest/vitest.mjs run
--project db <path>`.

**Which tasks are risky:** sign-in, sessions, tokens and roles; permissions and visibility (who can
see or approve what); migrations; deleting or anonymising data; anything that runs on a user's
machine or with root; secrets and credentials; security checks and rate limits. The spec's author
marks them with `[risky]` on the task's first line in PLAN.md. Since only these are witnessed, mark
a task risky when in doubt.

**Pull requests from outside contributors** (owner, 2026-11-18, feature 187): a contributor leaves
the tasks unticked and says in the pull request which tasks it does
([CONTRIBUTING.md](../../CONTRIBUTING.md)), so they need neither Claude Code nor this process, and
an unticked task passes `pnpm witness:check`. The owner runs the passes on the pull request's
branch, adds the record and ticks the tasks before merging. A record the contributor made is kept
only if the owner's own pass agrees with it.

## The record

````markdown
## Task 2 — The check at submit

Witnessed: 2026-10-07 14:02 EDT, by a fresh agent (adversarial). Commit: 3f9c2e1. Machine: macOS 27, Node v24.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Another author's draft no longer counts | yes | confirmed | `pnpm --filter @ronneai/web test checks` → 41 passed; `checks.ts:88` |
| 2 | The same on MySQL | no | can't check here | No MySQL server running here |

**Overall:** not met: claim 2 waits for `pnpm test:db:mysql`.

### Re-check after the MySQL run

Witnessed: 2026-10-07 15:10 EDT, by a probe re-run. Commit: 3f9c2e1. Machine: macOS 27, Node v24.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | The same on MySQL | no | confirmed | `pnpm test:db:mysql checks` → 41 passed |

**Overall:** met.
````

- One `## Task N — …` section per task (or `## Tasks 3 and 4 — …`). Other `##` headings are allowed
  for follow-ups and aren't tied to a task.
- Each pass starts with `Witnessed:` and must name `Commit: <sha>`; `adversarial` in that line marks
  an adversarial pass, and `probe re-run` marks a re-run of the pass above (it takes that pass's
  kind, and needs one above it in the section).
- The table has exactly these columns. *In the notes?* is `yes` or `no`. The verdict is one of
  `confirmed`, `partly`, `not met`, `can't check here`; a remark goes in the evidence.
- Evidence is never empty.
- `**Overall:**` starts with `met` or `not met`.

The checker covers features from 087 on, except 088, 089, 096 and 097, which were witnessed in the
first format and keep it, and every issue folder in `docs/issues`. It finds a feature's folder
under its domain (`docs/features/<domain>/NNN-slug/`, 199), and fails on a feature folder left at
the top of `docs/features` or one ID in two folders. Its rules are in
`packages/repo-tools/src/witness.js`.

## Testing the witness

Once a milestone, on a finished task: revert one fix the witness had found (or plant a small bug the
*Done when* should catch), in a scratch branch, and start an adversarial pass. It should find it. Note
the result under `## Witness calibration` in that feature's `WITNESS.md`, with the commit. A miss
means the agent's instructions need a change; change `.claude/agents/state-witness.md` in the same
pull request.
