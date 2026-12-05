# 192 — Witness

> Plan: [PLAN.md](./PLAN.md) · Spec: [SPEC.md](./SPEC.md)

Before a task is ticked, the `state-witness` agent, which didn't do the work, checks it against the
real state, blind to the notes first. A `[risky]` task also gets an adversarial pass. A task is
ticked only when its latest pass is met with every claim confirmed. The record lands here, in the
same commit as the task. How it works: [state-witness.md](../../../knowledge/state-witness.md).

## Task 1 — Decision

Witnessed: 2026-11-29 17:19 EST, by a fresh agent (blind). Commit: e0fa6164 + working-tree diff (CLAUDE.md, docs/MVP/MVP.md, docs/features/README.md, docs/features/milestones/M32-open-sign-up-and-email.md). Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The MVP §15 "Web sign-in" row names the social providers Google (any Google account) and LinkedIn as presets on 106's OIDC type | no | confirmed | `git diff docs/MVP/MVP.md` → MVP.md:1004 adds "Social providers (192, being built; owner, 2026-11-20): *Google* (any Google account) and *LinkedIn* are presets on 106's OIDC type, beside the company ones", which matches SPEC Scope "In" and Decision 1 |
| 2 | The row says a social provider links by email only for its authority's addresses, with the spec's domains (Decision 2) | no | confirmed | MVP.md:1004 → "(Google: `gmail.com` and `googlemail.com`, and a Workspace domain only when the ID token's `hd` equals the address's domain; LinkedIn: none)"; it leaves out re-authentication through a linked provider for people without a password (shorter than the spec, not contrary) |
| 3 | The row says a social provider never claims a root account on its own (Decision 3) | no | confirmed | MVP.md:1004 → "never links to or signs in as a root account unless that account linked it" |
| 4 | The row says two-factor is asked after a social provider, and company providers still skip it (Decision 4) | no | confirmed | MVP.md:1004 → "After a social provider, Ronne asks for the account's own two-factor whenever it is on, before any session exists; company providers keep skipping it (106)" |
| 5 | The "Design system" row lists the brand buttons as the fourth exception, static assets with no vendor script (Decision 5) | no | confirmed | MVP.md:998 → "Four exceptions, all tokens or vendor assets: … and the social providers' brand buttons, … as static assets with no vendor script (192, being built; owner, 2026-11-20)" |
| 6 | `CLAUDE.md` lists the brand buttons as the fourth exception | no | confirmed | `git diff CLAUDE.md` → "Three exceptions, all tokens" becomes "Four exceptions: … and the social providers' brand buttons (192, being built: …)" |
| 7 | `docs/features/README.md` lists 192 in M32, and its milestone file agrees | no | confirmed | README.md:321 `… \| identity \| M32 \| in progress \|`; M32-open-sign-up-and-email.md:20 `in progress` |
| 8 | Nothing claims 192 is built | no | confirmed | `grep -n 192 docs/MVP/MVP.md` → 860, 965, 998, 1004 say "being built" or "once built"; PLAN task 1 unticked |
| 9 | The MVP "SSO" row no longer contradicts the authority rule | no | confirmed | MVP.md:965 → "a company provider links an existing account by email only within its own domains, root's included (social providers, 192 being built: "Web sign-in")" |
| 10 | No other MVP.md line contradicts Decisions 2–5 | no | not met | §14.3 MVP.md:864 "Two-factor is for password sign-in … a single sign-on sign-in relies on the provider's own multi-factor" and §9.5 MVP.md:632-633 "for password sign-in only" contradict Decision 4; §9.5 MVP.md:645-646 "then an exact verified email (linking)" has no caveat for Decision 2 |
| 11 | `pnpm witness:check` passes | no | confirmed | exit 0 |
| 12 | `pnpm docs:check` passes | no | confirmed | exit 0 |

**Overall:** not met: §9.5 and §14.3 still say two-factor is for password sign-in only, and §9.5's linking by email has no caveat for social providers.

## Task 1 — Decision (re-check 1)

Witnessed: 2026-11-29 18:33 EST, by a fresh agent (blind). Commit: e0fa6164 + working-tree diff (CLAUDE.md, docs/MVP/MVP.md, docs/features/README.md, docs/features/milestones/M32-open-sign-up-and-email.md). Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The MVP §15 "Web sign-in" row names Google (any Google account) and LinkedIn as presets on 106's OIDC type | no | confirmed | `sed -n 1006p docs/MVP/MVP.md` → "Social providers (192, being built; owner, 2026-11-20): *Google* (any Google account) and *LinkedIn* are presets on 106's OIDC type, beside the company ones" |
| 2 | The row says a social provider links by email only for its authority's addresses, with the spec's domains (Decision 2) | no | confirmed | MVP.md:1006 → "(Google: `gmail.com` and `googlemail.com`, and a Workspace domain only when the ID token's `hd` equals the address's domain; LinkedIn: none)"; and "(or, with no password, through a provider already linked)", as in SPEC Scope "In" |
| 3 | The row says a social provider never claims a root account on its own (Decision 3) | no | confirmed | MVP.md:1006 → "never links to or signs in as a root account unless that account linked it" |
| 4 | The row says two-factor is asked after a social provider, before any session; company providers still skip it (Decision 4) | no | confirmed | MVP.md:1006 → "After a social provider, Ronne asks for the account's own two-factor whenever it is on, before any session exists; company providers keep skipping it (106)" |
| 5 | The "Design system" row lists the brand buttons as the fourth exception (Decision 5) | no | confirmed | MVP.md:1000 → "Four exceptions, all tokens or vendor assets: … and the social providers' brand buttons, … as static assets with no vendor script (192, being built; owner, 2026-11-20)" |
| 6 | `CLAUDE.md` lists the brand buttons as the fourth exception | no | confirmed | `git diff CLAUDE.md` → "Four exceptions: … and the social providers' brand buttons (192, being built: …)" |
| 7 | `docs/features/README.md` lists 192 in M32, and the milestone file agrees | no | confirmed | README.md:321 `… \| M32 \| in progress \|`; M32-open-sign-up-and-email.md:20 `in progress` |
| 8 | Nothing claims 192 is built | no | confirmed | `grep -n "192\|social" docs/MVP/MVP.md` → 633, 647, 862, 866, 967, 1000, 1006 say "once 192 is built" or "being built"; CLAUDE.md:29 "being built"; PLAN task 1 unticked |
| 9 | §9.5 says two-factor applies after a social provider too | no | confirmed | MVP.md:632-634 → "for password sign-in and, once 192 is built, after a social provider (a company provider relies on its own multi-factor)" |
| 10 | §9.5's linking by email has the social-provider caveat | no | confirmed | MVP.md:647-648 → "(linking; a social provider, once 192 is built, only for the domains it is the authority for, and never a root account it wasn't linked to)" |
| 11 | §14.3 doesn't contradict Decision 4 or 2 | no | confirmed | MVP.md:866 → "a company provider's sign-in relies on the provider's own multi-factor. After a social provider (Google, LinkedIn), Ronne asks for its own …"; MVP.md:862 → "except 192's authority rule, once built" |
| 12 | The §15 "SSO" row doesn't contradict the authority rule | no | confirmed | MVP.md:967 → "a company provider links … only within its own domains, root's included (social providers, 192 being built: "Web sign-in")" |
| 13 | No other MVP.md passage contradicts Decisions 2–5 | no | not met | the §15 "Who may create accounts" row, MVP.md:1049, says "link by email still holds only within a provider's listed domains, so it can't be on with *Any domain*", with no 192 caveat, while 191's SPEC.md:45 and MVP.md:862 carve it out |
| 14 | `pnpm witness:check` passes | no | confirmed | exit 0 |
| 15 | `pnpm docs:check` passes | no | confirmed | exit 0 |

**Overall:** not met: the "Who may create accounts" row (MVP.md:1049) has no exception for 192's authority rule. (MVP.md:520, §8's "Sign in (email and password only)", is out of date since 106 and outside this task.)

## Task 1 — Decision (re-check 2)

Witnessed: 2026-11-29 18:35 EST, by a fresh agent (blind). Commit: e0fa6164 + working-tree diff (docs/MVP/MVP.md, CLAUDE.md, docs/features/README.md, docs/features/milestones/M32-open-sign-up-and-email.md; apps/web left to task 2). Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | MVP §15 "Web sign-in" row names the social providers (Google, any account, and LinkedIn) as presets on 106's OIDC type | no | confirmed | `git diff --word-diff docs/MVP/MVP.md` → MVP.md:1006 adds "Social providers (192, being built; owner, 2026-11-20): *Google* (any Google account) and *LinkedIn* are presets on 106's OIDC type, beside the company ones" |
| 2 | The row says a social provider links by email only where it is the authority, with the spec's authority sets (Decision 2) | no | confirmed | MVP.md:1006 "(Google: `gmail.com` and `googlemail.com`, and a Workspace domain only when the ID token's `hd` equals the address's domain; LinkedIn: none)", as SPEC Scope "In", "`authority`" |
| 3 | The row says a social provider never claims a root account on its own, and linking is done from the Account page after the password and two-factor (Decision 3) | no | confirmed | MVP.md:1006 "never links to or signs in as a root account unless that account linked it; anyone links one from Account › Sign-in methods after their password and two-factor (or, with no password, through a provider already linked)" |
| 4 | The row says two-factor is asked after a social provider while company providers keep skipping it (Decision 4) | no | confirmed | MVP.md:1006 "After a social provider, Ronne asks for the account's own two-factor whenever it is on, before any session exists; company providers keep skipping it (106)" |
| 5 | The "Design system" row lists the brand buttons as the fourth exception, static assets with no vendor script (Decision 5) | no | confirmed | MVP.md:1000 "Four exceptions, all tokens or vendor assets: … and the social providers' brand buttons, … as static assets with no vendor script (192, being built; owner, 2026-11-20)" |
| 6 | `CLAUDE.md` lists the brand buttons as the fourth exception | no | confirmed | CLAUDE.md:29 "Three exceptions, all tokens" becomes "Four exceptions: … and the social providers' brand buttons (192, being built: …)" |
| 7 | `docs/features/README.md` lists 192 in M32, with the milestone file's status | no | confirmed | README.md:321 `… \| M32 \| in progress \|`; M32-open-sign-up-and-email.md:20 `in progress`; README.md:47 defines the status |
| 8 | No other passage of MVP.md contradicts Decisions 2–5 | no | confirmed | `grep -n -i -E "two-factor\|multi-factor\|by email\|any domain\|root account\|social\|exception" docs/MVP/MVP.md` → §9.5 :633 and :647-648, §14.3 :862 and :866, §15 SSO :967 and :1049 all carve out social providers; MVP.md:520 is outside this task |
| 9 | Nothing claims 192 is built | no | confirmed | every 192 mention in MVP.md (633, 647, 862, 866, 967, 1000, 1006, 1049) and CLAUDE.md:29 says "once 192 is built" or "being built"; index and milestone `in progress`; PLAN tasks 1–8 unticked |
| 10 | `pnpm witness:check` passes | no | confirmed | exit 0 |
| 11 | `pnpm docs:check` passes | no | confirmed | exit 0 |

**Overall:** met.

## Task 3 — The linking rule for social providers

