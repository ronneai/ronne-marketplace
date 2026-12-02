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

## Task 3 — The repository reader

Witnessed: 2026-12-01 07:36 EST, by a fresh agent (blind). Commit: 2bc27e4c + working tree (`repository.ts`, `repository.test.ts`, `index.ts`, `native-readers.md`). Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Tests pass, the code typechecks | no | confirmed | 13 passed; `tsc --noEmit` clean |
| 2 | Agent Skills fixture with `skills.sh.json`: containers, three levels, not inside a skill or `node_modules`, a root skill alone, the fallback search | no | confirmed | test expectations; probe with odd `paths` → nothing outside |
| 3 | Skills found where the `skills` CLI looks | no | partly | **the CLI also walks the root at depth 1** (`pdf/SKILL.md` missed beside `skills/docx`); its fallback stops at depth 5 |
| 4 | Claude Code marketplace fixture | no | confirmed | test passes; mutations fail it |
| 5 | Cursor marketplace, Codex's, Agent Plugins root | no | confirmed | test passes; `pluginRoot: "/plugins"` stays inside |
| 6 | Remote and command sources skipped, never run | no | confirmed | npm, url, github, git-subdir → remote-plugin; command → command-plugin |
| 7 | Hooks, bin, scripts, other components skipped | no | confirmed | tests; removing the hooks skip → 3 fail |
| 8 | No path leaves the repository or plugin | no | confirmed | `/etc`, `..` in sources, pluginRoot and components → outside |
| 9 | Links never followed | no | confirmed | link SKILL.md, link folder, linked manifests → link |
| 10 | Nothing runs or touches the file system, a process or the network | no | confirmed | no imports; source grep test |
| 11 | Huge or malformed JSON, prototype keys | no | confirmed | invalid-manifest, no throw; no pollution |
| 12 | What can't be read is listed with the reason | no | partly | **a marketplace plugin whose folder is missing vanishes silently**; a linked root manifest still made the root a plugin |
| 13 | Dedupe | no | confirmed | found twice → listed once |
| 14 | Deterministic, sorted | no | confirmed | 200 shuffles → same listing |
| 15 | No quadratic slowdown | no | not met | **50k files: 20k folders → 13.4 s, ~50k folders → 65 s** (`foldersIn`/`filesIn` scan everything) |
| 16 | §15 matches the code | no | confirmed | tables match the constants and `readPlugin` |
| 17 | Vendor facts hold | no | partly | Claude Code's `commands` map ignored; `agents` folders accepted; a root entry's `skills` should replace `skills/` |
| 18 | docs:check, witness:check | no | confirmed | both exit 0 |

**Overall:** not met: quadratic on large trees, root-level skills missed, a missing plugin silent.

### Re-check 1

Witnessed: 2026-12-01 07:41 EST, by the same agent (blind). Commit: 2bc27e4c + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Tests, typecheck | yes | confirmed | 19 passed |
| 2 | No quadratic slowdown | yes | confirmed | 50k files: 73–93 ms (was up to 13.4 s); deep tree 233 ms (was 65 s); the timing test fails on the old scan |
| 3 | Root folders at depth 1; search to five levels | yes | confirmed | `["pdf","skills/docx"]`; depth 5 found, 6 not; mutations fail tests |
| 4 | Missing plugin → `missing` | yes | confirmed | `./nope`, a pluginRoot name, a file source |
| 5 | Linked root manifest isn't a plugin | yes | confirmed | only `link` skips |
| 6 | Nothing under a linked folder is read | yes | partly | **`filesUnder` still returned `ref/x.md` under a linked `ref`** |
| 7 | Commands map | yes | confirmed | only `c/st.md`; inline → not-an-item |
| 8 | Agents folder refused | yes | confirmed | invalid-manifest; a missing file got the same reason |
| 9 | Root entry's `skills` replace `skills/` | yes | partly | **no test fails without it**; the entry's own skill had no plugin |
| 10 | §15 | yes | partly | the link sentence didn't hold for `filesUnder` |
| 11–12 | Earlier rows, docs checks | no | confirmed | unchanged; exit 0 |

