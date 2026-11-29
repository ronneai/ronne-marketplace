# 200 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — Decision

Witnessed: 2026-11-29 11:30 EST, by a fresh agent (blind). Commit: ffe814df + working-tree diff (docs/MVP/MVP.md, docs/features/identity/194-forgot-password-email/SPEC.md). Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | MVP.md §15 "Web sign-in" row says a session or access token a password check opens is kept only while that password is still the account's, naming 200 | no | confirmed | `git diff docs/MVP/MVP.md` → docs/MVP/MVP.md:1004 adds "A session or access token that a password check opens is kept only while that password is still the account's: checked once it's written, holding the account's row that every password write holds … (200, being built; owner, 2026-11-29)" |
| 2 | The MVP row matches 200's SPEC Goal and Scope "In": the check runs after the write while holding the account's row, covers two-factor's second step, and Change password writes only over the password it checked | no | confirmed | MVP.md:1004 has "checked once it's written, holding the account's row", "through two-factor's second step too" and "Change password writes only over the password it checked"; these match SPEC Goal and the In bullets "Two-factor's second step", "Change password" and "`rmk`'s password exchange" (access token) |
| 3 | The MVP row reflects Scope "Out": provider sign-ins are not covered | no | confirmed | MVP.md:1004 ends "a provider sign-in checks no password and isn't covered", which matches SPEC Out |
| 4 | 194's SPEC known limit says 200 closes it, consistent with 200's spec | no | confirmed | `git diff` of 194 SPEC.md:93-100 → "closed by [200](../200-session-password-binding/SPEC.md) (being built) … it then removes the sweep 100 ms after the commit"; drops the time-based wording 200's Decisions reject; the link resolves (docs:check green) |
| 5 | Nothing claims 200 is built | no | confirmed | MVP.md:1004 "(200, being built …)"; 194 SPEC.md:94 "(being built)"; README.md:329 and M32-open-sign-up-and-email.md:25 `specified`; 200 PLAN.md task 1 unticked. 194 SPEC.md:88-90 still describes the 100 ms sweep as current, correct since it is still in the code |
| 6 | No other MVP.md line contradicts 200's spec | no | confirmed | `grep -n -i "change password\|password change\|every session\|session.*password\|RESET_SETTLE\|last changed" docs/MVP/MVP.md` → only 520, 1004 and 1029; none says sessions survive a password change or uses a time-based rule |
| 7 | `pnpm witness:check` passes | no | confirmed | exit 0 |
| 8 | `pnpm docs:check` passes | no | confirmed | exit 0 |

**Overall:** met.
