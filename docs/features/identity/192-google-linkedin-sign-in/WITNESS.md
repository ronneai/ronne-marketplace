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