**Overall:** not met: `filesUnder` through a linked folder; the root-entry rule unpinned.

### Re-check 2

Witnessed: 2026-12-01 07:43 EST, by the same agent (blind). Commit: 2bc27e4c + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Tests, typecheck | yes | confirmed | 22 passed; `tsc` clean |
| 2 | `filesUnder` drops files under a linked folder | yes | confirmed | `["SKILL.md"]`; mutating `underLinkOf` → 2 tests fail |
| 3 | A plugin's claim wins; a root entry's `skills` replace `skills/`, visibly | yes | confirmed | `skills/a [r]`, `skills/b []`; `rootEntry = false` → 2 tests fail; first-wins `add` → 1 fails |
| 4 | A declared path not in the repository is `missing` | yes | confirmed | `missing agents/nope.md (agents)` |
| 5 | Commands map: missing → `missing`, wrong extension → `not-an-item` | yes | confirmed | each; mutations fail tests |
| 6 | §15 says these | yes | confirmed | diff read |
| 7 | Earlier fixes and rows still hold | no | confirmed | 50k files 37–52 ms, deep tree 163 ms; every earlier probe and mutation unchanged |
| 8 | docs:check, witness:check | no | confirmed | both exit 0 |

**Overall:** met. Every bug is fixed and pinned by a test that fails without it.

## Task 4 — Settings and the table

Witnessed: 2026-12-01 07:51 EST, by a fresh agent (blind). Commit: 33f42f0e + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's db tests pass on SQLite, PostgreSQL, MySQL and MariaDB | no | confirmed | 12 passed on each |
| 2 | `item_imports` has the spec's columns (`source_commit` for `commit`), in the shared migration set | no | confirmed | 21 columns; same nullability on all four |
| 3 | One row per draft, cascade with its draft, people and versions set null, a `version_id` index, idempotent | no | confirmed | FK assertion and duplicate refusal on all four; `up()` twice → no error |
| 4 | Defaults: off, creators, github.com and gitlab.com, the nine licences, notes on | no | confirmed | test asserts the list; mutation → 2 fail |
| 5 | Each setting saves on its own; hosts and licences normalised and once each | no | confirmed | 6 audit events; CRLF, case, `apache-2.0` → `Apache-2.0` |
| 6 | Bad input refused, naming the entry, nothing saved | no | confirmed | 17 cases; `a..b`, a trailing dot, a zero-width space, `GİTHUB.com` refused |
| 7 | Damaged rows read closed | no | confirmed | `who` → root, lists → `[]`; mutations fail the test |
| 8 | Root only | no | confirmed | null, a user who is a workspace admin → ForbiddenError |
| 9 | Who may import per workspace | no | confirmed | the role × who table; mutation fails |
| 10 | Audited once with from/to; no change, no event | no | confirmed | IP, target, from/to; mutation → 2 fail |
| 11 | The audit sentence in en, pt, fr | no | confirmed | 475 passed; full sentences in each |
| 12 | Error text in three languages; lint and typecheck clean | no | confirmed | `messages/*/errors.json`; `biome`, `tsc` clean |

**Overall:** met. Minor: a doc comment detached in `schema.ts`; leading zeros in ports and IPv4 kept as typed; a damaged permission-notes row read on.

### Re-check 1

Witnessed: 2026-12-01 08:02 EST, by the same agent (blind), after the adversarial fixes. Commit: 33f42f0e + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1–4, 6–9 | Tests on four databases, schema comments, leading zeros, damaged notes, forms kept, simultaneous saves, caps and types, earlier rows | no | confirmed | 14 passed on each; mutations fail the tests |
| 5 | Expressions, operator words, exceptions, digit-only ids refused | no | partly | **`Classpath-exception-2.0` saved** (only ids ending in `-exception` were refused) |

**Overall:** not met.

### Re-check 2

Witnessed: 2026-12-01 08:05 EST, by the same agent (blind). Commit: 33f42f0e + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | Exceptions refused | no | partly | versioned ones refused; **`Linux-syscall-note` (no `-exception` in its id) kept** |

