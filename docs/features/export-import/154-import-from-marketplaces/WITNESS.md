# 154 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — Decision

Witnessed: 2026-11-30 21:56 EST, by a fresh agent (blind). Commit: 1f4ce5a9 + working tree (MVP.md, 154 SPEC.md and PLAN.md, M26-import.md). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | MVP.md §2 no longer lists importing as a non-goal; federation stays | no | confirmed | `sed -n 22,35p docs/MVP/MVP.md` → SaaS, SSO, S3, federation and release signing, notifications; the import bullet removed |
| 2 | §14.5 doesn't list import as out of scope | no | confirmed | `MVP.md:883` history only; `MVP.md:970` says import isn't out since 2026-10-29 |
| 3 | §15's Import row points at 154 and 155, and says git repositories (such as those skills.sh lists) | no | confirmed | `MVP.md:1046`; no search mentioned |
| 4 | The index lists 154 in M26; M26's row updated | no | confirmed | `README.md:285` M26, specified; `M26-import.md:9` "(by URL or `owner/repo`; no skills.sh search)", specified |
| 5 | The sources re-checked, the section dated 2026-11-30 | no | confirmed | `SPEC.md:13`; `:16` "1.9.1 on 2026-11-30"; the search paths, `skills.sh.json`, well-known sources and packs, `/api/v1` with a Vercel OIDC token |
| 6 | Spot-check on the web | no | confirmed | `npm view skills version license` → 1.9.1, MIT; `skills.sh/robots.txt` → `Disallow: /api/`; the rest not checked online |
| 7 | Decision 5 recorded with its effects | no | confirmed | `SPEC.md:216-218`; Hosts `:105-107` without 136's checks; acceptance `:195`; PLAN task 5 |
| 8 | Decision 6 recorded with its effects | no | confirmed | `SPEC.md:219-222`; Where from without skills.sh; the skills.sh edge case and `imports_skills_sh` gone; the search acceptance line gone; Decision 1 "Import from git" |
| 9 | PLAN: the search task removed, later tasks renumbered 7 and 8 | no | confirmed | tasks 1–8; task 4's settings "(on, who, hosts, licences)" |
| 10 | Every skills.sh mention left is history, sources or a repository format | no | confirmed | `grep -rln -i skills.sh` → MVP.md, 154 SPEC/PLAN, M26; each mention read; none plans a search, setting or link |
| 11 | `pnpm docs:check` and `pnpm witness:check` pass | no | confirmed | both exit 0 |

**Overall:** met: §2 and §14.5 no longer list import as out of scope, §15 points at 154 and 155, 154 is in M26, the sources re-dated 2026-11-30, and decisions 5 and 6 carried through SPEC, PLAN, M26 and MVP.md.
