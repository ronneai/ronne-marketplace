# 196 — Breached-password check

> Milestone: M32 · Depends on: 194, 128, 189, 122 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Web sign-in"), [the dependency policy](../../../policies/dependencies.md) · Standards: [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/) §3.1.1.2, [HIBP Pwned Passwords API](https://haveibeenpwned.com/API/v3#PwnedPasswords)

## Goal

Ronne's password rule follows NIST on length: 12 to 128 characters, no composition rules
(`identity/models/password.ts`). NIST SP 800-63B-4 §3.1.1.2 also says a new password must be
compared against "a blocklist that contains known commonly used, expected, or compromised
passwords", and that a password must be changed when there is evidence it was compromised. Ronne
does neither today. Now that anyone may sign up (190), common passwords matter more.

This feature adds an offline blocklist, bundled with Ronne and checked wherever a password is set.
Root can also turn on Have I Been Pwned's anonymous range check. A password found compromised at
sign-in must be replaced, with 128's hold.

## Scope

**In:**
- **One check, `checkNewPassword`**, in the identity domain, after the length rule. It runs
  wherever a person chooses a password:
  - sign-up (190);
  - Change password (`services/session.ts` `changePassword`);
  - forgot password (194);
  - root's typed password in Create user and Reset password (`services/user-admin.ts`);
  - a first password for an account that signs in through a provider (192's Account › Sign-in
    methods, `services/sign-in-methods.ts`);
  - the root account at setup (`services/root-account.ts`, `setup/run-setup.ts`);
  - `reset-root-password` (`setup/reset-root.ts`).

  Generated passwords (`models/generated-password.ts`) skip it: they are random.
- **The offline blocklist**, refused on a match:
  - **Common and breached passwords** from a permissively licensed list (below), kept only where
    the length is 12 to 128 characters. Shorter ones are refused by the length rule already, which
    keeps the file small.
  - **Context words** (NIST: "the name of the service, the username, and derivatives"):
    - the instance's host name, from its public address (`PUBLIC_URL`; Ronne has no instance name
      of its own), without its port and top-level part: `acme.ronne.dev` gives `acmeronne`,
      `acme` and `ronne`;
    - `ronne`, `ronneai`, `rmk`, `marketplace`;
    - the email's local part, and its domain without the top-level part (joined, and each label);
    - the person's whole name joined, and each part of it.

    Only words of 3 letters or digits or more count. A password matches when, lowercased, with
    digits and punctuation removed from both ends and separators inside ignored, it is one of
    these words or one repeated.
  - **Repeats and runs**: one character, or a unit of up to 4, repeated (`aaaaaaaaaaaa`,
    `abababababab`); a straight run up or down, wrapping at the end (`123456789012`,
    `abcdefghijkl`); a walk along a US keyboard's letter rows or shifted digits (`qwertyuiopas`).
  - Matching ignores letter case and compares after Unicode NFKC, as the length rule counts
    characters.