**Overall:** not met. The owner chose one more round (2026-12-01).

### Re-check 3

Witnessed: 2026-12-01 08:50 EST, by the same agent (blind). Commit: 33f42f0e + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | Expressions, operator words, digit-only ids, every SPDX exception, `NONE`, `NOASSERTION`, a bare `DocumentRef-` refused on the list and never allowed for an item | no | confirmed | each, any case; real licences (`SHL-0.51`, `Solderpad-2.1`) kept; `GPL-2.0-only WITH Linux-syscall-note` allowed through its licence; mutation fails 2 tests; 10 passed on four databases |

**Overall:** met. Remark: one unexplained MariaDB run failure; 42 later runs passed.

## Task 4 — Settings and the table (adversarial)

Witnessed: 2026-12-01 07:55 EST, by a fresh agent (adversarial). Commit: 33f42f0e + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1–3 | The migration; defaults; each setting saved | no | confirmed | 12 passed on four databases |
| 4 | Only names or IPv4 with a port get onto the host list | no | confirmed | trailing dot, Cyrillic, IPv6, userinfo, `%`-encoding, wildcards, `0x7f…`, over 100 refused |
| 5 | Root's licence list holds SPDX ids only | no | not met | **`"MIT OR GPL-3.0"` stored as `["MIT","OR","GPL-3.0-only"]`**; `AND`, `OR`, `WITH`, `0`, `LLVM-exception` accepted; `-or-later` narrowed to `-only` |
| 6 | `who` only three values | no | confirmed | arrays, objects refused; bad rows → root |
| 7 | Root only | no | confirmed | every non-root actor → ForbiddenError |
| 8 | Damaged rows closed | no | partly | **a damaged permission-notes row read on** |
| 9 | `mayImportInto` | no | confirmed | 3 × 2 × 10 × 4 matrix; `__proto__` grants nothing |
| 10 | Audited once, from = what it replaced, sentence in three languages | no | partly | **6 saves at once on the servers all recorded `from` = defaults; 100 long hosts + 100 long licences → `AuditMetadataTooLargeError`** |
| 11 | db tests on four databases | no | confirmed | 12 passed each |

**Overall:** not met.

### Re-check 1

Witnessed: 2026-12-01 08:02 EST, by the same agent (adversarial). Commit: 33f42f0e + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | Hosts; leading zeros and wrong types refused | yes | confirmed | `010.0.0.1`, `:0443` refused; non-string hosts refused; the 4,000 cap enforced |
| 5 | Licences | yes | partly | expressions refused whole in every spelling; **versioned exceptions (`Classpath-exception-2.0`, `GCC-exception-3.1`) saved** |
| 8 | Damaged rows closed, notes included | yes | confirmed | anything but `on` → off |
| 10 | Audit true under simultaneous saves; caps fit the audit | yes | confirmed | 8 at once: 1 lands, 7 stale, `from` chains on every database; both caps save twice under 32 KB |
| 11 | db tests | yes | confirmed | 14 passed on four databases |

**Overall:** not met.

### Re-check 2

Witnessed: 2026-12-01 08:05 EST, by the same agent (adversarial). Commit: 33f42f0e + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | Licences | yes | partly | every `-exception` id refused; **`NONE`, `NOASSERTION`, `Linux-syscall-note`, bare `DocumentRef-a` saved, and `allowedBy` let `NONE` in when listed** |

**Overall:** not met. The owner chose one more round (2026-12-01).

### Re-check 3

Witnessed: 2026-12-01 08:43 EST, by the same agent (adversarial). Commit: 33f42f0e + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | Licences, both paths | yes | partly | the named ids refused on the list and in `allowedBy`; **a trailing `+` hid them (`NONE+`, `LLVM-exception+`)** |

**Overall:** not met. The owner chose a short final check of the `+` fix and the deadlock retry (2026-12-01).

### Re-check 4