Witnessed: 2026-11-29 19:20 EST, by a fresh agent (blind). Commit: 506bc630. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A social provider links an existing `gmail.com` / `googlemail.com` account by email (Google is the authority), then signs in through the link | no | confirmed | `vitest run sso-sign-in.test.ts sso.db.test.ts test-sign-in.db.test.ts oidc-provider-type.test.ts src/features/admin-settings/authentication` → 11 files, 242 passed; the db test "links a gmail.com account by email" leaves links `["credential","google"]` and one `user.sso_linked`; probe: `Bob@GMAIL.COM` links `bob@gmail.com` |
| 2 | `hd` counts only when it equals the address's domain, and only for a preset that allows it | no | confirmed | `oidc-presets.ts:318` exact `hostedDomain === domain`; tests cover no `hd`, another `hd` and a parent `hd`, all `not_authority`; a suffix-match mutation fails 1 unit test, ignoring `hd` fails 2 (unit, db); probes `hd = acme.com.`, `hd = gmail.com` on `bob@yahoo.com`, `bob@x.gmail.com` → not_authority; `hd` read only from the validated ID token (`oidc-provider-type.ts:299`) |
| 3 | A Google account with a `yahoo.com` address never links by email; a new `yahoo.com` address is created under 191's rules | no | confirmed | db test: `error=not_allowed`, `why: not_authority`, links stay `["credential"]`; new `dan@yahoo.com` gets a session; unit test: `domain_not_allowed` and `creating_off` still apply (`sso-sign-in.ts:150-158`) |
| 4 | LinkedIn never links by email, whatever the domain or `hd` | no | confirmed | `authority: null` (`oidc-presets.ts:258`), `isAuthorityFor` false (`:315`); unit test gmail.com, acme.com with `hd`, linkedin.com → `not_authority`; db test links stay `["credential"]` |
| 5 | A root account is never linked or signed in by a social provider unless already linked | no | confirmed | `sso-sign-in.ts:136` checks root before authority; removing it fails 4 tests; db test: no session, `why: root_not_linked`; probes: LinkedIn and root → root_not_linked; a known link to root → `sign_in`, as the spec allows |
| 6 | For a social preset the authority alone decides, whatever `linkByEmail` and the allowed domains say | no | confirmed | `sso-sign-in.ts:133-145` splits on `preset.kind`; the unit test covers two settings combinations; sending social presets down the company path fails 12 tests |
| 7 | Company providers are unchanged: a listed domain links (root's included), an unlisted one is `domain_not_listed`, Workspace ignores `hd` | no | confirmed | unit test "leaves company providers as they were"; db test: the company provider still signs in `root@acme.com`; 106 and 191 suites pass within the 242 |
| 8 | `not_authority` and `root_not_linked` are in `SsoNotAllowed` | no | confirmed | `sso-sign-in.ts:56-57` |
| 9 | *Test sign-in* shows the new reasons in words, the root sentence as the spec's Behaviour step 3 | no | confirmed | `test-sign-in.ts:63-64`; `test-sign-in.db.test.ts` asserts both sentences exactly and fails under the root mutation |
| 10 | The audit log records the reasons and words them in all three languages | no | partly | `sso.ts:320` passes `why` to the failure audit; `summary.ts:250-256` words it from `ssoNotAllowed`, both keys in en, fr and pt; but SPEC.md:183 names the event `auth.sso_refused`, which doesn't exist (`git grep sso_refused` → only SPEC.md; the code audits `auth.sso_failed`) |
| 11 | The provider form shows *link by email* off and disabled for a social preset, with why; 191's overview says *Its own addresses* for Google and *No* for LinkedIn | no | confirmed | `ProviderForm.tsx`: `checked={!social && …}`, `disabled={social \|\| …}`, hint `linkByEmailSocial`; `overview.ts`: `"authority"` for Google, `false` for LinkedIn; providers, account-rules and translations tests pass |

**Overall:** not met: the rule holds and its tests fail under mutation, but SPEC.md's Data section names a non-existent audit event (`auth.sso_refused`; the code uses `auth.sso_failed`).

## Task 3 — The linking rule for social providers (adversarial)

Witnessed: 2026-11-29 19:17 EST, by a fresh agent (adversarial). Commit: 506bc630. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's tests pass on SQLite | no | confirmed | `pnpm exec vitest run services/sso-sign-in.test.ts actions/sso.db.test.ts actions/test-sign-in.db.test.ts repositories/oidc-provider-type.test.ts` → 4 files, 168 passed |
| 2 | The same database tests pass on PostgreSQL, MySQL and MariaDB | no | can't check here | no servers started; the commit adds no query (planner logic only, repositories unchanged); left to CI's `database.yml` |
| 3 | Google links an existing `gmail.com` / `googlemail.com` account by email, whatever *link by email* and the domains say | no | confirmed | unit `links %s` and `decides by authority…`; db `links a gmail.com account by email`; probe `Bob@GMAIL.COM` → link; mutation M3 (social branch off) → 17 failures |
| 4 | Lookalike and odd addresses can't claim a Google account | no | confirmed | probe: `bob@gmail.com.` → `invalid_email`; Cyrillic `gmаil`, fullwidth `＠` → `non_ascii_email`; `"bob@gmail.com"@evil.com` → `invalid_email`; `bob@xn--gmil-6na.com`, `bob@x.gmail.com`, `bob@gmail.com.evil.com`, `bob%gmail.com@evil.com` → `not_authority` |
| 5 | `hd` counts only when it is exactly the address's domain | no | confirmed | unit no `hd`, another, parent → `not_authority`; db matching and missing; probe `acme.com.`, `eu.acme.com`, `""` → `not_authority`; mutation M2 (parent accepted) → 1 failure |
| 6 | `hd` is read only as a non-empty string, lowercased | no | confirmed | `oidc-provider-type.ts:299-300`; its test: `" Acme.COM "` → `acme.com`, an array → null, `""` → null |
| 7 | `hd` counts only for a preset that allows it | no | partly | `oidc-presets.ts:318` checks `preset.authority.hostedDomain`, but mutation M4 (drop it) → 93 passed: no preset has `hostedDomain: false`, so no test catches it |
| 8 | Only Google can be the authority, so `hd` is trusted only from Google | no | not met | `isAuthorityFor` and `planSsoSignIn` never look at the issuer; `type.parse` keeps any issuer under `google-account`, and a preset change needs no retest; probe: `google-account`, issuer `https://idp.attacker.example`, `ceo@victim.com` with `hd=victim.com` → `link` |
| 9 | A Google account with a `yahoo.com` address never links; a new one is created by 191's rules | no | confirmed | unit → `not_authority`; db: existing refused, links `["credential"]`, new `dan@yahoo.com` signs in; `domain_not_allowed` and `creating_off` apply |
| 10 | LinkedIn never links by email, whatever the domain or `hd` | no | confirmed | `authority: null`; unit gmail, acme with `hd`, linkedin.com → `not_authority`; db refuses with `why: not_authority` |
| 11 | A social provider never links an existing root account by email, even as the authority | no | confirmed | `sso-sign-in.ts:136`, before authority; unit and db cover it; probe LinkedIn root → `root_not_linked`; mutation M1 → 3 failures |
| 12 | A root is signed in by a social provider only through a link root made from Account (SPEC Edge cases, Decision 3) | no | partly | any known link signs root in (`sso-sign-in.ts:99-104`); a link made by email while a user still signs in after promotion: matches PLAN ("unless already linked"), not the spec's Edge case and Decision 3; the owner decides |
| 13 | `not_authority` and `root_not_linked` are in `SsoNotAllowed`, *Test sign-in*'s words and the audit log | no | confirmed | `sso-sign-in.ts:56-57`; `test-sign-in.ts:63-64` asserted exactly; `sso.ts:253` writes `why` to `auth.sso_failed`; both keys in en, fr, pt |
| 14 | Company providers are unchanged, root linking included (106's decision 9) | no | confirmed | `git show 506bc630 -- services/sso-sign-in.ts`: the `else` branch keeps the old lines; unit and db confirm; earlier tests pass |
| 15 | A malformed preset id can't turn a provider social, or social back to company | no | confirmed | `checkPreset` (`services/identity-providers.ts:121-124`) stores anything outside `[a-z0-9-]` as `other`; probe `Google-Account`, `google_account` → company rules, failing safe |

**Overall:** not met: the authority doesn't depend on the issuer being Google's (row 8), a root signs in through a link it didn't make on purpose (row 12, owner's decision), and the `hostedDomain` flag has no test (row 7).

Owner, 2026-11-29, on row 12: **keep the link** (a link that already exists signs in, root or not); SPEC Scope, Edge cases, Decision 3 and MVP §9.5 and §15 reworded. Row 8: the authority now counts only while the provider's issuer is exactly the preset's (`isAuthorityFor`), with unit and db tests. Row 7: a unit test of a preset whose authority ignores `hd`.

## Task 3 — The linking rule for social providers (re-check 1, adversarial)

Witnessed: 2026-11-29 20:49 EST, by a fresh agent (adversarial). Commit: daa3e1fc. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's tests pass on SQLite | no | confirmed | `pnpm exec vitest run services/sso-sign-in.test.ts actions/sso.db.test.ts actions/test-sign-in.db.test.ts repositories/oidc-provider-type.test.ts` → 4 files, 171 passed |
| 2 | The same database tests pass on PostgreSQL, MySQL and MariaDB | no | can't check here | no servers started; no query added (planner and preset logic only); left to CI's `database.yml` |
| 3 | Google links an existing `gmail.com` / `googlemail.com` account by email, then signs in through the link | no | confirmed | unit `links %s`, db `links a gmail.com account by email, then signs in by the link`; probe `bob@googlemail.com`, `bob@GoogleMail.Com` → `link` |
| 4 | The authority counts only while the issuer is exactly `https://accounts.google.com` | no | confirmed | `oidc-presets.ts:319` strict `issuer !== preset.issuer`; 20 issuer variants (spaces, `\n`, trailing `/`, case, `:443`, trailing dot, `http:`, `/.`, `#`, `?`, zero-width space, array, `new String`, path, `""`, null, undefined, 0) → `not_authority`; only the exact string links |
| 5 | Mutation: the issuer check is tested | no | confirmed | M5 (drop the line) → 2 fail (unit, db); M6 (URL-normalised, case-folded) → 1 unit fails |
| 6 | A token can't claim Google's issuer without being Google's | no | confirmed | discovery at `https://accounts.google.com/.well-known/openid-configuration` (no `discoveryUrl`); `oauth4webapi` checks the document's issuer and the token's `iss` exactly; `parse` trims what root types |
| 7 | Changing a provider's preset after it's created doesn't grant the authority | no | confirmed | planner reads `preset` and `config.issuer` from the same stored row the token was verified against (`sso.ts:278`, `:315`); a provider moved to `google-account` keeps its issuer → `not_authority` |
| 8 | *Test sign-in* applies the same rule | no | confirmed | `test-sign-in.ts:116` calls `planSsoSignIn` with the default presets; db test passes and fails under M1 |
| 9 | `hd` counts only when it is exactly the address's domain | no | confirmed | `acme.com` → `link`; `acme.com.`, `acme.com `, `eu.acme.com`, parent, `gmail.com` on `bob@yahoo.com` → `not_authority` |
| 10 | `hd` counts only for a preset that allows it | no | confirmed | new unit test; M4 (drop `preset.authority.hostedDomain`) → 1 failure |
| 11 | A Google account with a `yahoo.com` address never links; a new one is created by 191's rules | no | confirmed | db: `not_authority`, links `["credential"]`, new `dan@yahoo.com` signs in; probe `bob@gmail.co` → `not_authority`, `bob@gmail.com@evil.com` → `invalid_email` |
| 12 | LinkedIn never links by email, even under its own issuer | no | confirmed | `linkedin` with `https://www.linkedin.com/oauth`, `bob@gmail.com` / `bob@linkedin.com` with `hd=linkedin.com` → `not_authority` |
| 13 | A social provider never links a root account by email, even as the authority | no | confirmed | `sso-sign-in.ts:138` before authority; probes → `root_not_linked`; M1 → 4 failures |
| 14 | A link that already exists signs in, root or not (owner, 2026-11-29) | no | partly | behaviour holds (linked root → `sign_in`; disabled → `refuse/disabled`), but refusing every linked root leaves all 112 tests of the three files passing: no test pins it |
| 15 | `not_authority` and `root_not_linked` in `SsoNotAllowed`, *Test sign-in*'s words and the audit log | no | confirmed | `sso-sign-in.ts:56-57`; `test-sign-in.ts:63-64`; `why` on `auth.sso_failed`; `messages/{en,fr,pt}/admin.json:696-697`; SPEC Data names `auth.sso_failed` |
| 16 | Company providers unchanged, root linking included, and no issuer rule for them | no | confirmed | unit "leaves company providers as they were"; probe Workspace preset, foreign issuer, root `root@acme.com` → `link` |
| 17 | SPEC, MVP §9.5 and §15 "Web sign-in" agree | no | confirmed | SPEC Scope, Edge cases, Acceptance, Decision 3 and MVP.md:1006 agree; MVP.md:647 says "never a root account" (the issuer rule isn't named there, an omission) |

**Overall:** not met: no test pins the owner's rule that an existing link signs in a root (row 14). Also noted: 191's overview showed *Its own addresses* for a Google-preset provider under another issuer (fails safe; fixed to say *No*), and *Test sign-in* reads the provider twice (on-screen only, nothing written).

## Task 3 — The linking rule for social providers (re-check 2, adversarial)

Witnessed: 2026-11-29 20:53 EST (database servers 21:09 EST), by a fresh agent (adversarial). Commit: 8376352b + working-tree diff (`root_not_linked`'s words in `apps/web/messages/{en,fr,pt}/admin.json`; WITNESS.md, PLAN.md). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's tests pass on SQLite | no | confirmed | `pnpm exec vitest run services/sso-sign-in.test.ts actions/sso.db.test.ts actions/test-sign-in.db.test.ts repositories/oidc-provider-type.test.ts account-rules.test.tsx` → 5 files, 181 passed; `providers.test.tsx admin-audit/summary.test.ts` → 41 passed |
| 2 | The same database tests pass on PostgreSQL, MySQL and MariaDB | no | confirmed | servers started by the coordinator (`pnpm test:db:up`); `pnpm test:db:{postgres,mysql,mariadb} -- src/server/domains/identity/actions/sso.db.test.ts` → exit 0, 56 passed on each; `… -- src/server/domains/identity/actions/test-sign-in.db.test.ts` → exit 0, 16 passed on each; each log names its server |
| 3 | Google links an existing `gmail.com` / `googlemail.com` account by email, whatever *link by email* and the listed domains say | no | confirmed | probe: `Bob@GMAIL.COM` → `link`, a moderator's `m@gmail.com` → `link`; `linkByEmail: true`, domains `["yahoo.com"]`, existing `a@yahoo.com` → `not_authority`; M11 (social branch off) → 21 failures |
| 4 | The authority counts only while the issuer is exactly the preset's own | no | confirmed | `oidc-presets.ts:319` strict `!==`; `https://accounts.google.com/`, `accounts.google.com`, LinkedIn under Google's issuer → `not_authority`; M5 → 2 fail (unit, db) |
| 5 | Lookalike addresses can't claim a Google account | no | confirmed | `a@gmail.com.`, `"x@evil.com"@gmail.com` → `invalid_email`; earlier IDN, Cyrillic and `@`-smuggling probes ran on the same planner code (only the `isAuthorityFor` call changed since) |
| 6 | `hd` counts only when it is exactly the address's domain, and only from the ID token | no | confirmed | `oidc-provider-type.ts:299-300` reads `claims.hd` from the validated claims; `A@ACME.COM` with `acme.com` → `link`; subdomain, `gmail.com` on yahoo → `not_authority`; M2 → 1 fails; M10 (hd ignored) → 3 fail |
| 7 | `hd` counts only for a preset that allows it | no | confirmed | `oidc-presets.ts:322`; M10 fails "reads hd only for a preset whose authority allows it" |
| 8 | A Google account with a `yahoo.com` address never links; a new one is created only under 191's rules | no | confirmed | db test passes; probe new → `create`, `createsAccounts: false` → `creating_off`, listed only → `domain_not_allowed`, `needsApproval` → `create_pending`, pending account → `refuse/disabled` |
| 9 | LinkedIn never links by email, whatever the domain or `hd` | no | confirmed | `authority: null`; `a@acme.com` with `hd=acme.com` → `not_authority`; M9 (give LinkedIn `gmail.com`) → db test fails |
| 10 | A social provider never links a root account by email, even as the authority | no | confirmed | `sso-sign-in.ts:138` before the authority; `r@gmail.com`, ` R@Gmail.com `, `r@acme.com` with `hd`, LinkedIn → `root_not_linked`; M1 → 4 failures |
| 11 | A link that already exists signs in, root or not (owner, 2026-11-29); a disabled or unverified linked root is refused | no | confirmed | `sso-sign-in.ts:96-102`; linked root → `sign_in`, disabled → `refuse/disabled`, unverified → `unverified_email`; M7 (refuse every linked root) → 2 fail (unit, db) |
| 12 | `not_authority` and `root_not_linked` in `SsoNotAllowed`, *Test sign-in*'s words and the audit log | no | confirmed | `sso-sign-in.ts:56-57`; `test-sign-in.ts:63-64` asserted word for word; `why` on `auth.sso_failed`; `messages/{en,fr,pt}/admin.json:696-697` |
| 13 | 191's overview says *Its own addresses* for Google only under Google's issuer, *No* for LinkedIn or another issuer | no | confirmed | `overview.ts:69-75`; the test's `https://Accounts.Google.com` → `false`; M8 → 1 failure |
| 14 | The provider form shows *link by email* off and disabled for a social preset, with the reason | no | confirmed | `ProviderForm.tsx` `checked={!social && …}`, `disabled={social \|\| …}`, `linkByEmailSocial`; `providers.test.tsx` checks both social presets against `keycloak` |
| 15 | Company providers unchanged, root linking included (106's decision 9), no issuer rule for them | no | confirmed | `sso-sign-in.ts:142-147` keeps the old lines; Workspace preset, root `r@acme.com` → `link` |
| 16 | Production can't swap in other presets | no | confirmed | `app/api/auth/sso/callback/[id]/route.ts:14` calls `completeSsoSignIn(request, id)` with no options, so the default `oidcPreset` is used |

**Overall:** met: Google links by email only as the authority under its own issuer, LinkedIn never links by email, root is never linked by email but signs in through an existing link, company providers are unchanged, every guard tested fails a test under mutation, and the database tests pass on SQLite, PostgreSQL, MySQL and MariaDB. Remarks: a company preset root sets up with `gmail.com` listed still links a root's `gmail.com` account (106's decision 9, kept on purpose); `root_not_linked`'s audit words ("it wasn't linked from Account") are accurate but "it isn't linked to this provider" would be more exact; task 2's LinkedIn issuer differs from the spec's Scope (waiting on the owner's LinkedIn check).

## Task 3 — The linking rule for social providers (re-check 3, database servers)

Witnessed: 2026-11-29 21:06 EST, by a fresh agent (blind). Commit: 8376352b + working-tree diff (WITNESS.md, and `apps/web/messages/{en,fr,pt}/admin.json`'s `root_not_linked` words, which neither file reads). Machine: macOS 27.2.1 (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `sso.db.test.ts` passes on PostgreSQL 15 | no | confirmed | `pnpm test:db:postgres -- src/server/domains/identity/actions/sso.db.test.ts` → exit 0, "Tests 56 passed (56)", none skipped |
| 2 | `test-sign-in.db.test.ts` passes on PostgreSQL 15 | no | confirmed | `pnpm test:db:postgres -- src/server/domains/identity/actions/test-sign-in.db.test.ts` → exit 0, "Tests 16 passed (16)" |
| 3 | `sso.db.test.ts` passes on MySQL 8.4 | no | confirmed | `pnpm test:db:mysql -- …/sso.db.test.ts` → exit 0, "Tests 56 passed (56)" |
| 4 | `test-sign-in.db.test.ts` passes on MySQL 8.4 | no | confirmed | `pnpm test:db:mysql -- …/test-sign-in.db.test.ts` → exit 0, "Tests 16 passed (16)" |
| 5 | `sso.db.test.ts` passes on MariaDB 10.11 | no | confirmed | `pnpm test:db:mariadb -- …/sso.db.test.ts` → exit 0, "Tests 56 passed (56)" |
| 6 | `test-sign-in.db.test.ts` passes on MariaDB 10.11 | no | confirmed | `pnpm test:db:mariadb -- …/test-sign-in.db.test.ts` → exit 0, "Tests 16 passed (16)" |
| 7 | `sso-sign-in.test.ts` needs no database | no | confirmed | imports vitest, models, the `SsoRepository` type and `planSsoSignIn`, no `createTestDb`; `pnpm exec vitest run src/server/domains/identity/services/sso-sign-in.test.ts` → "Tests 42 passed (42)" |

**Overall:** met. With re-check 2's rows, every claim of task 3 is confirmed.

## Task 4 — Two-factor after a social provider

Witnessed: 2026-11-29 21:24 EST, by a fresh agent (blind). Commit: 1c45a294. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | After a social provider, the callback opens 105's second step (no session) when the account has two-factor on | no | confirmed | `sso.ts:333-345` `startSession(…, { twoFactor: social })`, a `challenge` redirects to `/sign-in/two-factor`; `better-auth-sso-session.ts:59-90` writes the `2fa-` and `2fa-attempts-` rows and the signed `two_factor` cookie, no session; test "asks for the code before any session…" (`sessions()` = 0); mutation `twoFactor: social` → `false` → 4 of 6 fail |
| 2 | A session exists only after a right code; a wrong code opens nothing | no | confirmed | after the right TOTP one session, audit `auth.signed_in` {via "sso", provider "google", twoFactor "totp"} and `auth.sso_signed_in`; "refuses a wrong code" → 0 sessions; probes: disabled between the steps → refused, 0 sessions; cookie replayed → refused |
| 3 | Without two-factor on, a social sign-in opens a session straight away | no | confirmed | test "signs in straight away without two-factor on"; the plugin branches only on `twoFactorEnabled` (`better-auth-sso-session.ts:59`) |
| 4 | A company provider still skips two-factor | no | confirmed | only two presets are `social` (`oidc-presets.ts:227,257`); test "still skips two-factor after a company provider"; mutation `twoFactor: true` → it fails |
| 5 | The second step's session is a provider's: 24 hours, never extended (106) | no | confirmed | the plugin sets the signed `dont_remember` cookie; Better Auth's `verify-two-factor.mjs:33` `createSession(…, !!dontRememberMe)`, `session.mjs:172` skips the refresh; the test checks ≤ 24 h + 1 min; dropping the cookie in the plugin → it fails |
| 6 | 200's check accepts a provider's second step by the `2fa-provider-` row, and refuses one with neither row | no | confirmed | `better-auth.ts:211-228`; `isTwoFactorChallenge` excludes the prefix; ignoring `viaProvider` → 2 fail; accepting with neither row → "a pending step needs its own row" fails |
| 7 | Under *Root only*, a provider's second step still finishes; the `2fa-provider-` row holds the provider id and expires with the challenge | no | confirmed | `two-factor.ts:405-410`; its test passes and fails under mutation; row written with the challenge's `expiresAt`, consumed at `better-auth.ts:221` |
| 8 | db tests pass on all three dialects | no | confirmed | `sso.db.test.ts` → 62 passed on SQLite, PostgreSQL, MySQL and MariaDB |

**Overall:** met. Remarks: with two-factor, someone disabled between the decision and the session reaches the code page and is refused there (the comment at `sso.ts:339` described only the other path); the provider's last sign-in is recorded when the challenge opens.

## Task 4 — Two-factor after a social provider (adversarial)

Witnessed: 2026-11-29 21:45 EST, by a fresh agent (adversarial). Commit: 1c45a294. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | With two-factor on, a Google sign-in goes to the second step and opens no session before it | no | confirmed | `sso.db.test.ts` → 62 passed on SQLite, PostgreSQL, MySQL, MariaDB; redirect `/sign-in/two-factor?next=%2Fitems`, no session; mutation `twoFactor: false` → 4 of 6 fail |
| 2 | LinkedIn gets the same second step | no | confirmed | probe F (LinkedIn, `secretPost`, a linked 2FA account) → `/sign-in/two-factor`, 0 sessions, SQLite and PostgreSQL; no committed LinkedIn test (same `kind === "social"` line) |
| 3 | Without two-factor on, a social sign-in signs in straight away | no | confirmed | its test; dropping the `twoFactorEnabled` condition → it fails |
| 4 | A company provider still skips two-factor | no | confirmed | its test; `twoFactor: true` always → it fails; an unknown preset falls back to `other` (company) |
| 5 | A session exists only after a right code: wrong code, replay, or no `2fa-provider-` row opens nothing | no | confirmed | tests pass; probe D replay → `expired`, 0 sessions; ignoring the row in the hook → 2 fail; the cookie is signed and the `2fa-` row holds the user id |
| 6 | A password challenge still gets 200's password check | no | confirmed | probe I: a password first step writes no `2fa-provider-` row, so the fingerprint check runs; probe H: password challenge under Root only → refused; the prefix exclusion in `isTwoFactorChallenge` has no test (no password is known in the callback) |
| 7 | Attempts and lockout hold for a provider's challenge | no | confirmed | probe C: 5 wrong → `wrong_code`×5, then the right code → `too_many`, 0 sessions |
| 8 | An account disabled between the steps gets no session | no | confirmed | probe B → `refused`, 0 sessions |
| 9 | Under Root only a provider's second step finishes; the audit says `via: "sso"` and the provider, then `auth.sso_signed_in` | no | confirmed | its test; removing `!viaProvider &&` → it fails |
| 10 | The session the second step opens lasts 24 hours | no | not met | probe A: the browser drops `ronne.dont_remember` before the second step → `expires_at` = 720 h; Better Auth reads the lifetime from the request's cookie |
| 11 | That session is never extended | no | partly | probe A2: with the mark, not extended; without it, extended to 720 h; probe A3: a company provider's session (106) does the same, so inherited from 106 |
| 12 | No `dont_remember` mark left behind spoils a later password sign-in | no | confirmed | probe G: an abandoned social first step, then a password sign-in with Remember me → the mark cleared, 720 h, no `via: "sso"` |
| 13 | The second-step page works for a provider's challenge in the browser | no | can't check here | no end-to-end run (task 7 covers it) |

**Overall:** not met: the session's 24 hours rest on a cookie the browser sends back (row 10); "never extended" too, inherited from 106 (row 11). Also observed: the second step still finished after root turned the provider off between the steps.

Fixed after this pass: `session.create.before` caps a provider's second-step session at 24 hours on the server; a provider turned off since the first step refuses the second; both with db tests. Row 11 is 106's (every provider session), raised with the owner.

## Task 4 — Two-factor after a social provider (re-check 1, adversarial)

Witnessed: 2026-11-29 21:45 EST, by a fresh agent (adversarial). Commit: de1e200a (checks 1c45a294 and 8c99d4c4). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | With two-factor on, a Google sign-in goes to the second step and no session exists before it | no | confirmed | probe S → `/sign-in/two-factor`, 0 sessions (SQLite, PostgreSQL, MySQL); `pnpm exec vitest run sso.db.test.ts two-factor-sign-in.db.test.ts` → 94 passed; `pnpm test:db:{postgres,mysql,mariadb} -- …/sso.db.test.ts` → 64 passed each |
| 2 | LinkedIn gets the same second step and the same cap | no | confirmed | probe AL (LinkedIn, `secretPost`, linked account, `dont_remember` dropped) → no session before the code, then one of 24.0 h, audit `{via:"sso",provider:"linkedin",twoFactor:"totp"}`; no committed LinkedIn test |
| 3 | Without two-factor, a social sign-in opens its session straight away; a company provider skips two-factor | no | confirmed | committed tests pass; probe S: company provider with two-factor on → `/`, 1 session of 24.0 h |
| 4 | The second step's session is at most 24 hours when created, whatever the cookies | no | confirmed | probes: `dont_remember` dropped (TOTP and backup code) → 24.0 h (720 h at 1c45a294); forged unsigned `dont_remember` → 24.0 h; a Remember-me password challenge then a social one in the same browser → 24.0 h; same on PostgreSQL and MySQL; disabling the cap at `better-auth.ts:207` → its test fails |
| 5 | The cap leaves password sign-ins alone: Remember me stays 30 days | no | confirmed | probe P: Remember me with two-factor → 720 h; P2 without → 24 h; G: abandoned social step then a Remember-me password challenge → 720 h, no `via`; capping every `/two-factor/verify-*` → 2 tests fail |
| 6 | A password challenge can't pass as a provider's, or the reverse | no | confirmed | X2: social challenge replaced by a password one, Root only → `refused`; the `2fa-provider-` row is keyed by the signed cookie's identifier only the SSO plugin writes (`better-auth-sso-session.ts:76`); `/two-factor/verify-*` isn't served over HTTP (`HTTP_ENDPOINTS` = `/get-session`, `/ok`) |
| 7 | Under Root only, a provider's second step still finishes | no | confirmed | committed test; a password challenge still refused under Root only |
| 8 | A provider turned off or deleted between the steps refuses the second step | no | confirmed | committed test on all four databases; probes: off → `refused`; deleted → `refused`; off, root, Root only → `refused`; `two-factor.ts:411` → `if (false)` → its test fails; checked when the code arrives (off then on again → `ok`), as Root only is |
| 9 | An account disabled between the steps gets no session | no | confirmed | probe B → `refused`, 0 sessions (3 dialects) |
| 10 | Attempts and replay hold for a provider's challenge | no | confirmed | probe C: 5 wrong → `wrong_code`×5, then right → `too_many`, 0 sessions; D: replay after success → `expired` |
| 11 | Extending the session later without `dont_remember` (#337) | no | confirmed | out of this task by the owner's decision of 2026-11-29; SPEC.md:109-113 records the inherited limit and links #337 |

**Overall:** met. Remarks: SPEC's "since the first step" reworded to "while root has the provider off" (checked when the code arrives); no committed test for LinkedIn's second step, the backup-code path under the cap, or a deleted provider (probes cover them); the provider-on check runs before the verify, the same window Root only has.

## Task 5 — Account › Sign-in methods

Witnessed: 2026-11-29 22:05 EST, by a fresh agent (blind). Commit: e99bd286. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The db tests pass on SQLite | no | confirmed | `pnpm exec vitest run sign-in-methods.db.test.ts account.test.tsx templates.test.ts password-writers.test.ts` → 4 files, 93 passed |
| 2 | The same db test passes on PostgreSQL, MySQL and MariaDB | no | confirmed | `pnpm test:db:postgres\|mysql\|mariadb -- src/server/domains/identity/actions/sign-in-methods.db.test.ts` → 11 passed on each |
| 3 | Linking after the password attaches the subject whatever its email, signs nobody in, audited `auth.provider_linked` `{via: "account", provider}` | no | confirmed | sign-in-methods.db.test.ts:132 (provider email `someone-else@yahoo.com`, sessions unchanged, audit matched) |
| 4 | A subject already linked to another account is refused (`linked_to_another`), changing nothing | no | partly | one after the other: test :179, and removing the guard fails it; at the same time: probe `probe-link-race.db.test.ts` on PostgreSQL, two accounts linking one subject together → 10/10 rounds both `{ok:true}`, 2 rows; `linkProvider` locks only the user's row and `account(provider_id, account_id)` has no unique index |
| 5 | Link mode finishes only in the browser of the account that started it | no | confirmed | test :189 (no session, or Bob's → `error=expired`, no rows); `sso-link.ts` compares `current.userId` with the state's |
| 6 | Re-authentication is refused with a wrong password | no | confirmed | test :149 → `wrong_password`; `reauthenticate` counts it toward the limit |
| 7 | Re-authentication is refused with a wrong or empty code, and a used TOTP code is spent | no | confirmed | test :157; removing the code check fails it |
| 8 | With no password, linking needs a sign-in through a linked provider within 10 minutes | no | confirmed | test :202 (an hour back → `not_fresh`; now → `linked=linkedin`) |
| 9 | Unlinking works while the password remains, audited `auth.provider_unlinked`, and the credential row is never unlinked | no | confirmed | test :261; `unlink` returns false for `credential` |
| 10 | Unlinking the last way in is refused, with a password Root only keeps out and a provider that's off not counted | no | confirmed | tests :283, :302, :322; removing the check fails 3 |
| 11 | Unlinks are one at a time per account (the user's row held) | no | confirmed | `unlinkProvider` runs `trx.lockUser` before counting; not raced here |
| 12 | `provider_linked` and `provider_unlinked` are queued in 189's outbox, naming the provider | no | confirmed | test :351 → `mail_outbox` rows, body "with Google."; removing the link's notice fails it |
| 13 | Google's link by its own address at sign-in sends `provider_linked`; a company provider keeps `sso_linked` | no | partly | `sso-sign-in.ts:221-223` picks by `kind`; no test covers the social branch |
| 14 | `account.test.tsx` renders the section | no | confirmed | account.test.tsx:265-302 |
| 15 | The callback's refusals name the provider on the page | no | not met | `sso-link.ts` refusals carry no `provider`; the page reads "That  account is linked to someone else's account here…"; the render test passes `provider` itself |
| 16 | All screen text is in the three languages | no | confirmed | `account.methods` 30 keys in en/pt/fr; both mails in all three; `messages.parity.test.ts` → 55 passed |
| 17 | The audit events are registered and summarised | no | confirmed | `audit-event.ts:38-39`; `summary.ts:250-251`; the sentences fixture |

**Overall:** not met: two accounts linking one subject at once both succeed (row 4); the callback's refusals show a blank provider name (row 15); Google's `provider_linked` at sign-in has no test (row 13). Minor: `?linked=` or `?unlinked=` echoed any text from the address.

## Task 5 — Account › Sign-in methods (adversarial)

Witnessed: 2026-11-29 22:05 EST, by a fresh agent (adversarial). Commit: e99bd286. Machine: macOS (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The db tests cover link, a subject linked elsewhere, unlink, the last way in, wrong password or code, on all four databases | no | confirmed | `pnpm exec vitest run …/sign-in-methods.db.test.ts src/features/account/account.test.tsx` → 35 passed; `pnpm test:db:{postgres,mysql,mariadb} -- …/sign-in-methods.db.test.ts` → 11 passed each |
| 2 | Those tests fail without the checks | no | confirmed | removing the session check and `linked_to_another`, or making a wrong password or code pass, or the `last_way` guard → 5 tests fail |
| 3 | Link mode finishes only in the browser and account that started it | no | confirmed | the state is server-side, used once (`takeState`); `finishLink` compares the session's user (`sso-link.ts:37`); the `link` field is never in the address |
| 4 | A replayed state does nothing | no | confirmed | P2: the same callback twice at once → one link, one audit row, all 4 databases |
| 5 | A provider turned off between start and callback links nothing | no | confirmed | P1 → `error=unavailable`, all 4 databases |
| 6 | Re-authentication can't be skipped | no | confirmed | P8 backup code once only, the enabling TOTP refused; P6 12 wrong → `rate_limited`, then right refused; P7 11-minute-old no-password session → `not_fresh`; `hasPassword` read on the server |
| 7 | A second subject of one provider for one account is `already_linked` | no | confirmed | P3, all 4 databases |
| 8 | A subject linked to another account is refused, also when two links finish at once | no | not met | P5: Alice and Bob link one subject together → SQLite one row; PostgreSQL, MySQL, MariaDB **2 rows**; locks only on each user's row, no unique index |
| 9 | Two unlinks at once can't remove both ways in | no | confirmed | P4 on PostgreSQL → one ok, one refused; without `lockUser` both ok; no repository test covers it |
| 10 | Unlink counts the password under Root only only for root, not a provider that's off, never the password row | no | confirmed | tests and P9 |
| 11 | No open redirect through the page's address; the forms resist CSRF | no | can't check here | no redirect from the query (read); server actions check Origin, cookies SameSite (no server run); `?provider=` text shown raw in errors (escaped) |
| 12 | `account.test.tsx` renders the section | no | confirmed | account.test.tsx:250-336 |
| 13 | The notices reach 189's outbox; screen and mail text in pt and fr | no | confirmed | db test; 30 keys each, none English; `pnpm exec vitest run src/i18n` → 420 passed |
| 14 | Without a password, linking only within 10 minutes of a linked provider's sign-in | no | partly | P7 holds; sessions are only made by the SSO and change-password endpoints; Better Auth's own endpoints not checked |

**Overall:** not met: one subject linked to two accounts in a race on the three servers (row 8); rows 11 and 14 left open. Also: no test for two unlinks at once; the code spent before checking the provider is on.

Fixed after these passes: `linkProvider` holds the provider's row (the lock a sign-in through it takes) before the user's, with a db test of two links at once that fails without it on PostgreSQL; the callback's answers carry `provider`, and the page names only the instance's own providers (`names`), else "the provider"; linking checks the provider is on and not linked before re-authenticating; db tests for two unlinks at once and Google's `provider_linked` at sign-in; a render test for text from the address.

## Task 5 — Account › Sign-in methods (re-check 1, adversarial)

Witnessed: 2026-11-29 22:30 EST, by a fresh agent (adversarial). Commit: c5dca81f. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The db tests cover link, a subject linked elsewhere, unlink, the last way in, a wrong password or code, on all four databases | no | confirmed | `pnpm exec vitest run …/sign-in-methods.db.test.ts src/features/account/account.test.tsx …/sso.db.test.ts` → 37 passed; `pnpm test:db:{postgres,mysql,mariadb} -- …/sign-in-methods.db.test.ts` → 14 passed each |
| 2 | Two links of one subject to two accounts at once leave one row | no | confirmed | the db test passes on all 4; removing `trx.lockProvider` (scratch, PostgreSQL) → it fails, probe Q1 `rows 2` |
| 3 | A page link racing a sign-in's link by email (same subject) leaves one row | no | confirmed | Q1, 6 rounds × 4 databases, both orders → `rows 1`; the loser gets `error=linked_to_another&provider=google` |
| 4 | A page link racing a sign-in that creates by email (same subject) leaves one row | no | confirmed | Q2, 6 rounds × 4 → `rows 1`; without the lock, PostgreSQL → `rows 2` |
| 5 | One account gets no second subject of a provider, page link racing a sign-in by its own address | no | confirmed | Q4 → `not_allowed`, one row; Q4b, 4 rounds × 4 → one row, the page link `already_linked` |
| 6 | No deadlock between link (provider, then user), unlink (user) and sign-ins (provider) | no | confirmed | Q3: link, unlink, two sign-ins at once, 5 rounds × 4 databases → all fulfilled |
| 7 | Two unlinks at once can't remove both ways in | no | confirmed | db test on all 4; commenting out `lockUser` → it fails on PostgreSQL and MySQL |
| 8 | Linking checks the provider is on and not linked before re-authenticating | no | confirmed | `sign-in-methods.ts:79-80`; removing it → "spends no code…" fails |
| 9 | Re-authentication can't be skipped | no | confirmed | db tests on 4 databases; Q6: a passwordless account's `enableTwoFactor`/`disableTwoFactor`/`verifyTOTP` → refused, sessions unchanged |
| 10 | Without a password, linking only within 10 minutes; no Better Auth endpoint makes a fresh session | no | confirmed | Q5: a refreshed 11-minute-old session keeps `created_at` → `not_fresh`; the refresh writes only `expiresAt`/`updatedAt` (`session.mjs:201`); only `/get-session` and `/ok` over HTTP (`better-auth.ts:90`); the other session makers need a password |
| 11 | The Link and Unlink forms resist CSRF | no | confirmed | by reading: Next's action handler aborts when Origin ≠ Host (`action-handler.js:434-456`), no `serverActions.allowedOrigins`; the session cookie is SameSite=Lax; a cross-site POST has no session → `not_signed_in` |
| 12 | The page names only the instance's own providers | no | confirmed | `account.test.tsx` "names only the instance's own providers" |
| 13 | Text from the address can't change what the notices say | no | not met | `linked`/`unlinked`/`provider` = `constructor`, `toString`, `__proto__`, `hasOwnProperty` → `methods.names[id]` returns an `Object.prototype` member, and the notice shows the raw key `account.methods.linked` |
| 14 | The callback's answers name the provider | no | confirmed | db test `?error=linked_to_another&provider=google`; Q1 on all 4 |
| 15 | Google's link by its own address at sign-in sends `provider_linked` | no | confirmed | `sso.db.test.ts` test; reverting to `sso_linked` fails it |
| 16 | All screen text in the three languages | no | confirmed | `methods.theProvider` in en/pt/fr; `pnpm exec vitest run src/i18n` → 420 passed |

**Overall:** not met: an address value that names an `Object.prototype` member shows a broken notice (row 13). Also: the fallback "the provider" broke sentences ("That the provider account…").

Fixed after this pass: the page looks names up with `Object.hasOwn`, with a render test of the four built-in names; an unknown provider gets its own messages without a name (`errorsUnnamed`), in the three languages.

## Task 5 — Account › Sign-in methods (re-check 2, adversarial)

Witnessed: 2026-11-29 22:45 EST, by a fresh agent (adversarial). Commit: ab0e2844. Machine: macOS 27.2.1 (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The db tests cover link, a subject linked elsewhere, unlink, the last way in, a wrong password or code, on all four databases | no | confirmed | `pnpm exec vitest run …/sign-in-methods.db.test.ts src/features/account/account.test.tsx …/sso.db.test.ts` → 105 passed; `pnpm test:db:{postgres,mysql,mariadb} -- …/sign-in-methods.db.test.ts` → 14 passed each |
| 2 | Those tests fail without the checks | no | confirmed | dropping `linked_to_another` → 2 fail; the `last_way` guard → 4 fail; an always-true password check → "refuses a wrong password" fails; no `provider_linked` notice → the email test fails |
| 3 | A subject is linked to one account only, also when two links finish at once | no | confirmed | db test on all 4; without `trx.lockProvider` on PostgreSQL → it fails |
| 4 | A page link racing a sign-in through the same provider (link or create by email) leaves one row | no | confirmed | Q1 and Q2, 6 rounds, both orders, all 4 → `rows 1`; the loser `error=linked_to_another&provider=google` |
| 5 | An account gets no second subject of a provider, also racing a sign-in by its own address | no | confirmed | Q4 → `not_allowed`, one row; Q4b, 4 rounds × 4 → one row, `already_linked` |
| 6 | No deadlock between link, unlink and sign-ins at once | no | confirmed | Q3: 5 rounds × 4 databases → all fulfilled |
| 7 | Link mode finishes only in the starting browser and account, and signs nobody in | no | confirmed | R2: no state cookie → `/sign-in?error=expired`; Alice's state with Bob's session → `error=expired`, 0 rows; R1: only `ronne.sso_state` set, session count 1 → 1; all 4 |
| 8 | Subjects differing only in case stay separate | no | confirmed | R3: `Sub-Case` to Alice, `sub-case` to Bob, both linked, all 4 |
| 9 | Unlink keeps the last way in: Root only counts only root's password, a provider that's off doesn't count, the password row can't be unlinked | no | confirmed | R7 on all 4; db tests pass |
| 10 | Two unlinks at once can't remove both ways in | no | confirmed | db test on all 4; without `lockUser` on PostgreSQL → it fails |
| 11 | Re-authentication refuses a wrong password or code, a spent code, and keeps the limit | no | confirmed | R5 on all 4: 4× `wrong_password` then `rate_limited`, the right password too; 20 wrong at once → 4 `wrong_password`, 16 `rate_limited`; R6: one TOTP code for two starts at once → `["ok","used"]`; a backup code once only |
| 12 | Linking checks the provider is on and not linked before spending a code | no | confirmed | `sign-in-methods.ts:74-79`; db test "spends no code…" |
| 13 | Without a password, linking only within 10 minutes; no endpoint makes a fresh session | no | confirmed | R4 on all 4: 9:50 → `ok`, 10:10 → `not_fresh`; Q5 refresh keeps `created_at`; Q6 passwordless two-factor calls refused; `HTTP_ENDPOINTS` only `/get-session` and `/ok` |
| 14 | The notices go to 189's outbox naming the provider; a refused link queues none | no | confirmed | R8 on all 4: outbox `["provider_linked","provider_unlinked"]`, both "with Google." |
| 15 | The Link and Unlink forms resist CSRF and need a session that isn't held | no | confirmed | by reading: Next rejects a mismatched Origin (`action-handler.js:446-456`), no `serverActions.allowedOrigins`; SameSite=Lax; `serverAction` redirects held sessions (`server-action.ts:47-50`) |
| 16 | Text from the page's address can't change what the page says, built-in names included | no | confirmed | the two render tests pass; `id in methods.names` instead of `Object.hasOwn` → the built-in-names test fails; `error` checked against a fixed list |
| 17 | `account.test.tsx` renders the section | no | confirmed | `account.test.tsx:250-330`, 26 passed |
| 18 | All screen text in the three languages, the unnamed errors reading correctly | no | confirmed | `methods.errors` and `methods.errorsUnnamed` 12 keys each in en, pt, fr, the unnamed without `{name}`; `pnpm exec vitest run src/i18n` → 420 passed |

**Overall:** met. Remarks: a spent backup code answers `wrong_code` (a spent TOTP code `used`), still refused; root turning off a person's other provider, or switching to Root only, while they unlink can leave them with no way in, as root doing it one after the other would (within the spec).

## Task 5 — Account › Sign-in methods (re-check 3)

Witnessed: 2026-11-29 22:47 EST, by a fresh agent (blind). Commit: 7418a80b. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's tests pass on SQLite | no | confirmed | `pnpm exec vitest run …/sign-in-methods.db.test.ts src/features/account/account.test.tsx …/sso.db.test.ts` → 105 passed |
| 2 | The db tests pass on PostgreSQL, MySQL and MariaDB | no | confirmed | `pnpm test:db:{postgres,mysql,mariadb} -- src/server/domains/identity/actions/sign-in-methods.db.test.ts` → 14 passed each |
| 3 | Linking after the password attaches the subject whatever its email, audited, nobody signed in | no | confirmed | `sign-in-methods.db.test.ts:132-147`; removing the re-authentication branch → 12 of 14 fail |
| 4 | A subject linked to another account is refused, also when two links finish at once | no | confirmed | tests `:179`, `:191`; dropping the check → 2 fail; dropping `trx.lockProvider` on PostgreSQL → the race test fails |
| 5 | Unlink works and is audited | no | confirmed | test `:306`; `services/sign-in-methods.ts:84-95` |
| 6 | The last way in is refused (Root only, a provider that's off, two unlinks at once) | no | confirmed | tests `:328-416`; dropping the guard → 4 fail; `unlink` never deletes the credential row |
| 7 | Re-authentication refuses a wrong password | no | confirmed | test `:149`; `checkPassword` → `false` makes it fail |
| 8 | Re-authentication refuses a wrong, empty or spent code | no | confirmed | test `:157`; removing the code refusal fails it |
| 9 | Link mode finishes only in the starting browser and account | no | confirmed | `sso-link.ts:37`; test `:234` |
| 10 | Without a password, linking only within 10 minutes of signing in again | no | confirmed | `FRESH_SIGN_IN_MS`; test `:247` on all four databases |
| 11 | The notices are queued in 189's outbox, naming the provider | no | confirmed | test `:419`; removing the link's notice fails it |
| 12 | Google's link by its own address sends `provider_linked` | no | confirmed | `sso-sign-in.ts:222`; always `sso_linked` → its test fails |
| 13 | `account.test.tsx` renders the section | no | confirmed | `account.test.tsx:250-365`, 26 passed |
| 14 | The Unlink button is disabled on the last way in, with the reason | no | partly | the code does it (`SignInMethodsSection.tsx:109`), but removing `disabled={!p.canUnlink}` leaves the tests passing: the regex at `account.test.tsx:290` matches the class `disabled:cursor-not-allowed` |
| 15 | All screen text in the three languages | no | confirmed | `methods` 20 keys, `errors` and `errorsUnnamed` 12 each in en, pt, fr; both mails; `pnpm exec vitest run src/i18n` → 420 passed |

**Overall:** not met: the render test doesn't pin the disabled Unlink button (row 14). Remark: with no password and no linked provider on, the page pointed to sign-in buttons that weren't there.

Fixed after this pass: the render test matches the `disabled=""` attribute (removing `disabled={!p.canUnlink}` now fails it); with no linked provider on, the page asks the person to have their administrator set a password (`askRoot`, three languages), with a render test.

## Task 5 — Account › Sign-in methods (re-check 4)

Witnessed: 2026-11-29 22:53 EST, by a fresh agent (blind). Commit: 74371033. Machine: macOS (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The task's tests pass on SQLite | no | confirmed | `pnpm exec vitest run …/sign-in-methods.db.test.ts src/features/account/account.test.tsx …/sso.db.test.ts` → 106 passed |
| 2 | The db tests pass on PostgreSQL, MySQL and MariaDB | no | confirmed | `pnpm test:db:{postgres,mysql,mariadb} -- src/server/domains/identity/actions/sign-in-methods.db.test.ts` → 14 passed each |
| 3 | Linking attaches the subject, is audited `auth.provider_linked`, and signs nobody in | no | confirmed | test `sign-in-methods.db.test.ts:132-147`; `services/sign-in-methods.ts:121-134` |
| 4 | A subject linked to another account is refused, also when two links finish at once | no | confirmed | tests `:179`, `:191`; removing the `linked_to_another` check → both fail |
| 5 | Re-authentication refuses a wrong password or a wrong code | no | confirmed | tests `:149`, `:157`; replacing `reauthenticate(…)` with `{ ok: true }` → both fail |
| 6 | Link mode finishes only in the starting browser and account | no | confirmed | `sso-link.ts:36`; removing the check → test `:234` fails |
| 7 | Without a password, linking only within 10 minutes of a sign-in through a linked provider | no | confirmed | `actions/sign-in-methods.ts:87`; removing the `!methods.fresh` refusal → test `:247` fails |
| 8 | Unlink works and is audited `auth.provider_unlinked` | no | confirmed | test `:306-326`; `services/sign-in-methods.ts:84-95` |
| 9 | The last way in is refused (Root only, a provider that's off, two unlinks at once) | no | confirmed | tests `:328-416`; removing the guard → 4 fail |
| 10 | The notices are queued in 189's outbox | no | confirmed | test `:419`; removing the `provider_linked` notice → it fails |
| 11 | `account.test.tsx` renders the section | no | confirmed | 27 passed |
| 12 | The Unlink button is disabled on the last way in | no | confirmed | `account.test.tsx:290` matches `\sdisabled=""`; removing `disabled={!p.canUnlink}` → its test fails |
| 13 | With no password and no linked provider on, the page asks for the administrator's help | no | confirmed | `SignInMethodsSection.tsx:57,128`; always `signInAgain` → "asks root for help…" fails |
| 14 | All screen text in the three languages, the mails and audit sentences too | no | confirmed | `askRoot` in `messages/{en,pt,fr}/account.json:155`; `methods` 43 leaf keys each; `provider_unlinked` in all three `mail.json` and `admin.json`; `pnpm exec vitest run src/i18n` → 420 passed |
| 15 | The audit events are registered | no | confirmed | `audit-event.ts:38-39` |

**Overall:** met.

## Task 6 — Brand buttons

Witnessed: 2026-11-29 23:30 EST, by a fresh agent (blind). Commit: 67208614. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The dependency policy covers Google Sans (OFL-1.1, font files only), self-hosted with its licence, from the source it names | no | confirmed | `dependencies.md:18`; `npm pack @fontsource/google-sans@5.3.2` → `files/google-sans-latin-500-normal.woff2` sha256 `7ee2b232…7fa`, the same as the shipped file and `fonts/README.md`; the package's LICENSE matches `OFL.txt`; `vitest run src/app/fonts.test.ts` passes |
| 2 | The third-party notices name the font and the two marks as trademarks, with each guideline's address | no | confirmed | `notices.js:134-151`; `vitest run src/notices.test.js` → 6 passed; the LinkedIn address couldn't be fetched (its site refuses automated reading) |
| 3 | The Google button follows Google's rules (colours per theme, Google Sans Medium 14/20, 12/10/12 padding, the "G" on white, text translated) | no | confirmed | the guidelines read with curl match `tokens.css:78-85,178-184` and `BrandButton.tsx:44-52`; the built CSS and `.next/static/media` carry the classes and the font; pt and fr texts |
| 4 | The LinkedIn button is English, LinkedIn's blue with the white "in", and the hand check of its brand resources recorded in Notes | no | partly | `BrandButton.tsx:54-63` `#0a66c2` both themes, `lang="en"`; PLAN Notes say the hand check is still owed (the owner's action) |
| 5 | Sign-in page: the social buttons together under "Or continue with", after the company providers with 157's marks | no | confirmed | `SignInPage.tsx:116-120`, `ProviderButtons.tsx:24-41`; its test passes |
| 6 | Equal sizes, 40px, 44px on a coarse pointer | no | confirmed | both use `SHAPE` (`h-10 pointer-coarse:h-11 w-full`); dropping `pointer-coarse:h-11` fails its test |
| 7 | Sign-up page: the same buttons, *Sign up with …*, only for social providers that may create accounts | no | partly | `sign-up/page.tsx:32-59`, `signUpProviders`; removing its social filter leaves 281 tests passing |
| 8 | `sign-in.test.tsx` renders both brands in both themes, with accessible names in all three languages | no | confirmed | passes; the dark fill → `#ffffff` fails 1, the pt LinkedIn name → English fails 1 |
| 9 | The sign-up page's tests render both brands in both themes, in all three languages | no | not met | `sign-up.test.tsx` unchanged; only one English `mode="sign_up"` render, no pt or fr, no test of `signUpProviders` |
| 10 | No CSP change and no vendor script | no | confirmed | the app sets no CSP (190 PLAN:122); the test rules out `<script src=`, `accounts.google.com/gsi`, `platform.linkedin.com` |
| 11 | Settings and Account show the brand marks | no | confirmed | `ProviderIcon.tsx:47-49`, used in `IdentityProvidersPanel.tsx:65`, `ProviderForm.tsx:209`, `SignInMethodsSection.tsx:98`; its test passes |
| 12 | All the new screen text is in en, pt and fr | no | confirmed | `auth.brand.*` in all three, same placeholder |
| 13 | The end-to-end sign-in test with the fake provider passes on desktop and phone | no | confirmed | after the builds: `e2e/sso.e2e.ts --project chromium` → 1 passed; `e2e/sso.mobile.e2e.ts --project phone` → 1 passed |

**Overall:** not met: the sign-up side has no tests (rows 7, 9), and the LinkedIn hand check is owed (row 4). Also: in pt and fr LinkedIn's spoken name didn't contain its visible English words (WCAG 2.5.3); `signUpProviders` read an unwritten `creates_accounts` differently from the repository; Google's button follows the company ones (same size).

Fixed after this pass: `signUpProviders` reads an unwritten `creates_accounts` by the repository's rule (106's listed domains), with db tests (social, on, creating accounts only) passing on all four databases; `mode="sign_up"` rendered in en, pt and fr with both brands' tokens; LinkedIn's accessible name starts with the visible English words in every language, with a test. The task's LinkedIn line now says, as the owner chose on 2026-11-29, that the hand check stays owed.

## Task 6 — Brand buttons (re-check 1)

Witnessed: 2026-11-29 23:28 EST, by a fresh agent (blind). Commit: 84c793a5. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The vendors' assets pass the dependency policy checklist: trademarks under guidelines, no package added; Google Sans an allowed OFL font file | no | confirmed | `git show --stat 67208614 84c793a5` → no `package.json` or lockfile change; inline SVG marks; `dependencies.md:18`; `vitest run src/app/fonts.test.ts` passes |
| 2 | The third-party notices name the font and both marks as trademarks, with each guideline's address | no | confirmed | `notices.js:134-151`; `vitest run src/notices.test.js` → 6 passed |
| 3 | The Google button follows Google's rules | no | confirmed | curl of the guidelines matches `tokens.css:81-83,180-182` and `BrandButton.tsx:44-48`; pt and fr texts |
| 4 | The LinkedIn button is English, LinkedIn's blue with the white "in", the owed hand check recorded in Notes | no | confirmed | `BrandButton.tsx:56-62`, `tokens.css:84,183`, `lang="en"`; PLAN Notes say it's owed, as the task now words it |
| 5 | LinkedIn's accessible name starts with its visible English words in every language | no | confirmed | every `brand.linkedin.accessible` branch starts with the English words; changing fr's → 1 failed; hard-coding `mode` → 3 failed |
| 6 | Sign-in page: the social buttons together under "Or continue with", after the company providers | no | confirmed | `SignInPage.tsx:113-121`, `ProviderButtons.tsx:28-41`; its test passes |
| 7 | Equal sizes, 40px, 44px on a coarse pointer | no | confirmed | both use `SHAPE`; its test checks both; the company buttons are 36px |
| 8 | `signUpProviders` lists only social providers on and creating accounts, reading an unwritten `creates_accounts` by the repository's rule | no | confirmed | `password-policy.ts:65-82`; each mutation (null → false, no social filter, no `enabled`, always creating) fails a test |
| 9 | The same on PostgreSQL, MySQL and MariaDB | no | can't check here | no database servers running |
| 10 | Sign-up page: the same buttons, *Sign up with …*, under "Or continue with" | no | confirmed | `sign-up/page.tsx:35,52-57`, by reading |
| 11 | `sign-in.test.tsx` renders both brands in both themes, with names in en, pt and fr | no | confirmed | 5 files, 55 passed; the tokens test reads both theme blocks |
| 12 | The sign-up page's tests render both brands in both themes, with names in en, pt and fr | no | partly | `ProviderButtons mode="sign_up"` rendered in all three, and `signUpProviders` has db tests; but nothing renders the sign-up page: its `mode="sign_up"` → `"sign_in"` leaves `vitest run src` at 7256 passed |
| 13 | No CSP change and no vendor script | no | confirmed | no `Content-Security-Policy` in `apps/web/src` outside tests; no `<script` in the sign-in or sign-up files |
| 14 | The end-to-end sign-in test with the fake provider passes on desktop and phone | no | confirmed | after the builds: `e2e/sso.e2e.ts --project chromium` → 1 passed; `e2e/sso.mobile.e2e.ts --project phone` → 1 passed |

**Overall:** not met: no test renders the sign-up page's buttons (row 12); the servers weren't run (row 9).

Fixed after this pass: the sign-up page's buttons are `features/sign-up/SignUpProviders.tsx` (its wording fixed there), rendered in en, pt and fr in `sign-up.test.tsx` (both brands, "Or continue with", their tokens; nothing without providers); `mode="sign_in"` there fails 3 tests.

## Task 6 — Brand buttons (re-check 2)

Witnessed: 2026-11-29 23:44 EST, by a fresh agent (blind). Commit: 794ce9a2 (the uncommitted task 7 e2e files left out). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | The vendors' assets pass the dependency policy checklist: trademarks under guidelines, no package, Google Sans an allowed OFL font file | no | confirmed | `git diff --stat 8870d37d 794ce9a2 -- '*package.json' pnpm-lock.yaml` → empty; `dependencies.md:18`; the woff2's sha256 `7ee2b232…7fa` matches `fonts/README.md:10`; `vitest run src/app/fonts.test.ts` passes |
| 2 | The third-party notices name the font and both marks as trademarks, with each guideline's address | no | confirmed | `notices.js:134-151`; `vitest run src/notices.test.js` → 6 passed |
| 3 | The Google button is built to Google's rules in light and dark | no | confirmed | curl of the guidelines matches `tokens.css:81-83,180-182`; `BrandButton.tsx:45-50`; `fonts.ts:30-37` weight 500, not preloaded; pt and fr texts |
| 4 | The LinkedIn button is English, LinkedIn's blue with the white "in", the owed hand check in Notes | no | confirmed | `BrandButton.tsx:57-62`, `tokens.css:84-85,183-184`; PLAN.md:130-132 Notes |
| 5 | LinkedIn's accessible name starts with the visible English words in every language | no | confirmed | pt and fr names start with the English words; changing pt's → 2 failed; dropping `lang="en"` → 6 failed |
| 6 | Sign-in page: the social buttons together under "Or continue with", after the company providers | no | confirmed | `SignInPage.tsx:113-121`; `ProviderButtons.tsx:29-41`; `sign-in.test.tsx` passes |
| 7 | Equal sizes, 44px on a coarse pointer | no | confirmed | `SHAPE` (`BrandButton.tsx:11-12`); the built CSS has `pointer-coarse\:h-11` under `pointer:coarse`; dropping it → 1 failed |
| 8 | Sign-up page: the same buttons, *Sign up with …*, under "Or continue with", nothing without providers | no | confirmed | `sign-up/page.tsx:33,53` → `SignUpProviders.tsx:13-20`; `mode="sign_in"` → 3 failed, no "Or continue with" → 3 failed, no empty guard → 1 failed; the page's line itself checked by reading |
| 9 | `signUpProviders` lists only social providers on and creating accounts, on SQLite, PostgreSQL, MySQL and MariaDB | no | confirmed | SQLite passes; `pnpm test:db:{postgres,mysql,mariadb} -- src/server/domains/identity/actions/password-policy.db.test.ts` → 14 passed each |
| 10 | `sign-in.test.tsx` renders both brands in both themes, with names in en, pt and fr | no | confirmed | 4 files, 57 passed; both `[data-theme]` blocks checked; the dark Google fill → `#ffffff` fails 1 |
| 11 | The sign-up page's tests render both brands, both themes' tokens, names in en, pt and fr | no | confirmed | `sign-up.test.tsx:126-160`; the mutations in rows 5 and 8 fail it |
| 12 | The CSP is unchanged and no vendor script loads | no | confirmed | no `Content-Security-Policy` outside tests; no `accounts.google.com/gsi`, `platform.linkedin.com` or `<Script` in `apps/web/src` |
| 13 | Settings and Account show the brand marks | no | confirmed | `IdentityProvidersPanel.tsx:65`, `ProviderForm.tsx:209`, `SignInMethodsSection.tsx:98`; `providers.test.tsx` → 35 passed |
| 14 | The end-to-end sign-in test with the fake provider passes on desktop and phone | no | confirmed | after the builds: `e2e/sso.e2e.ts --project chromium` → 1 passed; `e2e/sso.mobile.e2e.ts --project phone` → 1 passed |

**Overall:** met. Remarks: no unit test covers `sign-up/page.tsx:53` placing the buttons (task 7's e2e may); SPEC's "The assets" still said "static assets from the vendors' downloads" (reworded: built to each brand's rules).

## Task 7 — End to end with the fake provider

Witnessed: 2026-11-29 23:54 EST, by a fresh agent (blind). Commit: f191abb9. Machine: macOS 27.2.1, Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | "Both shards' projects" means chromium, phone, phone-webkit and tablet, and the flow is wired to each | no | confirmed | `.github/workflows/e2e.yml:88` runs `pnpm test:e2e --shard=N/2` over every project; `playwright.config.ts`: chromium ignores `*.mobile.e2e.ts`, the three others match only them; both files call `socialFlow` |
| 2 | The fake provider plays the Google preset: from its card, with its mark and steps, the fake's issuer, turned on | no | confirmed | `social.ts:63-90`; passes in every run below |
| 3 | A new account is created through the Google brand button and signed in | no | confirmed | `social.ts:93-98`; `pnpm exec playwright test e2e/social.e2e.ts e2e/your-data.e2e.ts e2e/sso.e2e.ts --project chromium` → 3 passed |
| 4 | An existing account is refused, and the link-by-email box is off | no | confirmed | `social.ts:73`, `:101-106` → `/sign-in?error=not_allowed` and its message, in all four projects |
| 5 | The person links Google on Account › Sign-in methods with password and code, whatever email it uses there | no | confirmed | `social.ts:109-133`: two-factor on, the link form, the fake's email changed first, `?linked=<id>` and its notice |
| 6 | Later sign-ins go through the link and ask for the two-factor code | no | confirmed | `social.ts:136-144`: `/sign-in/two-factor`, then signed in, the provider listed; by reading for the skipped-two-factor case |
| 7 | The e2e file passes on chromium | no | confirmed | after the builds → 3 passed (17.5s) |
| 8 | The mobile file passes on phone, phone-webkit and tablet | no | confirmed | `pnpm exec playwright test e2e/social.mobile.e2e.ts e2e/sso.mobile.e2e.ts e2e/two-factor.mobile.e2e.ts --project phone --project phone-webkit --project tablet` → 9 passed |
| 9 | The flow leaves no provider on for later tests, by its clean-up | no | confirmed | later files with a plain `name: "Sign in"` passed after it; with the clean-up off (scratch copy), two-factor and your-data failed with "strict mode violation … resolved to 2 elements" |
| 10 | Each project has its own root and member, the roots made root | no | confirmed | `e2e/users.ts` (users, names, `E2E_ROOTS`), `e2e/mobile.ts` maps; every run signed in as root |

**Overall:** met. Remark: a CI retry after a failure late in the flow probably can't pass (the member's two-factor is on from the first attempt); recorded in PLAN Notes.

## Task 8 — Authentication sub-tabs

Witnessed: 2026-11-30 00:25 EST, by a fresh agent (blind). Commit: 48a27ae. Machine: macOS 27 (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Six sub-tabs, each at its own address (Overview at the bare tab address) | no | confirmed | `sections.ts:5-11`, `authHref` `:21-22`; `page.tsx:54` passes `section`; `AuthenticationTab.tsx:217-240`; probe `zz-probe-192.e2e.ts`: each URL shows its panel and `aria-current` |
| 2 | Each sub-tab renders only its own panels | no | confirmed | `pnpm exec vitest run admin-settings.test.tsx sections.test.ts account-rules.test.tsx sign-up-form.test.tsx providers.test.tsx src/i18n` → 513 passed; rendering every panel fails "splits Authentication into sub-tabs…" |
| 3 | An unknown `section` falls back to Overview | no | confirmed | falling back to `providers` fails 4 tests; probe `section=nope` → Overview |
| 4 | Works without JavaScript | no | confirmed | probe with `javaScriptEnabled: false`: each of the six links loads its panel |
| 5 | An old address with an anchor lands on the sub-tab that holds it | no | confirmed | probe with JS: each panel anchor → its sub-tab; `#sign-in-methods` stays; without JS stays on Overview (as documented); no repository test of `SectionFromAnchor` (a remark) |
| 6 | The account rules' `#self-registration` row reaches its panel | no | confirmed | `overview.ts:48`; `account-rules.test.tsx:73,177`; probe clicked it → `section=accounts#self-registration` |
| 7 | The overview rows link to the right place | no | confirmed | Sign-in methods has no links; provider rows go to provider pages (`overview.ts:65`) |
| 8 | Provider pages' Back reaches the Providers sub-tab | no | partly | `ProviderPage.tsx:66` `authHref("providers")`; probe confirms; but no test checks it (reverting the href passes every test) |
| 9 | Every other link or redirect into the tab lands on the right sub-tab | no | confirmed | the settings tab → Overview; Delete provider → `section=providers` (scim and identity-providers.mobile e2e); `test-sign-in.ts:114` → providers (no test); sign-up's password blocker → `section=passwords#password-sign-in`; the rest go to provider pages; saves only revalidate; Help links leave the app |
| 10 | All screen text in the three languages | no | confirmed | `settings.authSections` in en, pt, fr; `src/i18n` tests pass |
| 11 | The phone sweep's page list has the sub-tabs, and the sweep passes | no | confirmed | `e2e/pages.ts:238-243`; `mobile-sweep.mobile.e2e.ts identity-providers.mobile.e2e.ts --project phone` → 16 passed |
| 12 | The e2e files that open the tab pass with the new addresses | no | confirmed | token-policy, two-factor-hold, audit, scim, social, sso on chromium → 8 passed |

**Overall:** not met: no test checks the provider page's Back link (row 8). Remarks: nothing tests `SectionFromAnchor` or `test-sign-in.ts:114`'s fallback; an anchor on a non-Overview sub-tab for another sub-tab's panel isn't moved (no link builds one).

Fixed after this pass: `admin-settings.test.tsx` renders Add provider's page and checks Back's `section=providers` link; the old-anchor rule is `anchorTarget` in `sections.ts`, tested, and `SectionFromAnchor` uses it.

## Task 8 — Authentication sub-tabs (re-check 1)

Witnessed: 2026-11-30 00:21 EST, by a fresh agent (blind). Commit: 861ae923. Machine: macOS 27 (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Six sub-tabs, each at its own address (Overview at the bare tab address) | no | confirmed | `sections.ts:5-12`, `authHref` `:21-22`; `page.tsx:54`; `AuthenticationTab.tsx:217-240`; probe → each address shows its panel with one `aria-current` |
| 2 | Each sub-tab renders only its own panels | no | confirmed | `pnpm exec vitest run admin-settings.test.tsx sections.test.ts account-rules.test.tsx sign-up-form.test.tsx src/i18n` → 480 passed; rendering every panel fails its test |
| 3 | An unknown `section` falls back to Overview | no | confirmed | `sections.ts:18`; fallback `"providers"` → 4 tests fail; probe `section=nope` → Overview |
| 4 | Works without JavaScript | no | confirmed | probe with `javaScriptEnabled: false`: all six links load their panels |
| 5 | An old address with an anchor lands on the sub-tab that holds it | no | confirmed | `anchorTarget` `sections.ts:31-36` used by `SectionFromAnchor.tsx:14-16` on Overview; `sections.test.ts` (`return null` fails it); probe: each panel anchor → its sub-tab; without JS stays on Overview, as documented |
| 6 | The account rules' `#self-registration` row reaches its panel | no | confirmed | `overview.ts:48`; mutation to `"overview"` → 2 tests fail; probe |
| 7 | The overview's links point to the right place | no | confirmed | provider rows → provider pages; Sign-in methods has no links; `SignUpForm.tsx:149`'s anchor is on the same sub-tab |
| 8 | Provider pages' Back reaches the Providers sub-tab | no | confirmed | `ProviderPage.tsx:66`; `admin-settings.test.tsx:269-277`; mutation → it fails; probe |
| 9 | Every other link or redirect into the tab lands on the right sub-tab | no | confirmed | `grep -rn "tab=authentication\|authHref(" src e2e`: each lands as listed; Help links leave the app |
| 10 | All screen text in the three languages | no | confirmed | `settings.authSections` in en, pt, fr; `src/i18n` tests pass |
| 11 | The phone sweep's page list has the sub-tabs, and the sweep passes | no | confirmed | `e2e/pages.ts:237-243`; `mobile-sweep.mobile.e2e.ts identity-providers.mobile.e2e.ts --project phone` → 16 passed (a first try hit EADDRINUSE starting a server; the retry passed) |
| 12 | The e2e files that open the tab pass | no | confirmed | token-policy, two-factor-hold, audit, scim, sso, social on chromium → 8 passed |

**Overall:** met. Remark: no unit test fails when `SectionFromAnchor` is dropped from the tab (the probe checks the wiring; the Done when asks no test).

## Task 9 — A password for accounts without one, then two-factor

Witnessed: 2026-11-30 09:06 EST, by a fresh agent (blind). Commit: 86d6bb7. Machine: macOS (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Within 10 minutes of a provider sign-in, an account without a password can set one | no | confirmed | `vitest run sign-in-methods.db.test.ts` → 18 passed; `pnpm test:db:{postgres,mysql,mariadb}` → 18 each |
| 2 | A stale session is refused and nothing written | no | confirmed | `> FRESH_SIGN_IN_MS` → `not_fresh`; freshness off fails its test |
| 3 | The password rules apply, a refusal writes nothing | no | confirmed | `too_short` and `mismatch` tested; `too_long` from the shared rule, untested here |
| 4 | Written holding the account's row; 200's writers test lists it | no | confirmed | `trx.lockUser` then the identity repository's `setPassword`; `password-writers.test.ts` passes; a second call → `has_password` |
| 5 | Audited `user.password_set`, `via: "account"` | no | confirmed | its test; renaming the action fails 2; the sentence in 3 languages |
| 6 | 189's notice `password_set` queued, with a template | no | confirmed | its test; removing it fails; en, pt, fr |
| 7 | The links and the sessions stay | no | confirmed | the same cookies work after; Google signs in again |
| 8 | db tests cover turning two-factor on with the new password | no | partly | works (probe confirms), but the test stops at `startTwoFactor` |
| 9 | Refused for an account a SCIM-enabled provider manages | no | confirmed | its test; removing the check fails it |
| 10 | "Managed" means a live `scim_users` row of a provider with SCIM on | no | confirmed | `scimManaged`; no test of a tombstone or SCIM off |
| 11 | A SCIM-managed account may not link a social provider | no | not met | refused on the Account page, but Google signing in by email still links it: managed `alice@acme.com`, `hd=acme.com` → signed in, links `["credential","google"]`; `planSsoSignIn` has no `scimManaged` check |
| 12 | Two-factor page: set a password first, with the link; SCIM-managed keeps the company's words | no | confirmed | `TwoFactorPanel.tsx`; `account-security.test.tsx` covers both |
| 13 | Render tests cover the two pages' new words in three languages | no | not met | Two-factor covered; Sign-in methods' new words (the form, `managedNote`, `passwordSetDone`, the five errors) untested |
| 14 | All screen text in the three languages | no | confirmed | key comparison en against pt, fr; parity tests pass |

**Overall:** not met: a SCIM-managed account still gets a social link by email at sign-in (row 11); no render tests for Sign-in methods' new words (row 13); the two-factor test never turns it on (row 8); no test of the `scimManaged` limits.

## Task 9 — A password for accounts without one, then two-factor (adversarial)

Witnessed: 2026-11-30 09:20 EST, by a fresh agent (adversarial). Commit: 86d6bb70. Machine: macOS 27 (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | An account with no password can set one within 10 minutes of a linked provider's sign-in | no | confirmed | 127 passed; P2 → `{ok:true}`, then a password sign-in → `{ok:true, twoFactor:true}` |
| 2 | A session over 10 minutes old is refused | no | confirmed | its test; M2 fails it; other session makers need a password first (P6) |
| 3 | The rules: 12 to 128 characters, both fields matching | no | partly | `too_short`, `too_long`, `mismatch` work; but 100 emoji (200 UTF-16 units) → `{ok:true}`, then `startTwoFactor` throws "Password too long" and sign-in → `invalid_credentials` (P4, all four dialects) |
| 4 | Written holding the row; the writers test lists it | no | confirmed | P3: two sets at once → one `ok`, one `has_password`, one row, one audit, all four dialects; M5 (no `lockUser`) fails no test |
| 5 | Audited `user.password_set`, `via: "account"` | no | confirmed | its test; P3 one row |
| 6 | 189's notice queued | no | confirmed | its test; M4 fails it |
| 7 | The links and sessions stay | no | confirmed | P2: two browsers both signed in after |
| 8 | Two-factor can then be turned on | no | confirmed | P2: start then confirm → `ok:true`, all four dialects (the repository test never confirms) |
| 9 | Refused (`managed`) for a SCIM-managed account | no | confirmed | its test; M1 fails it; P5: tombstone → false, inactive live → true, SCIM off → false |
| 10 | A SCIM-managed account can't link a social provider | no | not met | P1 (managed `carol@gmail.com`) and P1b (`erin@acme.com`, `hd=acme.com`) → signed in and linked, all four dialects; `sso-sign-in.ts:134-145` lacks the check |
| 11 | No session, disabled, or an account with a password is refused | no | confirmed | P5, P6 |
| 12 | The Two-factor page's words in three languages; SCIM-managed keeps the company's | no | confirmed | `account-security.test.tsx` |
| 13 | Those words are true for every account without a password | no | partly | "Google or LinkedIn made it" also shows for a company provider's account without SCIM |
| 14 | Render tests of Sign-in methods' new words | no | not met | none |
| 15 | The task's tests pass on the servers | no | confirmed | 18 passed on each |

**Overall:** not met: a SCIM-managed account still gets a Google link and a session by email (row 10); no render tests for Sign-in methods' new words (row 14); a long emoji password is accepted here but sign-in and two-factor refuse it (row 3). For the owner: root's Reset password gives a SCIM-managed account a password with no SCIM check.

Fixed after these passes: `planSsoSignIn` refuses a social provider's link to a SCIM-managed account (`scim_managed`, with *Test sign-in*'s and the audit's words), unit and db tests; `validatePassword` refuses over 128 UTF-16 units too, tested; render tests of Sign-in methods' new words in en, pt, fr, and of the fresh sign-in it needs first; the two-factor test turns it on; tests of a tombstone and of SCIM off, and of two sets at once; the Two-factor notice says the account "was made when you first signed in with a provider".

## Task 9 — A password for accounts without one, then two-factor (re-check 1)

Witnessed: 2026-11-30 09:24 EST, by a fresh agent (blind). Commit: d5739263 (clean tree). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | An account with no password can set one within 10 minutes of a linked provider's sign-in | no | confirmed | 6 task files → 209 passed; "sets one within 10 minutes…" writes the credential row |
| 2 | A stale session is refused, nothing written | no | confirmed | 11 minutes → `not_fresh`; freshness off fails it |
| 3 | The rules (12 to 128, UTF-16 units too; both fields match), a refusal writes nothing | no | confirmed | `too_short`, `mismatch` in the db test; `password.ts:15`, `models.test.ts`; removing the UTF-16 check fails it; all 9 setters call `validatePassword` |
| 4 | Written holding the row; the writers test lists it | no | confirmed | `sign-in-methods.ts:180` `lockUser`; `setPassword`'s `forUpdate`; `password-writers.test.ts` → 3 passed; two sets → one `ok`, one `has_password` |
| 5 | Audited `user.password_set`, `via: "account"` | no | confirmed | its test; `via: "admin"` fails it; words in en, pt, fr |
| 6 | 189's `password_set` notice queued | no | confirmed | its test; removing it fails; templates in en, pt, fr |
| 7 | The links and sessions stay | no | confirmed | Google signs in again; the cookies still work |
| 8 | Two-factor can then be turned on | no | confirmed | start then confirm → `ok`, `two_factor_enabled` true |
| 9 | Refused (`managed`) for a SCIM-managed account | no | confirmed | its test; removing the check fails it |
| 10 | "Managed" means a live `scim_users` row of a provider with SCIM on | no | confirmed | both `scimManaged` queries; tombstone and SCIM-off test; dropping `scim_enabled_at` fails it |
| 11 | No social link for a SCIM-managed account on the Account page | no | confirmed | `linkable` empty; `linkProvider` → `managed` |
| 12 | No social link by email at sign-in (`scim_managed`) | no | confirmed | `sso-sign-in.ts:141`; `sso.db.test.ts` → `why: scim_managed`, links unchanged; removing it fails 2 tests; words in en, pt, fr |
| 13 | Two-factor page: set a password first; SCIM-managed keeps the company's words | no | confirmed | `TwoFactorPanel.tsx:83-95`, `security/page.tsx:29`; company words for everyone fails en, pt, fr |
| 14 | Render tests of both pages' words in en, pt, fr | no | confirmed | "offers a first password…" in all three; showing the form when managed fails all three |
| 15 | All screen text in the three languages | no | confirmed | key dump in en, pt, fr |
| 16 | The db tests pass on the servers | no | confirmed | sign-in-methods 20 and sso 66 on each |

**Overall:** met. Remark: a stale set-password session's error said only "link" (reworded to name both).

## Task 9 — A password for accounts without one, then two-factor (re-check 1, adversarial)

Witnessed: 2026-11-30 09:27 EST, by a fresh agent (adversarial). Commit: d5739263. Machine: macOS 27.2.1 (Darwin 27.2), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | An account with no password can set one within 10 minutes of a linked provider's sign-in | no | confirmed | 7 files → 212 passed; servers 20 each; R3: 128 ASCII, 64 emoji, 64 combining accents → set, then two-factor starts and sign-in works, all four dialects |
| 2 | A session over 10 minutes old is refused, nothing written | no | confirmed | `sign-in-methods.ts:183-185`; mutation fails its test |
| 3 | The rules in characters and UTF-16 units, both fields matching | no | confirmed | R3: 65 emoji, 127 ASCII + 1 emoji, 100 emoji → `too_long`, nothing stored; removing the check fails `models.test.ts` |
| 4 | Written holding the row; the writers test lists it | no | confirmed | removing `trx.lockUser` fails the two-sets test on PostgreSQL and MySQL; P3 on four dialects → one `ok`, one `has_password` |
| 5 | Audited `user.password_set`, `via: "account"` | no | confirmed | `via: "web"` fails its test |
| 6 | 189's notice queued | no | confirmed | removing it fails its test |
| 7 | The links and sessions stay | no | confirmed | its test; P2 both browsers signed in |
| 8 | Two-factor can then be turned on, a db test covering it | no | confirmed | the test confirms the code; P2 → password sign-in asks for the code |
| 9 | Refused (`managed`) for a SCIM-managed account | no | confirmed | removing it fails its test; R1 on four dialects |
| 10 | "Managed" means a live row of a provider with SCIM on | no | confirmed | its test; P5 tombstone false, inactive true, SCIM off false; the two queries match |
| 11 | No social link on the Account page | no | confirmed | removing it fails its test |
| 12 | No social link by email at sign-in (`scim_managed`) | no | confirmed | removing it fails 2 tests; P1, P1b, R2 (mixed case) refused on four dialects |
| 13 | The Two-factor page's words | no | confirmed | `TwoFactorPanel.tsx:83-95`; defaults to managed when unknown |
| 14 | Render tests of the two pages' words in three languages | no | confirmed | account.test.tsx and account-security.test.tsx |
| 15 | All screen text in three languages | no | confirmed | parity tests pass |

**Overall:** met. Notes: a Google link made before SCIM took the account over still signs in (SCIM's DELETE disables the account); Change password's "at most 128 characters" message also covers 65 emoji (outside this task).

## Task 10 — The sign-in page: link first, and the organization's providers

Witnessed: 2026-11-30 09:43 EST, by a fresh agent (blind). Commit: 099b6720. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A `not_authority` refusal goes to `error=link_first` | no | confirmed | `sso.ts:354-363`, `fail` uses `extra.shown ?? reason` (`:272`); `vitest run sso.db.test.ts` → 66 passed; `error: reason` fails 5 tests |
| 2 | A `root_not_linked` refusal gives `link_first`, no session, no link | no | confirmed | `sso.db.test.ts:1374-1383`; fails under the same mutation |
| 3 | The audit keeps the reason (`not_allowed`) and the why | no | confirmed | `sso.ts:262-265`; putting `shown` in the audit fails the root test (only it checks `reason`) |
| 4 | Every other refusal keeps `not_allowed` | no | confirmed | domain_blocked, creating_off, domain_throwaway, link_off, scim_managed, linked_to_another…; mapping all to `link_first` fails 15 tests |
| 5 | The same on PostgreSQL, MySQL and MariaDB | no | confirmed | `pnpm test:db:{postgres,mysql,mariadb} -- …/sso.db.test.ts` → 66 passed each |
| 6 | `link_first` is its own code, accepted by the page | no | confirmed | `sso.ts:44-46`, `types.ts:36`, `SignInPage.tsx:65`; removing it fails 3 tests; `link_firstX` shows nothing |
| 7 | The message in the three languages, with the app's own page names | no | confirmed | `auth.json:39` in en, pt, fr; render tests |
| 8 | Both kinds on: *With your organization* over the company providers, *Or continue with* over the social ones | no | confirmed | probe renders `or │ With your organization │ … │ Or continue with │ …`; dropping either heading fails 3 or 7 tests |
| 9 | One kind only: no group heading (social only: just *Or continue with*) | no | partly | the code holds and its test passes, but reverting `every` to `some` at `SignInPage.tsx:118` passes all 33: with both kinds it would show *Or continue with* twice, which `lastIndexOf` doesn't see |
| 10 | The headings in three languages | no | confirmed | `brand.withOrganization` in en, pt, fr; `it.each` passes |
| 11 | The end-to-end refusal shows link first | no | confirmed | after the builds, `e2e/social.e2e.ts --project chromium` → 1 passed (`social.ts:106-107`) |

**Overall:** not met: no test stops the top separator from saying *Or continue with* when both kinds are on (row 9).

Fixed after this pass: the both-kinds render test counts *Or continue with* exactly once; `some` instead of `every` now fails it (3 tests).

## Task 10 — The sign-in page: link first, and the organization's providers (re-check 1)

Witnessed: 2026-11-30 11:02 EST, by a fresh agent (blind). Commit: c61288d8. Machine: macOS 27.2.1, Node v24.0.0.

Scope: row 9 of the last pass (the only one not `confirmed`), and any claim the diff since f8e99d25 touches. `git diff --stat f8e99d25 HEAD` on `sso.ts`, `sso.db.test.ts`, `features/sign-in/` and `messages/` shows changes only to `account.json`, `admin.json` and `errors.json` (later tasks), not `auth.json` or this task's code, so rows 1–8, 10 and 11 stand; `sso.db.test.ts` was rerun on SQLite as a check.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 9 | With both kinds on, *Or continue with* appears only once, over the social group, never as the top separator. One kind only: no group heading (social only: just *Or continue with*) | no | confirmed | `SignInPage.tsx:118` uses `providers.every(...)`. `sign-in.test.tsx:353` counts the social heading exactly once. `vitest run sign-in.test.tsx` → 33 passed. Mutation in a scratch copy, `every` → `some` at `:118` → 3 failed ("heads the organization's and the social ones, in en/pt/fr"); restored, `cmp` identical. |
| 1–4 | Link-first refusals and the `not_allowed` refusals (rows 1–4 of the last pass) | no | confirmed | `sso.ts` and `sso.db.test.ts` unchanged since f8e99d25. `vitest run sso.db.test.ts` (SQLite) → 66 passed |

**Overall:** met: the top separator can no longer say *Or continue with* when both kinds are on without the render test failing; the other rows are unchanged since the last pass.

No bugs found.

## Task 11 — A first password for social accounts only

Witnessed: 2026-11-30 11:05 EST, by a fresh agent (blind). Commit: dc55a022 (checked at HEAD c61288d8, which doesn't touch the task's files). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Only an account whose every linked provider is social, with at least one, may set a first password; any company link is refused with `company`, SCIM or not | no | confirmed | `services/sign-in-methods.ts:44-45` `onlySocial`; `:202` refuses with `company` after `has_password` and `managed`, inside the transaction under `lockUser`. `linkedProviders` includes disabled providers; an unknown preset falls back to `other` (company) |
| 2 | A db test covers a social-only account allowed | no | confirmed | `sign-in-methods.db.test.ts:676-681` (Dan, Google only) → `socialOnly` true, `{ok:true}`; 77 passed on the three task files |
| 3 | A db test covers a company link, no SCIM, refused | no | confirmed | `:647-668` (Carol, `acme` okta) → `company`. Mutation (the `onlySocial` line at `:202` deleted) → 1 failed |
| 4 | A db test covers company plus Google refused | no | confirmed | `:670-675`. Mutation `every` → `some` → 1 failed |
| 5 | The db tests pass on the three servers | no | confirmed | `pnpm test:db:{postgres,mysql,mariadb}` → 21 passed on each |
| 6 | The Two-factor page keeps the company's words, and tells a social-only account to set a password first | no | confirmed | `security/page.tsx:30-31`; `account-security.test.tsx:311-330`. Mutation back to `methods?.managed ?? true` → 1 failed |
| 7 | Sign-in methods offers no password form to a non-social-only account | no | confirmed | `SignInMethodsSection.tsx:161`; `account.test.tsx:377-401` (en/pt/fr). Mutation dropping `methods.socialOnly &&` → 3 failed |
| 8 | Sign-in methods says why, in three languages | no | partly | `companyNote` shown and tested in en/pt/fr. But with a session older than 10 minutes the page also shows `signInAgain` ("…then set a password or link another within 10 minutes."): the block at `SignInMethodsSection.tsx:142` isn't gated on `socialOnly` |

**Overall:** not met: the server refuses correctly, but a company account whose session isn't fresh is told both that it sets no password here and to sign in again to set one (row 8).

Bugs found:
- Two contradicting messages on Sign-in methods (row 8).
- Remark: "social" comes only from the preset's label, which root chooses; root's configuration, so a remark only.

## Task 11 — A first password for social accounts only (adversarial)

Witnessed: 2026-11-30 11:08 EST, by a fresh agent (adversarial). Commit: c61288d8 (task commit dc55a022). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | A social-only account (Google, LinkedIn, or both) may set a first password | no | confirmed | db test (Dan via Google). Probe on SQLite and PostgreSQL: LinkedIn only → ok; Google + LinkedIn → ok |
| 2 | A company link, no SCIM, is refused | no | confirmed | db test (Carol, `acme`). Mutation (the `onlySocial` check removed) → fails |
| 3 | Company plus social is refused | no | confirmed | same test, `hasPassword` false |
| 4 | Edge cases refused: no links, a disabled company provider, an unknown preset, the Workspace `google` preset | no | confirmed | probe on SQLite and PostgreSQL → `company` for each |
| 5 | A deleted company provider's link still counts as the company's | no | partly | `deleteProvider` leaves the `account` row; `linkedProviders` inner-joins `identity_providers`, so the leftover link stops counting → `{ok:true}`. Re-adding a provider with id `acme` brings the link back next to the password |
| 6 | No other path gives a company-linked account a first password | no | confirmed | every `setPassword` caller checked; reset by email refuses accounts without a password; Better Auth routes allow-listed; two-factor needs a password; link and set both hold the user row; PostgreSQL race probe (set + company link together) → `company` |
| 7 | The tests pass on the three servers | no | confirmed | 21/21 on each; SQLite 77 passed |
| 8 | No password form for a company account, and why, in three languages | no | confirmed | `account.test.tsx` en/pt/fr. Mutation (the `socialOnly` gates removed) → 3 failed |
| 9 | Sign-in methods and the server agree in every state | no | partly | company account, `fresh: false` → both `companyNote` and `signInAgain` ("…set a password…") |
| 10 | The Two-factor page keeps the company's words | no | confirmed | `security/page.tsx:31`; test fails under mutation |

**Overall:** not met: the server's rule holds on all three databases, but the page still tells a company account with an old session to set a password (row 9), and a deleted company provider's leftover link stops counting (row 5).

Bugs found:
- Wording contradicts the server (row 9).
- Leftover link after a provider is deleted (row 5).

## Task 12 — Root's Reset password on a SCIM-managed account

Witnessed: 2026-11-30 11:06 EST, by a fresh agent (blind). Commit: 0e13e86f (HEAD c61288d8 doesn't change the task's files). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Without the box, the server refuses; password unchanged, nothing audited | no | confirmed | `services/user-admin.ts:353-354`; db test. Mutation (guard `if (false)`) → fails |
| 2 | With the box, the reset goes through, audited `scimManaged: true` | no | confirmed | `:366-372`; db test. Mutation (spread removed) → fails |
| 3 | An account SCIM doesn't manage resets as before | no | confirmed | tombstone case in the db test. Mutation (always require the box) → 4 tests fail |
| 4 | The same on the database servers | no | confirmed | `pnpm test:db:{postgres,mysql,mariadb}` → 55 passed on each |
| 5 | The dialog shows the warning and a required box only for a managed account, and passes it on | no | confirmed | `UserActionDialogs.tsx:231-245`, `actions.ts:184`. Mutations: `required` removed → 3 locale tests fail; box always shown → fails; box never passed → fails |
| 6 | All screen text in en, pt, fr, render tests in all three | no | confirmed | `admin.json` and `errors.json` keys; `admin-errors.test.ts`; `it.each` over en/pt/fr |

**Overall:** met.

Remarks: the dialog's "managed" (a live link) and the server's (also `scim_enabled_at`) differ when SCIM is turned off; the new error class sat under `CannotModifySelfError`'s doc comment.

## Task 12 — Root's Reset password on a SCIM-managed account (adversarial)

Witnessed: 2026-11-30 11:01 EST, by a fresh agent (adversarial). Commit: 0e13e86f (HEAD c61288d8). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Without the box, the server refuses, password and audit unchanged | no | partly | Tests pass on all four dialects and fail under mutation. But `scimManaged` is read before the user row is locked (the lock is in `setPassword`); SCIM adoption locks the row then adds the link. PostgreSQL probe P4 commits a link between the check and the write → the reset succeeds without the box |
| 2 | With the box, audited `scimManaged: true` | no | confirmed | db test on all four dialects; mutation fails it |
| 3 | An unmanaged account resets as before, no `scimManaged` in the audit | no | confirmed | tombstone case; probe P3 |
| 4 | The UI's "managed" and the server's agree | no | partly | Tombstone and deleted provider agree. SCIM turned off with a live link: the UI shows the warning and box, the server doesn't count it, and the audit drops `scimManaged` |
| 5 | The warning and required box in en, pt, fr, only for a managed account | no | confirmed | render tests; mutation (`required` removed) → 3 fail |
| 6 | The refusal is translated | no | confirmed | `errors.json` ×3, `admin-errors.test.ts` |
| 7 | No other path sets a password on a SCIM-managed account without a confirmation | no | confirmed | every `setPassword` caller checked; `reset-root-password` reaches only roots, which SCIM refuses |

**Overall:** not met: a SCIM adoption committing between the check and the write gets past the box (row 1); the UI and the server disagree when SCIM is off (row 4).

Bugs found:
- Race between the SCIM check and the password write (row 1).
- The UI says managed when SCIM is off (row 4).

## Task 13 — Authentication's sub-tabs as a segmented control

Witnessed: 2026-11-30 11:20 EST, by a fresh agent (blind). Commit: c61288d8. Machine: macOS 27 (Darwin 27.2.0), Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Six sub-tabs as pills, Settings' tabs underlined | no | confirmed | `TabLinks.tsx`; Chromium probe: 9 `underline`, 6 `pills` |
| 2 | The admin settings test checks it | no | confirmed | `admin-settings.test.tsx` → 39 passed |
| 3 | Still links, without JavaScript | no | confirmed | JavaScript off: *Accounts* → `section=accounts`, current |
| 4 | 44px on a coarse pointer, sideways scrolling on a phone | no | confirmed | Pixel 7: heights 44 ×6; strip scrollWidth 564 > clientWidth 378, no page overflow |
| 5 | The phone sweep passes | no | confirmed | `mobile-sweep.mobile.e2e.ts --project phone` → 15 passed |
| 6 | A sub-tab click in Chromium starts a view transition, the highlight slides | no | confirmed | `auth-sub-tabs.e2e.ts` → 1 passed; Settings' *Email* tab → 0 transitions, a pill → 1, with `Authentication-tab-pill` animations 250ms |
| 7 | No animation under reduced motion | no | confirmed | reduced motion → no pill group animation |
| 8 | Without the API the highlight simply moves | no | confirmed | `startViewTransition` undefined → navigation and highlight fine, no errors |
| 9 | A provider's page (Add, Edit) shows them with *Providers* current | no | partly | code covers both; only `provider=new` opened in a browser |

**Overall:** not met: row 9's Edit page was confirmed only from the code.

No bugs found.

## Task 11 — A first password for social accounts only (re-check 1)

Witnessed: 2026-11-30 11:26 EST, by a fresh agent (blind). Commit: f08d1fe8 (fixes 8d1b5e94 and ed160648). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Social-only needs every link social, at least one, and no deleted provider's leftover link; any company link is refused with `company`, SCIM or not | no | confirmed | `services/sign-in-methods.ts:47-48` (`orphans === 0`); checked inside the transaction (`:205`). `orphanLinks` left-joins `identity_providers`, leaves out `credential`. The real delete path removes only the provider row |
| 2 | A db test covers a social-only account allowed | no | confirmed | `sign-in-methods.db.test.ts:684-689` |
| 3 | A db test covers a company link, no SCIM, refused | no | confirmed | `:647-668` |
| 4 | A db test covers company plus Google refused, also after the company provider is deleted | no | confirmed | `:670-683`. Mutation (`orphans === 0 &&` removed) → 1 failed |
| 5 | The db tests pass on SQLite and the three servers | no | confirmed | 59 passed on SQLite; 21 on each server |
| 6 | The Two-factor page keeps the company's words | no | confirmed | `security/page.tsx:31`; a leftover link gets the company's words too |
| 7 | No password form for an account that isn't social-only | no | confirmed | `SignInMethodsSection.tsx:68` `mayChoosePassword`, the form at `:167` |
| 8 | Says why, in three languages, and never also tells a company account to set a password | no | confirmed | `:144-151` `signInAgainToLink` (en/pt/fr, no password mentioned); `account.test.tsx:403-418`. Mutation (forced true) → 1 failed |

**Overall:** met.

No bugs found. Remarks: a leftover link isn't listed, so the person can't unlink it (root acts); `askRoot` still shows when no linked provider is on, consistent with root's reset.

## Task 11 — A first password for social accounts only (re-check 1, adversarial)

Witnessed: 2026-11-30 11:29 EST, by a fresh agent (adversarial). Commit: f08d1fe8. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 5 | A deleted provider's leftover link counts as a company's; a re-added provider finds no password next to it | no | confirmed | `onlySocial` needs `orphans === 0`; the server's check under `lockUser`. db test `:676-683`. Mutations (orphans dropped; 0 passed to the server only) → each fails. Probe on SQLite, PostgreSQL, MySQL and MariaDB, 3/3 each: real disable+delete leaves the link → `company`; an orphan-only account → `socialOnly` false, `company`; a credential row with a null password plus Google → allowed; a case-variant link id → listing and server agree |
| 9 | Sign-in methods and the server agree in every state | no | confirmed | `mayChoosePassword` gates the form and the wording; mutation → 1 failed. Matrix probe (fresh × socialOnly × managed × linkable × enabled, en/pt/fr, 96 renders): the form and "set a password" only for social-only, unmanaged accounts, except `askRoot` (root sets it) |
| 7 | The tests pass on the three servers | no | confirmed | 21 on each; SQLite 64 passed across 4 files |
| 6 | Nothing else decides `socialOnly` or the rule | no | confirmed | grep → only `listSignInMethods` and `setFirstPassword`, both through `onlySocial`; one repository implementation; `password-writers.test.ts` counts the new read |
| 10 | The Two-factor page keeps the company's words with a leftover link | no | confirmed | `security/page.tsx:31`; probe b on four dialects |

**Overall:** met.

No bugs found. Remarks: `linkedProviders` and `orphanLinks` are two reads, so root re-adding a deleted provider in the microseconds between them could slip past (not reproduced); `askRoot` next to the company note; "social" still comes from root's preset.

## Task 12 — Root's Reset password on a SCIM-managed account (re-check 1, adversarial)

Witnessed: 2026-11-30 11:35 EST, by a fresh agent (adversarial). Commit: f08d1fe8 (fix 563e8693). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Without the box the server refuses, and a link SCIM adds meanwhile is seen | no | confirmed | `kysely-identity-repository.ts:738-753` locks the user row, then reads, inside READ COMMITTED. Probe I1 (real `createScimUser`, link held 400 ms): on PostgreSQL, MySQL and MariaDB the reset waited 314–503 ms and was refused. I3: 20 concurrent pairs each → all refused, no errors. Mutation (lock removed): PostgreSQL fails the race test and I1; I3 lets 18 of 20 through. On MySQL `lockRoots`' scan already waits, so only PostgreSQL catches a lost lock |
| 2 | No deadlock against SCIM's transactions | no | confirmed | SCIM: provider then user; reset: roots then user. I2 and I3 → 0 deadlocks on all three servers |
| 3 | With the box, audited `scimManaged: true` | no | confirmed | probe P1; db test on four dialects |
| 4 | Admin › Users and the server agree: SCIM off, tombstone, deleted provider | no | confirmed | SCIM off: both managed, box required (db test `:680-687`; mutation restoring the `scim_enabled_at` join fails it). Tombstone: both unmanaged (mutation dropping `deleted_at` fails it). Deleted provider: the FK cascade removes the link on SQLite, PostgreSQL, MariaDB |
| 5 | An unmanaged account resets as before, no `scimManaged` | no | confirmed | P3; tombstone case |
| 6 | The same on the servers, the race test included | no | confirmed | 56 passed on each; SQLite 54 + 2 skipped |
| 7 | The dialog's warning, box and translations still pass | no | confirmed | the fix touches no UI file; 165 passed across 12 files |

**Overall:** met.

No bugs found. Remarks: the race test catches a lost lock only on PostgreSQL; a comment in `user-admin.db.test.ts:715-717` sits above the wrong test.

## Task 13 — Authentication's sub-tabs as a segmented control (re-check 1)

Witnessed: 2026-11-30 11:29 EST, by a fresh agent (blind). Commit: f08d1fe8. Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 9 | A provider's page (Add, Edit) shows the sub-tabs with *Providers* current | no | confirmed | probe on chromium, phone, phone-webkit: a created provider's Edit page, fresh load → 6 pills, only Providers current; same without JavaScript |
| 9a | `social.e2e.ts` checks the Edit page's sub-tabs | no | confirmed | `e2e/social.ts:79-84`; `--project chromium` → 1 passed |
| 4 | The strip scrolls sideways on a phone, the page doesn't | no | not met | phone-webkit (iPhone 15, 393px): the strip is 566px wide in a 361px grid, page 189px too wide on every Authentication URL; Pixel 7 fine |
| 5 | The phone sweep passes | no | not met | `mobile-sweep.mobile.e2e.ts --project phone-webkit` → "no page scrolls sideways" fails, 21 entries, all `tab=authentication…` |

**Overall:** not met: on WebKit phones the pill strip widens the page instead of scrolling.

Bugs found:
- On WebKit, `w-fit max-w-full` on the pills strip (`TabLinks.tsx`) takes its full content width inside the grid, so every Authentication page scrolls sideways.

## Task 13 — Authentication's sub-tabs as a segmented control (re-check 2)

Witnessed: 2026-11-30 11:44 EST, by a fresh agent (blind). Commit: e50202a8 (fix in ff65d8c5). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | The strip scrolls sideways on a phone, the page doesn't | no | confirmed | `TabLinks.tsx:37` `justify-self-start` for `w-fit`. Probe on Overview, Accounts, `provider=new`: phone-webkit (393px) nav 361 = grid 361, strip 564/359, scrolls to 205, page overflow 0; phone (412px) strip 564/378, page overflow 0 |
| 4a | 44px on a coarse pointer | no | confirmed | six pills 44 on phone, phone-webkit and tablet; 32 on desktop |
| 5 | The phone sweep passes | no | confirmed | after `next build`: `mobile-sweep.mobile.e2e.ts --project phone-webkit` → 15 passed; `--project phone` → 15 passed. At f08d1fe8 the same test failed on phone-webkit |
| 1 | The pills still look like a track on desktop | no | confirmed | chromium 1280px: nav 566 in a 976 grid, 1px border, `rgb(247,249,250)`, radius 6px; tablet 566 in 720; underlined tabs unchanged |
| 1a | The admin settings test still finds pills and underlined tabs | no | confirmed | 39 passed |
| 6 | One pill current, its highlight on it | no | confirmed | on all four projects `aria-current` and the highlight span on the same single pill |
| 6a | A sub-tab click in Chromium starts a view transition | no | confirmed | `auth-sub-tabs.e2e.ts --project chromium` → 1 passed |

**Overall:** met.

No bugs found.

## Task 14 — Documentation

Witnessed: 2026-11-30 11:47 EST, by a fresh agent (blind). Commit: 0be13b38 (marketplace), bbf0b90 (ronne-web-192, branch docs/marketplace-192-social-sign-in). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `pnpm docs:links` finds no difference | no | confirmed | `RONNE_WEB_DIR=../ronne-web-192 pnpm docs:links` → "Compared 41 topics with the website's.", exit 0 |
| 2 | `topics.ts` in both repositories has the new sections | no | confirmed | `apps/web/src/components/help/topics.ts:167,285,286`; ronne-web adds the same three, plus `docsUpcoming` 0.8.0 entries |
| 3 | The inline helpers | no | confirmed | `SignInMethodsSection.tsx:76` → `Help.tsx:295-296`; `ProviderForm.tsx:70-71,95`; 64 passed |
| 4 | The docs build and their tests pass | no | confirmed | `docs:check` exit 0; `tsc` exit 0; `vitest run src/content/docs` → 16 passed |
| 5 | The Google guide matches the app | no | confirmed | `oidc-presets.ts:224-252`, `isAuthorityFor` `:312-323`, `sso-sign-in.ts:136-145`; labels in `admin.json` |
| 6 | The LinkedIn guide matches the app | no | confirmed | `oidc-presets.ts:254-282`; the caveat matches PLAN Notes (task 2 open) |
| 7 | Signing in: buttons, grouping, sign-up words, link first | no | partly | words and `link_first` match; but the docs say the buttons are under *Or continue with*, and with password sign-in *Root only* and only social providers the page shows no heading (`ProviderButtons.tsx:31,44`) |
| 8 | Two-factor after a social sign-in; company providers skip it | no | partly | `account.tsx`, `provider-guides.tsx` and the new paragraph are right; `en/authentication.tsx:200` (pt `:208`, fr `:219`) still says, unqualified, "Two-factor sign-in isn't asked: the provider asks for its own second step." |
| 9 | Sign-in methods: list, Link, refusals, Unlink, last-way guard, emails | no | confirmed | `SignInMethodsSection.tsx:92-232`, `sign-in-methods.ts:57-120`, `sso.ts:28,36`, `two-factor.ts:496-523`; quotes in `account.json`, `mail.json` |
| 10 | A first password only for social-only accounts | no | confirmed | `sign-in-methods.ts:47-48`, `:15,79`; `SignInMethodsSection.tsx:68,137-141`; `TwoFactorPanel.tsx:83-97` |
| 11 | SCIM-managed accounts | no | confirmed | `sso-sign-in.ts:141`, `sign-in-methods.ts:75-77`, `managedNote`. Remark: a root account SCIM manages gets `root_not_linked` first; not covered by the docs |
| 12 | Root's Reset password on a SCIM-managed account | no | confirmed | `admin.json:248-250` match `en/admin.tsx` word for word |
| 13 | Authentication's sub-tabs | no | confirmed | `sections.ts:5-12`; labels `admin.json:1705-1710` |
| 14 | pt and fr say the same and quote the app's messages | no | confirmed | tag counts match; every quoted `<strong>` found in the app's messages except lead-ins, breadcrumbs, vendor labels |

**Overall:** not met: two sentences contradict the app (rows 7 and 8).

Bugs found:
- "Or continue with" isn't always shown (row 7).
- The Authentication page still says two-factor is never asked after a provider (row 8).

## Task 14 — Documentation (re-check 1)

Witnessed: 2026-11-30 11:57 EST, by a fresh agent (blind). Commit: fe937d4d (marketplace), ec6895d (ronne-web-192, branch docs/marketplace-192-social-sign-in). Machine: macOS 27.2.1, Node v24.0.0.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | `pnpm docs:links` finds no difference | no | confirmed | `RONNE_WEB_DIR=../ronne-web-192 pnpm docs:links` → "Compared 41 topics with the website's.", exit 0 |
| 4 | The docs build and their tests pass | no | confirmed | `docs:check` exit 0; `tsc` exit 0; `vitest run src/content/docs` → 16 passed |
| 7 | Social buttons sit under *Or continue with* only when the password form is there too; company buttons first under *With your organization* | no | confirmed | `en/account.tsx:46-49`; app: `SignInPage.tsx:116-121`, `ProviderButtons.tsx:31-33,44-46`; *Root only* with only social providers shows no heading, and the docs no longer claim one. Labels match `auth.json:250-251` in en/pt/fr |
| 8 | Two-factor is asked after a social provider; company providers skip it | no | confirmed | `en/authentication.tsx:200-203` (pt `:207-210`, fr `:218-221`); app: `actions/sso.ts:365-380`, `better-auth-sso-session.ts:59`. No other unqualified sentence in en/pt/fr |
| 14 | pt and fr say the same in the changed paragraphs | no | confirmed | `git show ec6895d`: the same condition and terms in all three |

**Overall:** met.

No bugs found. Remark: with *Root only* and both kinds on, the headings still show above the hidden form; the docs don't contradict it.

## Task 2 — The presets and the OIDC type's options (adversarial)

Witnessed: 2026-12-05 14:31 EST, by a fresh agent (adversarial). Commit: 8fceb9aa. Machine: macOS (Darwin 27.2.0), Node v26.13.1. Scope: task 2 without its real-LinkedIn bullet (moved to task 15, SPEC decision 7).

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 1 | Every preset has `kind` and `authority`: the seven older ones `company` with none; `google-account` `social` with `gmail.com`, `googlemail.com` and `hd`; `linkedin` `social` with none | no | confirmed | oidc-presets.ts:61-309. Probe B3: the whole `[id, kind, authority]` list matches; `linkedin` issuer `https://www.linkedin.com/oauth`, `google-account` `https://accounts.google.com` |
| 2 | `google-account` and `linkedin` carry their steps; *Google Workspace* keeps its label and Internal consent step | no | confirmed | oidc-presets.ts:241-286. `oidc-provider-type.test.ts` "has the nine presets, each with steps" and "gives the social presets their kind and authority…" → pass |
| 3 | The test covers discovery at a separate address, and the type fetches it there | no | confirmed | "fetches discovery at the preset's address" → pass. Mutation M6 (`at` forced to null) → it and probes A1, A2, A4, A5 fail |
| 4 | With a `discoveryUrl`, the document's issuer is still checked exactly against the provider's, at start, at the callback and in Test connection | no | partly | The code holds (oidc-provider-type.ts:149). Probes A1 (another issuer in the document: refused at start, `test().ok=false`), A2, A3 (a redirect refused), A5 (cached at start, wrong at the callback: refused). But mutation M1 (`processDiscoveryResponse(at ? oauth._nodiscoverycheck : url, …)`) leaves all 60 tests passing: "still refuses a document there that names another issuer" fails only later, on the token's `iss` |
| 5 | An ID token whose `iss` differs is refused under a `discoveryUrl`, on every path | no | confirmed | Test sign-in and link mode go through the callback's `run()` → `type.complete` (sso.ts:288-297). Probe A4 (`iss` + "/", upper-case scheme, + "/oauth") each refused. Mutation M7 → the repo test and A4 fail |
| 6 | A `discoveryUrl` must be https (or loopback http) and isn't asked otherwise | no | confirmed | oidc-provider-type.ts:133-136; "refuses a discovery address that isn't https, without asking it" → pass, `fake.requests` empty |
| 7 | The method a preset names is the one sent: body for `client_secret_post`, Basic otherwise | no | confirmed | oidc-provider-type.ts:265-267; the test → pass. Mutation M2 → it, B1 and C1 fail |
| 8 | Each real preset sends what it should | no | confirmed | Probe B1 against a fake taking only Basic, then only the body → `google`, `google-account`, `linkedin` with the body; entra, okta, keycloak, authentik, auth0, other with Basic |
| 9 | Stored settings can't change the token method, PKCE or the discovery address | no | confirmed | `configOf` and `parse` keep issuer, clientId, scopes only (lines 64-70, 218); `checkPreset` limits the id. Probe C1: `pkce:false`, `tokenAuth`, `discoveryUrl` stored → S256 and Basic still sent, the other fake never asked. C2: `parse` keys `[clientId, issuer, scopes]` |
| 10 | PKCE is on unless a preset says `pkce: false`; no shipped preset turns it off | no | confirmed | Lines 232, 271, 322; four PKCE tests pass. Probe B2: all 9 presets send S256. Mutations M4, M5, M5b fail repo tests. M3 (no PKCE when the verifier is missing) survives, low risk: the verifier is kept on the server |
| 11 | Every other preset's tests are unchanged and pass | no | confirmed | `git diff 4ca3e4a5 98796889` on the two test files: only the import and "seven" → "nine". 138 unit and 111 db (SQLite) tests pass |
| 12 | Every other preset's behaviour is unchanged | no | partly | `google` (*Google Workspace*, 106) now sends its secret in the body (`tokenAuth: "client_secret_post"`, oidc-presets.ts:68): a deliberate fix after the owner's real Google sign-in (PLAN Notes), but SPEC.md says *Google Workspace* is unchanged. The other six are unchanged (B1, B2) |

**Overall:** not met: the code holds against every attempt, but no test fails when the document's issuer check is removed on the `discoveryUrl` path (row 4), and SPEC.md doesn't record *Google Workspace*'s change (row 12). Not counted: the fixed-address fetch's `redirect: "manual"` (M8) and the missing-verifier guard (M3) have no test.

Probes: `/private/tmp/claude-501/s/179614107834/scratchpad/192-t2-adv/probe-192-t2.test.ts` (A1–A5, B1–B3, C1–C4).

### Re-check of rows 4 and 12

Witnessed: 2026-12-05 14:32 EST, by a probe re-run. Commit: 8fceb9aa plus the fix (the commit that ticks task 2). Machine: macOS (Darwin 27.2.0), Node v26.13.1.

| # | Claim | In the notes? | Verdict | Evidence (command → what was seen) |
|---|---|---|---|---|
| 4 | With a `discoveryUrl`, the document's issuer is checked exactly | no | confirmed | "still refuses a document there that names another issuer" now also expects `start` refused and `test().ok` false, before any token → 60/60 pass; with M1 applied → that test fails (1 failed, 59 passed); restored |
| 12 | SPEC.md says what changed for *Google Workspace* | no | confirmed | SPEC.md Scope: Google's presets send the secret in the body, *Google Workspace* included, and why; the acceptance criterion says so |

**Overall:** met.