- **The list file**:
  - `apps/web/src/server/domains/identity/lists/common-passwords.ts` (not `data/`, which `.gitignore` ignores everywhere, as 190's throwaway list found), a module holding one
    string with one entry per line, lowercased, NFKC, deduplicated, sorted. A module, as 190's
    throwaway domains, so the server's bundles always carry it: a `.txt` read at run time is a file
    Next.js's tracing can leave out;
  - a header comment naming the source and its licence, and `common-passwords.source.json` beside
    it with the repository, file, commit and count;
  - made by a script (`pnpm data:common-passwords`) from a pinned commit, never fetched at run time;
  - loaded into a `Set` the first time it's needed;
  - credited in the `THIRD_PARTY_NOTICES` the packages ship (084's `notices.js` lists only pnpm
    dependencies today, so it learns to add vendored data files).
  - The source is SecLists (`danielmiessler/SecLists`, MIT): its
    `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt` (the file the spec first
    named, `10-million-password-list-top-1000000.txt`, under its name since SecLists renamed it;
    46,146 entries of 12 to 128 characters, 675 KB, at commit `98f565d4`), or the largest file in
    that folder the plan's licence check clears. SecLists is MIT as a repository, but its lists
    come from public breach compilations, so the plan checks that nothing in the file's folder says
    otherwise. If something does, another list with a clear permissive licence takes its place
    (owner, 2026-11-20): first the UK National Cyber Security Centre's list of the 100,000 most
    used passwords, published under the Open Government Licence v3 (as permissive as CC-BY-4.0;
    to confirm in the plan's task 2), otherwise a CC0 or CC-BY-4.0 list (data only, §1 of the
    dependency policy). Have I Been Pwned alone, or a list of our own, isn't the fallback: the
    first depends on an outside service, the second protects too little.
  - The bundle checks keep the file under 2 MB.
- **Have I Been Pwned**: a setting on the Authentication tab, *Also check new passwords against Have
  I Been Pwned*, **off by default**.
  - When it's on, the check sends only the first 5 hex characters of the password's SHA-1 to
    `https://api.pwnedpasswords.com/range/{prefix}`, with `Add-Padding: true`. The match is found
    locally among the suffixes returned. A count above 0 refuses.
  - No account, email or address is sent.
  - The request has a 3-second timeout. If it fails, the offline check alone decides (fail open):
    a log event, and a status line beside the setting ("Last check failed: {when}").
  - Turning the setting on is audited, and the privacy note beside it names the service and what
    is sent.
- **The message** in every form: "This password is too common or appears in known data breaches.
  Choose another." Errors go through messages in all three languages (129).
- **At sign-in** (web, and `POST /api/v1/auth/token`), after a right password and before the
  session is handed out:
  - the offline check runs every time;
  - Have I Been Pwned, when it's on, at most once a day per account (`password_checks`).
  - A match sets 128's hold with a reason, `breached`: the person must choose a new password before
    anything else. The hold page says why: "Your password appears in a list of breached or common
    passwords. Choose a new one to continue."
  - It also sends a new security notice kind, `password_found_breached`, through 189's
    `queueSecurityNotice`, and records `user.password_found_breached` in the audit
    log.
  - The API refuses the token as 128 does for any hold, with a message to change the password in
    the web app.
- **128's hold gains a reason**: `root` (root asked for the change, today's meaning) or `breached`.

**Out:**
- **Passwords people already have, checked without a sign-in**: Ronne keeps only Argon2 hashes, so
  it can only check at sign-in, when it has the password.
- **Composition rules, expiry and forced periodic changes**: NIST says "SHALL NOT".
- **Downloading the whole Have I Been Pwned corpus for offline use**: tens of gigabytes. The range
  API covers the instances that want it.
- **A strength meter in the browser**: not needed for the check, and its libraries are large.

## Behaviour

**Eve signs up with `Password1234`.** It is 12 characters, but it's on the list. The form says it's
too common. She chooses a passphrase and goes on.

**Root at `acme.ronne.dev` sets a password of `acmeronne2026`.** That is a context word with digits
at the end, so it's refused.

**Frank signed up last year with a password that later turned up in a breach.** Root has turned on
Have I Been Pwned. Frank signs in; the password is right, and the range check finds it. He lands on
"Choose a new password", with the reason. He also gets an email saying his password was found in a
breach and that he should change it anywhere else he used it.

## Edge cases

- **The list file is missing or damaged** (a broken build): a missing module fails the build; a
  list with too few entries to be the real one makes the server refuse to start, naming the file. A
  password check must not be skipped silently.
- **Have I Been Pwned is slow or blocked by a firewall**: each check waits at most 3 seconds, then
  the offline check alone decides; the status line shows it. A 200 whose body has no
  `SUFFIX:COUNT` line (a captive portal's or a proxy's page) is a failure too (`not_a_range`), never
  a clear answer: nothing is recorded in `password_checks`.