Witnessed: 2026-12-01 08:52 EST, by the same agent (adversarial). Commit: 33f42f0e + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | Licences, `+` forms | yes | partly | one `+` refused; **two (`NONE++`) got through** |
| 10 | Saves at once on four databases | yes | confirmed | 6 runs × 4 rounds × 12 saves: 1 lands per round, the rest stale, no other error, `from` chains; the deadlock retry read, not triggered |

**Overall:** not met.

### Re-check 5

Witnessed: 2026-12-01 08:54 EST, by the same agent (adversarial). Commit: 33f42f0e + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | No non-licence reaches root's list or `allowedBy`, whatever `+` or punctuation is added | yes | confirmed | 16 `+` placements refused or read as no expression; `MIT AND NONE+` never allowed; earlier probes unchanged; 10 passed on four databases, 33 licence tests; both `+` mutations fail tests |

**Overall:** met. Optional remark: made-up ids ending in `.` or `-` are kept as typed, as any made-up id is.

## Task 5 — Fetching and importing

Witnessed: 2026-12-01 09:11 EST, by a fresh agent (blind). Commit: e3f341c2 + working tree. Machine: macOS (Darwin 27.2), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A public import makes a draft with its files, licence file, `license` and provenance | no | confirmed | 17 git tests passed; files `LICENSE, SKILL.md, ronne.yaml`, `license: MIT`, the `item_imports` row |
| 2 | Private only through a `read` repository; `push` refused | no | confirmed | direct URL → refused; read repository imports; P5: push-only refused, off-list read repository refused |
| 3 | A host off the list never fetched; an internal one once listed | no | confirmed | test 4; mutation M2 fails it |
| 4 | 152's URL shape checks | no | confirmed | credentials, query, fragment, `ftp:`, `file:`, `..` path refused |
| 5 | File and byte limits, no folder left | no | confirmed | `tooLarge`; `imports-tmp` empty |
| 6 | Submodules, LFS pointers and links left out, never written or followed | no | partly | behaviour holds (P1); **no import test for a submodule or an LFS pointer** |
| 7 | Nothing from the repository runs | no | confirmed | no process calls; a `postinstall` never ran |
| 8 | A refused licence: preview and import, no draft | no | confirmed | test 6; mutation M3 fails it |
| 9 | Importing again updates the same draft | no | confirmed | same id; mutation M4 fails it |
| 10 | The folder removed after success and failure | no | confirmed | `finally rm`; mutation M1 → 3 fail |
| 11 | Removed on start, tested | no | partly | P7 removes it; **no test fails if the start script stops calling the cleanup** |
| 12 | No token in any stored value | no | confirmed | four tables dumped; no token |
| 13 | Draft, provenance and audit in one transaction | no | confirmed | `saveImport` throwing → no submission, no audit |
| 14 | `item.imported` audited, sentences in three languages | no | confirmed | metadata; 91 unit tests |
| 15 | 20 imports an hour | no | partly | **previews never counted**, though each fetches up to 50 MiB |
| 16 | A moved branch refused | no | partly | **reported as not found, not changed** (`ImportSourceChangedError` unreachable) |
| 17 | Import from a branch, a tag or a commit | no | not met | **a tag behind the branch always failed** (refetched by commit id, which only works at a branch tip) |
| 18 | Names from the source | no | confirmed | `pdf` from `skills/pdf` |

**Overall:** not met: tag imports, the moved-branch error, the start cleanup's test, submodule/LFS import tests, previews' limit.

### Re-check 1

Witnessed: 2026-12-01 09:22 EST, by the same agent (blind). Commit: e3f341c2 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 2, 6, 9–11, 15–17 | The first pass's open and touched rows | no | confirmed | 13 git tests and 15 start tests pass; mutations R1–R5 each fail their test: tag imports, the moved-source refusal, the start cleanup, submodule and LFS, the preview limit; another name makes a new draft |

**Overall:** met. Remark: a crash's folder younger than an hour survives a restart and goes at the next fetch or start after the hour (the implementer's choice, so another replica's run isn't deleted).

