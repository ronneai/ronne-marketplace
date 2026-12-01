# NNN — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a `[risky]` task is ticked, the `state-witness` agent, which didn't do the work, tries to
break it against the real state, blind to the notes first (one adversarial pass). It's ticked only
when its latest adversarial pass is met with every claim confirmed. Other tasks get no pass. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — Task name

Witnessed: YYYY-MM-DD HH:MM zone, by a fresh agent (adversarial). Commit: 0000000. Machine: OS, Node vNN.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | What the *Done when* says | yes | confirmed | `command` → what it showed |

**Overall:** met.