- **The check at sign-in fails** (a database error): the sign-in fails as any database error does,
  and the session Better Auth opened for it ends; the person's other sessions stay. It never lets a
  sign-in through unchecked.
- **Invisible characters and spaces**: a typed password is compared without format characters
  (`\p{Cf}`, such as a zero-width space or a soft hyphen) and spaces at its ends, so they can't slip
  a listed password past the list.
- **An instance with no internet access**: leave the setting off; the offline check works.
- **A password with non-Latin characters**: compared after NFKC, as the length rule counts. A
  name's combining marks (Devanagari vowel signs, the dot of a lower-cased `İ`) stay part of its
  words. Accents aren't folded: `JoseJose2024` passes for José.
- **Root's terminal commands** (`reset-root-password`, the terminal setup) and the web setup's
  root account use only the offline check: settings may not be readable yet (no root has turned
  anything on before the first root exists), and the terminal has no setting of its own.
- **A held person who then signs in with SSO**: the hold is on the account, so it applies to every
  sign-in, as 128's does. Someone with no password left can't be held for one: SSO-only accounts are
  never checked.

## Data

- **`password_checks`**: `user_id` (PK, FK cascade), `checked_at`. When Have I Been Pwned last
  cleared the account's password. Deleted on erasure (103) and on every password change.
- **The hold's reason**: a nullable `password_change_reason` beside 128's flag (`root`, `breached`).
- **Audit events**:
  - `user.password_found_breached` (source: `list`, `context`, `pattern` or `hibp`; never the
    password);
  - `settings.breach_check_changed` for the setting (from and to), as 194's
    `settings.password_reset_changed`: Ronne has no generic `settings.updated`.
- **Nothing about the password leaves the server**, except the 5-character prefix when root turned
  the setting on.

## Documentation

- **Your account** (`account#signing-in`): which passwords are refused, and why a password may have
  to be changed at sign-in.
- **Authentication** (`authentication#overview`): the setting, what it sends, and failing open.
- **Privacy**: a new section, `privacy#outbound`, listing what Ronne sends to outside services:
  this check, and the ones already there (the update check, email, identity providers, the security
  scan's semantic analysis, an external search engine, git repositories, metrics and traces). New section id, so `topics.ts` changes here and in ronne-web.
- **Security** (`security#security`): the password rules, now with the blocklist.
- **Helpers**: the password fields' hint names the rule; the setting's helper.

## Acceptance criteria

- [x] Every place listed in Scope refuses a listed password, a context word and a repeat or run, with
  the message in all three languages; generated passwords are not checked.
- [x] The list file is built by a script from a pinned SecLists commit, filtered to 12–128 characters,
  under 2 MB, credited in the shipped `THIRD_PARTY_NOTICES`, and the server doesn't build or start
  without it.
- [x] With the setting on, a known breached password is refused through the range API with
  `Add-Padding: true` and only the prefix sent (tested against a stub); a timeout falls back to the
  offline check and shows on the tab.
- [x] A listed password at sign-in, or one the range API finds (at most once a day), sets the hold
  with reason `breached`, sends the notice and is audited; the API refuses the token while held.
- [x] `password_checks` is cleared on a password change and deleted on erasure.
- [x] The Documentation and helpers say what the feature does.

## Decisions

1. **An offline list by default, Have I Been Pwned only when root turns it on** (owner, 2026-11-20):
   it keeps the person's safety without sending anything out, and the privacy choice stays with
   root.
2. **Fail open on Have I Been Pwned** (owner, 2026-11-20): an outage of an outside service must not
   stop sign-ups and password changes. The failure is logged and shown on the tab, and the offline
   list always applies.
3. **Keep only 12–128 character entries** (Claude): shorter ones can't pass the length rule, and the
   file stays small enough for the image and the server package.
4. **Check at sign-in and hold** (Claude): NIST says a compromised password must be changed. The
   sign-in is the only time Ronne has the password to check.

## Open questions

None. The list's licence is checked in the plan's task 2.