## Task 5 — Fetching and importing (adversarial)

Witnessed: 2026-12-01 09:11 EST, by a fresh agent (adversarial). Commit: e3f341c2 + working tree. Machine: macOS (Darwin 27.2), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1–3 | Tests pass; a public import with provenance; only root's host list decides | no | confirmed | 8 passed; case, trailing dot, ports, IPv6, punycode, `%2e`, userinfo, `#@` tricks refused; redirects can't leave the origin |
| 4 | Private only through `read`; `push` refused | no | partly | holds; **no test for push-only or the read repository's host** |
| 5–8 | Links, submodules, LFS; traversal; limits incl. a 200 MiB compressed blob; refs incl. nested tags | no | confirmed | links to `/etc`, a linked `SKILL.md`, gitlink, LFS left out; `..` entries unpushable; `tooLarge` in 1.8 s |
| 9 | A moved branch refused, and said | no | partly | **wrong error: not found** |
| 10 | Importing again updates the same draft | no | partly | **another name → `DraftMismatchError`, no draft** |
| 11, 12, 14, 16 | Own drafts only; no token anywhere; audit in the transaction; nothing runs | no | confirmed | `ownEditable` under lock; four tables clean; no logger; bare git folder |
| 13 | Rate limit | no | partly | **previews unlimited; the real limiter untested** |
| 15 | The folder removed after each run and at start | no | partly | **a clone (`pnpm start`) never cleans leftovers** |

**Overall:** not met.

### Re-check 1

Witnessed: 2026-12-01 09:23 EST, by the same agent (adversarial). Commit: e3f341c2 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1, 4, 9, 10 | Tests; push-only and off-list read refused; moved source refused as changed; same scope and name updates, another makes a new draft | yes | confirmed | 13 passed; mutations M4, M5, M8, M9 fail tests; two at once → 1 draft |
| 13 | 20 imports and 60 previews an hour | yes | partly | **the preview limit's message said "20 imports"** |
| 15 | Cleanup at start and before each fetch, age-gated | yes | partly | behaviour holds; **no test of the cleanup before a fetch** (M10 left all green) |
| 3, 5–7, 12, 16 | Earlier rows on the new tree | no | confirmed | probes P1–P3, P8 unchanged |

**Overall:** not met.

### Re-check 2

Witnessed: 2026-12-01 09:26 EST, by the same agent (adversarial). Commit: e3f341c2 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 13 | Each limit with its own message in three languages | yes | confirmed | 14 git tests, 28 i18n tests; previews' text in en/pt/fr; M11 fails the test |
| 15 | Cleanup before a fetch tested | yes | confirmed | M10 now fails the new test |

**Overall:** met.

## Task 6 — Permission notes

Witnessed: 2026-12-01 09:48 EST, by a fresh agent (blind). Commit: 028321a2 + working tree. Machine: macOS 27.2.1, Node v26.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Tests pass on four databases and against Gitea | no | confirmed | 6 db tests on each; 18 git; 106 unit |
| 2 | Root imports with a note: stored, proof in storage, `license: NOASSERTION`, audited | no | confirmed | git test checks the manifest, `importOf().permission`, the key, the audit |
| 3 | The server refuses a moderator, a user, and notes off | no | confirmed | `notRoot`, `notesOff`; no submission written; mutation M1 fails |
| 4 | Proof ≤ 5 MiB, type from bytes | no | confirmed | MZ bytes named `.pdf` and 5 MiB+1 refused; M5 fails; SVG/HTML stored as `.txt` (task 7 must serve with nosniff) |
| 5 | Confirmation required | no | confirmed | only `true`/`"on"` |
| 6 | The flag on the revision | no | partly | **nothing tested it through `getReview`** (M3 left all green) |
| 7 | Not pushable until root allows it | no | confirmed | db test on four databases |
| 8 | Withdrawal: root only, flagged, never pushed, audited, idempotent | no | confirmed | M4 fails the test |
| 9 | Proof readable by root and the item's moderators only | no | confirmed | another workspace's moderator refused; M2 fails |
| 10 | A licence added later keeps the note on record | no | not met | **a re-import wiped the note and its withdrawal date** |
| 11 | Audit and error messages in three languages | no | confirmed | tests pass |

