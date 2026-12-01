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

## Task 2 — Licences

Witnessed: 2026-12-01 00:22 EST, by a fresh agent (blind). Commit: 1f0dd154 + working tree (licences/ folder, licence-texts.js and its test). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Each of the 23 catalogue licences is recognised from its own text | no | confirmed | unit suite 26 passed; `probe.ts` runs `matchLicenceText` on every steward text → its own id |
| 2 | Recognition survives whitespace and line-end changes | no | partly | CRLF, tabs, a reflowed Apache → recognised; **MIT with CR-only line ends → `null`** |
| 3 | Recognition survives copyright-line and title changes | no | confirmed | the test covers all 23; mutation M1 → 1 test fails |
| 4 | A modified text comes out unknown | no | not met | caught: a word changed, a clause removed, Commons Clause, look-alikes; **matched instead:** `MIT License - Noncommercial Only`, `(NC, ND)`, `Copyright … Proprietary and confidential.`, holder slot `(WHO FORBID ANY COMMERCIAL EXPLOITATION)`, Apache appendix and GPL-3.0 blank restrictions, a CC-BY text under a NonCommercial title |
| 5 | No false match | no | confirmed | every steward text matches only itself; close licences told apart |
| 6 | Crafted input can't make it slow | no | confirmed | ~200 KB adversarial inputs 17–23 ms; over 200,000 characters → null at once; no regex over the file |
| 7 | None; the repository's file only when the item says nothing; the item's own wins | no | confirmed | `probe2.ts` each case; mutation M3 → 4 tests fail |
| 8 | A `license:` naming a file means that file; prose naming none is unknown | no | confirmed | `Complete terms in LICENSE.txt` → Apache-2.0; `See the website` → unknown |
| 9 | Disagreement: both must be listed | no | confirmed | `MIT` + GPL-3 file → `MIT AND GPL-3.0-only`, missing GPL-3.0-only |
| 10 | OR/AND/WITH; the GPL forms are one list entry | no | partly | expressions right; **`GPL-3.0-or-later` recorded as `GPL-3.0-only`** |
| 11 | Off the list names what's missing | no | confirmed | `Foo-1.0`, `LicenseRef-Proprietary` named |
| 12 | Vendored texts match their sha256, from the stewards | no | confirmed | `--check` valid; a one-word change refused; live apache.org and creativecommons.org hashes equal the recorded ones |
| 13 | Unit tests cover the Done when | no | confirmed | tests per case; mutations M1–M4 each turn tests red |
| 14 | Script, commands row, runbook step, biome ignore | no | confirmed | each present; repo-tools test 3 passed |
| 15 | docs:check, witness:check, typecheck, lint | no | confirmed | all exit 0 |

**Overall:** not met: restrictions on title and copyright lines, in holder slots and appendix blanks matched; `-or-later` narrowed; CR-only line ends missed.

### Re-check 1

Witnessed: 2026-12-01 00:27 EST, by the same agent (blind). Commit: 1f0dd154 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | Line ends | yes | confirmed | CR-only MIT → `"MIT"` (`plainLines`) |
| 3 | Copyright and title changes | yes | confirmed | 28 passed; mutation M5 → 2 tests fail |
| 4 | A modified text comes out unknown | yes | not met | the six reported bypasses → `null`; **new:** Cyrillic and zero-width letters, synonyms (`for paying customers`, `— NC`, `resale requires consent`, a slot `WHOSE CONSENT IS REQUIRED FOR RESALE`, Apache `Resale requires written consent.`) still matched |
| 5, 6, 7–9, 11, 12, 15 | as before | yes | confirmed | outputs unchanged; timings 17–37 ms |
| 10 | The author's `-or-later` form kept | yes | confirmed | `license:"GPL-3.0-or-later"`, `"GPL-3.0+"` |
| 13 | Tests cover the guards | yes | partly | no look-alike, zero-width or synonym test |

**Overall:** not met: a forbidden-word list misses look-alikes, invisible characters and synonyms.

### Re-check 2

Witnessed: 2026-12-01 00:30 EST, by the same agent (blind). Commit: 1f0dd154 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2, 3, 5, 6, 7–11, 12, 15 | as before | yes | confirmed | real holders (`José Müller, Inc.`, year lists) still match; timings ≤ 37 ms |
| 4 | A modified text comes out unknown | yes | not met | re-check 1's bypasses → `null`; **still matched:** capitalised second sentences on a copyright line (`Jane Doe. Free For Hobbyists.`), accented look-alikes (`PÉRSONAL ÚSE`), U+034F and variation selectors in a slot or the appendix; residual for the owner: plain capitalised words (`Hobby Projects Alone`, a slot `FOR HOBBYISTS ALONE`) |
| 13 | Tests cover the guards | yes | partly | mutation M7 (`hasHiddenCharacters` off) → all tests still pass |

**Overall:** not met. The owner then decided (SPEC decision 8, 2026-12-01): accept the residual a rule can't close, and show what a match sets aside.

### Re-check 3

Witnessed: 2026-12-01 07:19 EST, by the same agent (blind). Commit: 1f0dd154 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2 | Line ends | yes | confirmed | CR-only, CRLF, tabs → recognised |
| 3 | Copyright and title changes, real holders | yes | confirmed | `José Müller, Inc.`, `Acme, Inc. and contributors` → MIT; filled Apache appendix → Apache-2.0 with its notice set aside |
| 4 | A modified text is unknown, or (decision 8's residual) matches with the change shown | yes | confirmed | every earlier bypass → `null`; `Hobby Projects Alone`, slots `FOR HOBBYISTS ALONE` / `PAY BEFORE DEPLOYING`, a GPL blank → matched with the words in `setAside`; attempts to match while showing nothing failed |
| 4a | Real files set aside only their notices | yes | confirmed | MIT → its copyright line; Apache unfilled, CC-BY-4.0 → `[]`; GPL-3.0 → the FSF's notice |
| 4b | The verdict carries `setAside` per file | yes | confirmed | importable and not-listed verdicts list the file's lines |
| 5 | No false match | yes | confirmed | every steward text → its own id |
| 6 | Not slow | yes | confirmed | 30–62 ms on ~200 KB adversarial inputs |
| 7–11 | Rules and expressions | yes | confirmed | `probe2.ts` output unchanged |
| 12 | Vendored texts | yes | confirmed | `--check` → 16 texts, valid |
| 13 | Tests cover the Done when and the guards | yes | confirmed | 33 passed; mutations M7, M8, M9 each turn a test red |
| 15 | docs:check, witness:check, typecheck, lint | yes | confirmed | all exit 0 |

**Overall:** met. Every restriction tried is unknown or, for decision 8's residual, matched with the change shown; real files show only their notices.
