# 192 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it, once the [state witness](../../../knowledge/state-witness.md) met
it ([WITNESS.md](./WITNESS.md)). Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, migrations, deleting data or security checks: it then needs an adversarial pass too.

## Tasks

- [x] **1. Decision.**
  - MVP §15: the "Web sign-in" row names social providers, with linking only by authority and two-factor after them.
  - MVP §15's "Design system" row and `CLAUDE.md` list the brand buttons as the fourth exception.
  - `docs/features/README.md` lists 192 in M32.
  - *Done when:* the three say what this spec says, and `pnpm witness:check` and `pnpm docs:check`
    pass.

- [x] **2. The presets and the OIDC type's options.** [risky]
  - `oidc-presets.ts`: `kind` and `authority` on every preset (`company` and no authority for those
    there today), `google-account` and `linkedin` with their steps.
  - `oidc-provider-type.ts`:
    - a preset's `discoveryUrl`, with the issuer still checked exactly against the discovery
      document and the ID token;
    - the token endpoint authentication method a preset names;
    - PKCE turned off only by a preset that says so.
  - The check with a real LinkedIn app moved to task 15 (owner, 2026-12-05: 192 ships in 0.8.0
    with LinkedIn unchecked, SPEC decision 7).
  - *Done when:*
    - `oidc-provider-type.test.ts` covers discovery at a separate address, an `iss` mismatch
      refused, each authentication method, and PKCE on and off;
    - every other preset's tests are unchanged and pass.

- [x] **3. The linking rule for social providers.** [risky]
  - `services/sso-sign-in.ts`'s `planSsoSignIn`:
    - a social provider links by email only for its authority;
    - Google's `hd` rule;
    - a root account never linked or signed in unless already linked;
    - `not_authority` and `root_not_linked` in `SsoNotAllowed`, *Test sign-in*'s words and the
      audit log;
    - creation through 191's rules for the way in.
  - *Done when:* `sso-sign-in.test.ts` and `sso.db.test.ts` cover:
    - `gmail.com` linking;
    - `hd` matching and not matching;
    - a Google account with a `yahoo.com` address;
    - LinkedIn never linking by email;
    - root refused;
    - company providers unchanged.

- [x] **4. Two-factor after a social provider.** [risky]
  - The callback (`actions/sso.ts`) hands a social sign-in to 105's second step (the existing
    two-factor hold) whenever the account has two-factor on. Company providers skip it as before.
  - *Done when:* db tests cover each case: with two-factor on, without it, and a
    company provider. A session exists only after the second step.

- [x] **5. Account › Sign-in methods.** [risky]
  - The section, the link action with re-authentication (password and two-factor, or a linked
    provider), link mode through the callback, unlink with the last-way-in guard, the audit events
    and 189's security notices.
  - All screen text in the three languages.
  - *Done when:*
    - db tests cover link, a subject linked elsewhere, unlink, the last way refused, and
      re-authentication refused with a wrong password or code;
    - `account.test.tsx` renders the section;
    - the notices are queued in 189's outbox.

- [x] **6. Brand buttons.**
  - Pass the [dependency policy](../../../policies/dependencies.md) checklist for the vendors' button
    assets (trademarks under guidelines, not a package), and add them to the third-party notices.
  - The assets in light and dark. Google: built to its rules with the text translated in Ronne's
    messages (its download is English only; translation is encouraged). LinkedIn: English, built to
    its published colours and "in" mark (owner, 2026-11-29: rather than wait for the hand check of
    its brand resources, which stays owed and is recorded in Notes); its accessible name starts with
    the visible English words (WCAG 2.5.3).
  - The sign-in and sign-up pages: "Or continue with", equal sizes, 44px on a coarse pointer.
  - The CSP test is unchanged.
  - *Done when:*
    - `sign-in.test.tsx` and the sign-up page's tests render both brands in both themes, with
      accessible names in all three languages;
    - the end-to-end sign-in test with the fake provider passes on a phone and a desktop project.