**Overall:** not met.

### Re-check 1

Witnessed: 2026-12-01 09:52 EST, by the same agent (blind). Commit: 028321a2 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 6 | The flag through `getReview` | yes | confirmed | permission → withdrawn; M3 now fails |
| 10 | A licensed re-import keeps the note and its withdrawal; a new note replaces it | yes | confirmed | P1 against Gitea; db tests on four databases |
| 12 | The changed code on four databases and Gitea | yes | confirmed | 9 db on each; 21 git |

**Overall:** met.

## Task 6 — Permission notes (adversarial)

Witnessed: 2026-12-01 09:46 EST, by a fresh agent (adversarial). Commit: 028321a2 + working tree. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1–4 | Root only on the server; withdraw/allow root only; notes off; confirmation unspoofable | no | confirmed | every role and workspace refused; mutations fail tests |
| 5 | The note's fields fit every database | no | not met | **a 2,014-character link normalised to 12,014 overflowed varchar(2048) on PostgreSQL/MySQL/MariaDB; NUL in `from`/`text` broke PostgreSQL** |
| 6–9 | https-only link; proof sniffing; storage key without user input; audit without the note's text | no | confirmed | `javascript:`, `data:`, userinfo refused; key `imports/<id>/proof-<ms>.<ext>` |
| 10 | The flag on the revision | no | partly | **untested through `getReview`** |
| 11 | Not pushable until allowed, never after withdrawal | no | partly | **a re-import cleared a withdrawal and the note** |
| 12, 13 | Proof readers; tests on every dialect | no | confirmed | as listed |

**Overall:** not met.

### Re-check 1

Witnessed: 2026-12-01 09:51 EST, by the same agent (adversarial). Commit: 028321a2 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| R1, R2 | The normalised link's length; control characters refused | yes | confirmed | exactly 2,048 saves on four databases, 2,054 refused; NUL, ESC, U+0085, U+2028 refused |
| R3, R4, R6, R7, R8, R9 | Re-import rules, `noteApplies` precision, flags through `getReview`, proof readers, tests | yes | confirmed | ms precision on every database; mutations fail tests |
| R5 | Withdraw and allow-push refuse a note that no longer applies | yes | partly | **behaviour holds; no test fails without the check** |

**Overall:** not met.

### Re-check 2

Witnessed: 2026-12-01 09:53 EST, by the same agent (adversarial). Commit: 028321a2 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| R5 | A stale note can't be withdrawn or allowed a push, tested | yes | confirmed | 11 passed on four databases; removing the check fails the test |
| R10, R11 | Lone surrogates refused; bidi and zero-width marks refused in `from` | yes | confirmed | each refused; `José Ñ` accepted; mutations fail tests |

**Overall:** met. Remarks: U+2060, U+FEFF and U+061C are still accepted in `from`; a ZWJ emoji is refused there.

## Task 7 — The screens

Witnessed: 2026-12-01 10:16 EST, by a fresh agent (blind). Commit: caceb4a1 + working tree. Machine: macOS 27 (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `/import` step 1: a URL or `owner/repo`, ref, path, or one of root's read repositories | no | confirmed | `ImportFlow.tsx`; `vitest --project unit src/features/import …` → passed; non-push repositories listed by `importPage` |
| 2 | Step 2: each item's licence, why it can't be imported, the set-aside lines, what isn't imported | no | confirmed | test sees "Licence: MIT", the set-aside line, "No licence found…", "GPL-3.0-only isn't on this instance's list.", "2 things aren't imported"; mutation `blocked = false` → 2 tests fail |
| 3 | Steps 3–4: scope, editable names, chosen items, Import, links to the drafts | no | confirmed | payload test; `a[href="/submissions/01DRAFT"]`, "1 draft ready" |
| 4 | Non-root sees "ask root" with the reason and can't add a note; the server refuses too | no | confirmed | checkbox disabled; notes off disables it for root too; service throws `ImportPermissionRefusedError("notRoot")` |
| 5 | Root with notes on gets the note form (who, how, text, link, proof, confirmation) | no | confirmed | test sees "Permission note", `proof:skill:skills/docx`, the confirmation sentence |
| 6 | Imports tab: on/off, who, hosts, licences by kind with meanings, notes | no | confirmed | `ImportsForm.tsx`; `tabs.ts`, settings page; 5 tests pass |
| 7 | Review page: provenance line above the files with set-aside lines and the *Imported* flag (and the note) | no | confirmed | placed before the risk summary and files; mutating the set-aside condition fails the test |
| 8 | The proof link shows only to root and the workspace's moderators | no | confirmed | `canReadProof` from `submissions.review`; dropping it fails the test; service access in `permissions.db.test.ts` |
| 9 | The proof route: a download with the bytes' type, `nosniff`, 404 for anyone else | no | confirmed | probe: `text/plain`, `attachment; filename="permission-proof.txt"`, `nosniff`, `private, no-store`; unknown extension → octet-stream; not allowed or none → 404 |
| 10 | The item page's Overview shows the provenance, flag, set-aside lines and note | no | partly | line and flags shown; set-aside lines and note missing (fixed, re-check 1–2) |
| 11 | Component tests cover each state | no | partly | empty preview, the off/not-allowed notices and the withdrawn review flag untested (fixed, re-check 1) |
| 12 | E2E: import a skill from the local git server, submit it, see the flag and provenance in review | no | confirmed | `playwright test imports.e2e.ts --project=chromium` → 1 passed |
| 13 | Phone sweep passes with `/import` and `?tab=imports` | no | confirmed | `mobile-sweep.mobile.e2e.ts --project=phone` → 15 passed |
| 14 | Messages in en, pt, fr with the same keys; no raw text or colours | no | confirmed | key probe: none missing or equal to English; `biome lint` 0 errors; only tokens |

**Overall:** not met (rows 10, 11).

### Re-check 1

Witnessed: 2026-12-01 10:22 EST, by a fresh agent (blind). Commit: caceb4a1 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 10a | The Overview shows the set-aside lines and the note (who, how, text), never the proof | yes | confirmed | `ImportedLine.tsx`; test sees both; 471 unit tests passed |
| 10b | `importedOf` reads the set-aside lines and gives the note only when it applies | yes | confirmed | probe with two lines (one Unicode) passed on SQLite, PostgreSQL, MySQL, MariaDB |
| 10c | The db test checks both on four databases | yes | partly | passes, but empty set-aside and no stale-note case: two mutations survive |
| 10d | `item.overview.imported.setAside` and `.note` in three languages | yes | confirmed | key probe; same placeholders |
| 11 | Empty preview, off/not-allowed notices, withdrawn review flag tested | yes | confirmed | 13 → 16 tests, all pass |

**Overall:** not met (row 10c).

### Re-check 2

Witnessed: 2026-12-01 10:24 EST, by a fresh agent (blind). Commit: caceb4a1 + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 10c | The db test checks real set-aside lines and a note no longer applying after a licensed re-import | yes | confirmed | 1 passed on SQLite, PostgreSQL, MySQL, MariaDB; set-aside always `[]` → fails; `applies &&` removed → fails |

**Overall:** met.

### Re-check 3

Witnessed: 2026-12-01 10:50 EST, by a fresh agent (blind). Commit: db5c3abc + working tree. Four gaps the documentation found, fixed after task 7 was ticked.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| A | A linked `read` repository is fetched on its own branch unless a ref is given | yes | confirmed | `imports.git.test.ts` → 20 passed; on the branch: docx and pdf, with `ref: "main"`: pdf only; mutation `\|\| null` → fails |
| B | A description is asked for when the source gives none; the server refuses every chosen item before any draft | yes | confirmed | required textarea and payload; refused → `reason: "description"`, no submissions; with one → 2 drafts, text in `ronne.yaml`; removing the throw → fails |
| C | Root withdraws a note from the review page, only while it applies | yes | confirmed | `canWithdraw` root, note applies, not withdrawn; `permissions.db.test.ts` 7 passed; dropping the root check → fails |
| D | *Not scanned* shows when the scan is off or doesn't scan the type | yes | partly | behaviour right by reading; the test doesn't separate the two causes |

**Overall:** not met (row D). Note: the withdraw confirmation was checked in the browser only.

### Re-check 4

Witnessed: 2026-12-01 10:53 EST, by a fresh agent (blind). Commit: db5c3abc + working tree.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| D | *Not scanned* for each cause, with its own words | yes | confirmed | `permissions.db.test.ts` 7 passed on SQLite, PostgreSQL, MySQL, MariaDB; removing either branch → 1 failed |
| N1 | The withdraw confirmation is required on the server | yes | confirmed | `withdraw-action.test.ts` passed; mutation `if (false)` → fails |
| N2 | 153 carries root's per-item *Allow push* switch | yes | confirmed | 153 SPEC line ~39 and PLAN task 5 |

**Overall:** met.

## Task 8 — Documentation

Witnessed: 2026-12-01 10:54 EST, by a fresh agent (blind). Commit: db5c3abc + working tree (marketplace); ronne-web-154 at 027518f + uncommitted docs. Machine: macOS 27.2.1, Node v26.13.1 (marketplace), v24.0.0 (www).

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The website's tests, lint and typecheck pass | no | confirmed | `www`: `pnpm test` → 226 passed; lint 322 files, no fixes; typecheck passes; `docs.test.ts` covers every topic and section per locale |
| 2 | `docs:links` and `docs:check` pass | no | confirmed | `RONNE_WEB_DIR=../ronne-web-154 pnpm docs:links` → "Compared 43 topics"; mutation removing `provenance` → exit 1 |
| 3 | Topic `import` (five sections) in Publishing before Export, `settings#imports`, `review#imported`, in both topics.ts | no | confirmed | same ids and group in the app and website; marked "Coming in 0.8.0" |
| 4 | Each helper links to a section that exists in en, pt, fr | no | confirmed | `Help.tsx`: `import#licences`, `import#provenance`, `settings#imports`; typed section records enforce them |
| 5 | Each helper is on its screen | no | confirmed | `ImportFlow.tsx`, `ImportsForm.tsx`, `ImportedSummary.tsx` |
| 6 | Each helper's question and answer in help.json, three languages | no | confirmed | node dump of the three files |
| 7 | Default hosts, licences and the 23 known licences match the code | no | confirmed | `import-policy.ts`, `catalogue.ts` |
| 8 | Hourly limits: 60 looks, 20 imports | no | confirmed | `actions/imports.ts`; `errors.json` |
| 9 | Who may import | no | confirmed | `import-policy.ts`, `permissions.ts` |
| 10 | The proof only for root and the workspace's moderators and admins, as a download | no | confirmed | `services/imports.ts`, `review-page.ts`, `import-proof/route.ts` |
| 11 | Withdraw: root only, while a note applies, confirmation checked on the server | no | confirmed | `review-page.ts`, `features/reviews/actions.ts`, audit `item.import_permission_withdrawn` |
| 12 | The two *Not scanned* wordings and when each applies | no | confirmed | `author.json` select; `review-page.ts` |
| 13 | A linked repository reads its own branch unless a ref is typed | no | confirmed | `services/imports.ts` |
| 14 | A description up to 300 characters asked for; the whole import refused before any draft | no | confirmed | `services/imports.ts`; `ImportFlow.tsx` `maxLength` |
| 15 | The allow-push switch described as planned with 153 | no | confirmed | `import.tsx` *Pushing*; `git-repositories.tsx` |
| 16 | Quoted UI strings match the messages in each language | no | confirmed | probe over 145 quoted strings per language; misses are lead-ins, menu paths or filled placeholders |

**Overall:** met. Facts were sampled, not every sentence (discovery paths, the fetch folder and the licence-file matching rules weren't compared).