- [x] **7. End to end with the fake provider.**
  - The fake provider (106's decision 13) plays the Google preset. Under the fake's issuer the
    authority never applies (task 3's issuer rule), so linking by `hd` stays with the db and unit
    tests; end to end, an existing address is refused whatever it is.
  - Playwright covers:
    - a new account through a social button;
    - a refusal for an existing account;
    - linking from Account, then signing in through the link with two-factor.
  - *Done when:* the e2e file passes in both shards' projects.

- [x] **8. Authentication sub-tabs.**
  - Admin › Settings › Authentication in six sub-tabs, each its own address
    (`?tab=authentication&section=<id>`), working without JavaScript (`TabLinks`, as the Account
    pages): *Overview* (the sign-in methods summary), *Providers* (identity providers), *Accounts*
    (who may create accounts, self-registration), *Passwords* (password sign-in, forgot password),
    *Two-factor* and *Tokens*. The overview's links, the panels' anchors and the helpers point to the
    right sub-tab; an old address with an anchor lands on the sub-tab that holds it.
  - All screen text in the three languages.
  - *Done when:* the admin settings tests render each sub-tab with only its panels, an unknown
    `section` falls back to *Overview*, every link into the tab (overview rows, the account rules'
    `#self-registration`, provider pages' Back) reaches its panel, and the phone sweep's page list has
    the sub-tabs.

- [x] **9. A password for accounts without one, then two-factor.** [risky]
  - Account › Sign-in methods: **Set a password** for an account that has none, within 10 minutes of
    a sign-in through a linked provider (the proof linking uses); the password rules; written holding
    the account's row (200's writers test lists it); audited (`user.password_set`, `via:
    "account"`); 189's notice; the links and the sessions stay.
  - Refused for an account a SCIM-enabled provider manages (a live `scim_users` row of a provider
    with SCIM on): the company decides how it signs in; the same accounts may not link a social
    provider either.
  - The Two-factor page: an account with no password is told to set one first (on Sign-in methods),
    not that it signs in through its company; a SCIM-managed one keeps the company's words.
  - All screen text in the three languages.
  - *Done when:* db tests cover setting a password (fresh and stale sessions, the rules, a SCIM-managed
    account refused, the audit row and the notice, the links still signing in), turning two-factor on
    with it, and a social link refused for a SCIM-managed account; render tests cover the two pages'
    words in the three languages.

- [x] **10. The sign-in page: link first, and the organization's providers.**
  - A refusal because the provider isn't the address's authority (`not_authority`), or because the
    account is a root's (`root_not_linked`), says so: an account already uses this address; sign in
    to it another way, then link the provider on Account › Sign-in methods. Its own error code
    (`link_first`), the audit keeping the reason.
  - When both kinds are on, the company providers sit under their own heading (*With your
    organization*), the social ones under *Or continue with*.
  - All screen text in the three languages.
  - *Done when:* db tests give `link_first` for both refusals and `not_allowed` for the others; render
    tests show both groups and the message in the three languages.

- [x] **11. A first password for social accounts only.** [risky]
  - Setting a first password (task 9) only for an account whose every linked provider is social
    (Google, LinkedIn), with at least one: an account with any company provider's link keeps the
    company's protection, SCIM or not (owner, 2026-11-30). A link a deleted provider left behind
    counts as a company's, since the provider could be added back with the same id. Its Two-factor page keeps the company's
    words; Sign-in methods offers no password form, and says why.
  - *Done when:* db tests cover a social-only account allowed, an account with a company provider's
    link refused (no SCIM), and one with both refused; render tests cover the two pages' words.

- [x] **12. Root's Reset password on a SCIM-managed account.** [risky]
  - Admin › Users › Reset password, for an account a provider's SCIM manages (a live link, SCIM on
    or off, as Admin › Users shows it): a warning (the password outlives its removal at the
    company) and a box root must tick; without it the server refuses, checking under the user
    row's lock so a link SCIM adds meanwhile is seen. The audit row says root confirmed (`scimManaged: true`).
  - All screen text in the three languages.
  - *Done when:* db tests cover the reset refused without the box and done with it, audited, and an
    account SCIM doesn't manage reset as before; render tests cover the warning in three languages.

- [x] **13. Authentication's sub-tabs as a segmented control.**
  - The six sub-tabs (task 8) drawn as pills in a track (`TabLinks`' `pills` variant, the look of
    `Tabs`), not a second row of Settings' underlined tabs, so the two levels never look alike
    (owner, 2026-11-30). Still links: their own addresses, no JavaScript needed, 44px on a coarse
    pointer, sideways scrolling on a phone (Chromium and WebKit: the strip, never the page). The
    current pill's highlight slides to the next one
    (React's `<ViewTransition>`, the View Transitions API; owner, 2026-11-30), with no animation
    under reduced motion, and simply moves in a browser without the API. A provider's page (Add
    provider, Edit provider) shows them too, with *Providers* current (owner, 2026-11-30).
  - *Done when:* the admin settings test finds the six sub-tabs as pills and Settings' tabs
    underlined; the phone sweep passes; a sub-tab click in Chromium starts a view transition.

- [x] **14. Documentation.**
  - The topics and helpers listed in the spec, in ronne-web's branch for the release, and
    `topics.ts` in both repositories.
  - *Done when:* `pnpm docs:links` finds no difference, and the words match how the app behaves.

- [ ] **15. LinkedIn with a real app** (the owner's; after 0.8.0, SPEC decision 7).
  - Sign in through a real LinkedIn app: discovery, the ID token's `iss`, the client authentication
    LinkedIn accepts, PKCE, `email_verified`; record them with the date in Notes, and change the
    preset if LinkedIn differs (PKCE off for LinkedIn only if it refuses it).
  - The hand check of LinkedIn's brand resources (official button images, translations), owed from
    task 6; switch the button if they differ.
  - Then drop the website's *Not yet confirmed* paragraph from the LinkedIn guide.
  - *Done when:* Notes record what a real sign-in showed, the preset matches it, and the website's
    LinkedIn guide no longer says it's unconfirmed.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.

- **LinkedIn's discovery, fetched 2026-11-29** (task 2): `https://www.linkedin.com/oauth/.well-known/openid-configuration`
  names the issuer `https://www.linkedin.com/oauth`, so it sits under its own issuer (the spec's
  2026-11-20 reading had `https://www.linkedin.com`), and `https://www.linkedin.com/.well-known/openid-configuration`
  is a 404. It lists no `token_endpoint_auth_methods_supported` and no `code_challenge_methods_supported`;
  `claims_supported` has `email_verified`. The preset uses that issuer, no `discoveryUrl`, and
  `client_secret_post` for now. The ID token's `iss`, the authentication method LinkedIn accepts and
  whether it takes PKCE wait for a sign-in through a real LinkedIn app (the owner's); they're task 15's,
  after 0.8.0 (SPEC decision 7).
- **Google's token endpoint and Basic** (2026-11-30, the owner's first real Google sign-in): it
  answered `invalid_client: The OAuth client was not found.` `oauth4webapi`'s Basic header
  form-encodes the client ID (RFC 6749 §2.3.1), turning `-` and `.` into `%2D` and `%2E`, and
  Google doesn't decode them (checked with dummy values: raw → "client secret is invalid",
  form-encoded → "client was not found"). Both Google presets (`google`, from 106, and
  `google-account`) now send the secret in the body. The fake provider takes either way unless a
  test asks for one (`secretPost`, `secretBasic`).
- **Provider guides** (task 2): every preset links to its own section of `provider-guides` (106's
  test), so `google-account` and `linkedin` are sections there, in `topics.ts` here and in the
  ronne-web worktree `../ronne-web-192` (`docs/marketplace-192-social-sign-in`). Run the checks with
  `RONNE_WEB_DIR=../ronne-web-192` until that branch is released; the sections' words are task 14's (the Documentation).
- **Brand buttons** (task 6, 2026-11-29): Google's rules read from
  `developers.google.com/identity/branding-guidelines` (light: fill `#FFFFFF`, 1px inside stroke
  `#747775`, text `#1F1F1F`; dark: `#131314`, `#8E918F`, `#E3E3E3`; Google Sans Medium 14/20; 12px
  before the "G", 10px after it, 12px after the text; the "G" unchanged, on white; the text may be
  translated). Google Sans comes from `@fontsource/google-sans@5.3.2` (OFL-1.1), copied in like Inter,
  not a dependency. LinkedIn's button follows its published blue (`#0A66C2`) and white "in" mark,
  English text; **still owed: the owner's hand check of LinkedIn's brand resources** (official
  button images, translations), to switch if they differ. The CSP is unchanged: no vendor script.
- **End to end** (task 7, 2026-11-29): `e2e/social.ts`, run by `social.e2e.ts` (chromium) and
  `social.mobile.e2e.ts` (phone, phone-webkit, tablet), each project with its own root and member
  (`e2e/users.ts`). While a Google provider is on, its button "Sign in with Google" also matches a
  plain `getByRole("button", { name: "Sign in" })`: the flow's own helper says `exact: true`, and
  it turns its provider off before it ends, so the other tests (one worker, in order) never meet it.
  A retry (`retries: 1` in CI) after a failure late in the flow can't pass: the member's two-factor
  is on from the first attempt; the first failure is the one to read.
