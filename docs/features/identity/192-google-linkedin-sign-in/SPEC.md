# 192 — Google and LinkedIn sign-in

> Milestone: M32 · Depends on: 191, 106, 157, 189, 105 · Design: [MVP §14.3](../../../MVP/MVP.md#143-sso--planned-as-m16), [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Web sign-in"), [106's spec](../106-oidc-sign-in/SPEC.md) · Contracts: none

## Goal

On a public instance, people should be able to sign in with an account they already have. 106 built
identity providers for companies: OpenID Connect, presets, and accounts created for listed domains.
This feature adds two **social** presets on the same provider type: **Google** (any Google account,
beside the existing *Google Workspace*) and **LinkedIn**. Each shows its brand's own button. Each
follows 191's rules for creating accounts. Neither can claim an existing account unless it is the
authority for that address (owner, 2026-11-20). The owner's rule for M32 applies: the person's
safety first, and the standards followed.

## Scope

**In:**
- **Two presets** in `identity/models/oidc-presets.ts`, data like the others:
  - **`google-account`, "Google"**. Issuer `https://accounts.google.com`, scopes `openid email
    profile`. The steps: an OAuth client of type Web application, the consent screen set to
    *External* and published to *In production* (in *Testing*, only the listed test users can sign
    in). `openid`, `email` and `profile` are non-sensitive scopes, so Google's full app verification
    isn't needed. Brand verification is needed only to show the instance's logo and name on the
    consent screen (Google's documentation, checked 2026-11-20). The existing `google` preset stays
    *Google Workspace*, with an Internal consent screen.
  - **`linkedin`, "LinkedIn"** (Sign In with LinkedIn using OpenID Connect). Scopes `openid profile
    email`. Two quirks are handled in the preset, never by loosening a check:
    - **Where discovery lives.** LinkedIn serves its discovery document at
      `https://www.linkedin.com/oauth/.well-known/openid-configuration`, and it names the issuer
      `https://www.linkedin.com/oauth` (fetched 2026-11-29; the 2026-11-20 reading had
      `https://www.linkedin.com`), so the preset's issuer is that, and discovery sits under it. The
      OIDC type still gets an optional `discoveryUrl` that only a preset sets (root never types it),
      for a provider whose document isn't under its issuer. The issuer check against the discovery
      document and against the ID token's `iss` stays exact. Whether LinkedIn's ID tokens carry that
      `iss` waits for a sign-in through a real LinkedIn app (task 15, after 0.8.0: decision 7).
    - **How the client signs in.** The discovery document doesn't list token endpoint
      authentication methods. The preset names the one LinkedIn accepts, checked at build.
  - **Google's presets send the client secret in the request body** (`client_secret_post`), *Google
    Workspace* (106's) included, which sent it in a Basic header before: Google's token endpoint
    doesn't decode the form-encoded client ID that Basic carries, and answered "The OAuth client was
    not found" to the owner's first real sign-in (2026-11-30, PLAN Notes). Every other preset keeps
    Basic.
  - LinkedIn's `email_verified` is optional. Without it the sign-in is refused, as 106's decision 6
    says, and *Test sign-in* shows why. LinkedIn says this product doesn't prove anyone's identity:
    the setup steps say so.
- **What a preset says about itself:**
  - **`kind`**: `company` (every preset today) or `social`. The sign-in page groups buttons by it, a
    social provider is a way in for 191, and the linking rule below depends on it.
  - **`authority`**: the email domains whose addresses this provider owns.
    - Google: `gmail.com` and `googlemail.com`. Also a Workspace domain, but only when the ID token's
      `hd` claim equals the email's domain.
    - LinkedIn: none.
- **Linking a social provider:** it links to an existing account by email **only** for an address it
  is the authority for. Any other existing account stays as it is: the sign-in is refused as
  `not_authority`, and the person sees the general "can't sign you in" message. They sign in first
  and link the provider from their Account page. In order, 106's decision list keeps:
  - verified email;
  - disabled and erased accounts refused;
  - a known link signs in.

  The authority counts only while the provider's issuer is exactly the preset's own
  (`https://accounts.google.com`): a provider saved with the Google preset but another issuer
  vouches for no address, so it links nobody by email. The authority alone decides, whatever the
  provider's *link by email* and allowed domains say
  (191's settings for company providers): the provider form shows *link by email* off and disabled
  for a social preset, with why, and 191's overview says *Its own addresses* for Google under
  Google's issuer, and *No* for LinkedIn or any other issuer. The `hd` claim counts only when it is exactly the address's domain
  (`alice@eu.acme.com` with `hd = acme.com` is refused), and only for a preset that allows it.

  A new account is created only when 191's rules for this way in allow it, approval included.
- **Root accounts and social providers:** a social provider never links a root account by email
  (`root_not_linked`), even for an address it is the authority for. Root links one on their own
  Account page, like anyone else. A link that already exists signs in, root or not, including one
  made by email before the account became root (owner, 2026-11-29): that person proved the
  provider's account then, and Ronne's two-factor is asked after it. A company provider (106) keeps
  its decision 9.
- **Two-factor after a social provider:** 106 doesn't ask for Ronne's two-factor after a company
  provider, which has its own MFA, and company providers keep skipping it. After Google or LinkedIn,
  Ronne asks for the person's own two-factor code whenever their account has two-factor on (105's
  second step), before any session exists.
- **Account › Sign-in methods** (a new tab of the Account pages, `/account/sign-in-methods`,
  `features/account/`):
  - **The list:** the password (*Set* or *Not set*, and whether it signs in under *Root only*), and
    each linked provider with its name and when it was linked (and whether root has it off).
  - **Link** for each enabled provider not yet linked. The person enters their password, and their
    two-factor code if they have it (the same checks, limit and spent codes as turning two-factor
    off). People with no password re-authenticate through a provider they've already linked: they
    sign in with it again from the page, then link within 10 minutes of that sign-in. The provider's
    sign-in then runs in *link mode*, and comes back to the page:
    - only in the browser of the account that started it (its session must still be that account's);
    - its subject is attached to the signed-in account, whatever its email;
    - it is refused if that subject is already linked to another account (`linked_to_another`), or
      the account already has another subject of this provider (`already_linked`); nobody is signed
      in.
  - **Unlink**, only while another way to sign in remains: a password that signs in (under *Root
    only*, only root's), or another linked provider that root has on. One change to an account's
    links at a time (its row held), so two unlinks at once can't remove both ways in. The button is
    disabled on the last way in, with the reason.
  - Each link and unlink is audited (`auth.provider_linked`, `auth.provider_unlinked`, `via:
    "account"` and the provider) and sends 189's security notice (`provider_linked`,
    `provider_unlinked`, naming the provider). Google's link by its own address at sign-in sends
    `provider_linked` too; a company provider's keeps 106's `sso_linked`.
- **Brand buttons:**
  - **The assets:** each brand's standard button (Google's *Sign in with Google*, light in the light
    theme and dark in the dark one; LinkedIn's *Sign in with LinkedIn*), built in `apps/web` to each
    brand's rules (`features/sign-in/BrandButton.tsx`) with the logos unchanged as inline marks, so
    the words can be translated. No vendor script loads and the content security policy doesn't
    change.
  - **The words** (checked 2026-11-20):
    - **Google:** its download (`signin-assets.zip`) has the buttons in English only, and its
      guidelines say translating the text "is permitted and encouraged". So the Google button is
      built to Google's rules (the standard colour "G" unchanged, its colours, Google Sans Medium
      14/20, its padding), with *Sign in with Google*, *Sign up with Google* or *Continue with
      Google* translated in Ronne's messages for Brazilian Portuguese and Canadian French.
    - **The font:** Google Sans Medium, self-hosted (owner, 2026-11-29): OFL-1.1 on Google Fonts
      (`googlefonts/googlesans`), only weight 500 and the Latin subset, only on this button, listed
      in the dependency policy's fonts and the third-party notices. Google's colours for each theme
      are tokens (`--brand-google-*`); the "G" sits on white in the dark theme, as Google asks.
    - **LinkedIn:** no translated official buttons were found, and LinkedIn's brand site refuses
      automated reading. The button stays in English for now (owner, 2026-11-20), built to
      LinkedIn's published colours: its blue with the white "in" mark (owner, 2026-11-29, rather
      than wait for the hand check); the check of the brand resources by hand is still owed, and
      switches to translated buttons if LinkedIn offers them.
    - Ronne's messages hold the accessible name in all three languages.
  - **The layout:** social buttons sit together under "Or continue with". All are the same size, as
    each brand's guidelines ask, 44px tall on a coarse pointer. 157's marks stay on company provider
    buttons.
  - **The sign-up page:** 190's page shows the same buttons, worded *Sign up with …*, for the ways
    in that may create accounts.
  - **Design rules:** this is a fourth exception to the design rules (one teal accent; red and amber
    only for errors and warnings). It is recorded in `CLAUDE.md` and MVP §15.
  - **Notices:** the logos are trademarks used under the vendors' guidelines, not MIT code. The
    third-party notices name them, with each guideline's address.
- **Authentication in sub-tabs** (owner, 2026-11-29): with the social providers, Admin › Settings ›
  Authentication grows too long for one page. It becomes six sub-tabs, each with its own address
  (`?tab=authentication&section=<id>`) and working without JavaScript: *Overview* (the sign-in
  methods summary), *Providers*, *Accounts* (who may create accounts, self-registration),
  *Passwords* (password sign-in, forgot password), *Two-factor* and *Tokens*. Links into the tab
  land on the sub-tab that holds their panel. They are a segmented control (pills in a track), not
  a second row of Settings' underlined tabs, the current pill's highlight sliding to the next one
  (the View Transitions API; none under reduced motion) (owner, 2026-11-30).
- **Brand marks in the settings** (owner, 2026-11-29): Google's and LinkedIn's marks also show
  beside the provider wherever it's listed: the preset cards and the providers list in Admin ›
  Settings › Authentication, and Account › Sign-in methods.
- **A password, then two-factor, for accounts without one** (owner, 2026-11-29): an account a social
  provider created has no password, and two-factor's setup asks for one. On Account › Sign-in
  methods it may set a password within 10 minutes of a sign-in through a linked provider (the
  linking proof), then turn two-factor on as anyone does. Only an account whose every linked
  provider is social (owner, 2026-11-30): one with any company provider's link keeps the company's
  protection, SCIM or not, as a password would outlive its removal there. Its links keep signing in. An account a
  SCIM-enabled provider manages may neither set a password nor link a social provider, on the Account
  page or by email at sign-in (`scim_managed`): the company decides how it signs in, and a password
  or a Google link would outlive its removal there. A password's 128 at most counts UTF-16 units
  too, as Better Auth does at sign-in, so a password of emoji is never stored that can't sign in
  (every place a password is set shares the rule). The
  Two-factor page tells an account without a password to set one first, rather than that it signs in
  through its company, unless the company manages it.
- **Root's Reset password on a SCIM-managed account** (owner, 2026-11-30): Admin › Users warns that
  the password would outlive the account's removal at the company, and asks root to tick a box;
  without it the reset is refused. The audit row records that root confirmed.
- **The sign-in page** (owner, 2026-11-29): a refusal because the provider isn't the address's
  authority, or the account is a root's, says an account already uses the address and points to
  linking on Account › Sign-in methods (its own code, `link_first`); the other refusals keep the
  general message. With both kinds on, the company providers sit under *With your organization* and
  the social ones under *Or continue with*.
- **Sessions:** 24 hours, never extended, like every provider's (106's decision 12). Known limit,
  inherited from 106 and tracked in [#337](https://github.com/ronneai/ronne-marketplace/issues/337)
  (owner, 2026-11-29): "never extended" rests on Better Auth's `dont_remember` cookie, so someone
  who deletes it from their own browser gets a provider session extended to 30 days. 192's second
  step caps its session's first 24 hours on the server, whatever the cookies say.

**Out** (and where it goes instead):
- **Sign in with Apple:** its own provider type (193).
- **More social presets** (GitHub, Microsoft personal accounts, Facebook): later rows, one preset
  each.
- **Google One Tap, FedCM and Google's button script:** they need a vendor script on the sign-in
  page.
- **Profile pictures and anything beyond name and email:** Ronne asks for no more than it uses.
- **Provider-initiated sign-in and single logout:** out, as in 106 (its decision 7).

## Behaviour

**Root sets up Google.**
1. Admin › Settings › Authentication › **Add provider**, preset *Google*. The steps show the
   redirect URI, the consent screen (External, In production) and the scopes.
2. Root pastes the client ID and secret.
3. Root runs **Test sign-in** with their own Google account. It shows the claims and what would
   happen ("Refuse: the account alice@gmail.com exists and is a root; link it from your Account
   page").
4. Root turns the provider on.
5. In 191's panel, root sets this way in: *may create accounts* on, allowed domains *any*, *needs
   approval* off.

**A visitor signs in with Google.** On the sign-in page they choose **Sign in with Google** and
pick their account at Google. Their address is `bob@gmail.com`, verified, with no account in Ronne.
191's rules allow it, so Ronne creates a `user` in `global` with a personal workspace and no
password, and lands on the home page. To turn two-factor on, Bob first sets a password on Account ›
Sign-in methods (within 10 minutes of signing in with Google); from then on every Google sign-in
asks for his code too.

**Alice already has a password account, `alice@acme.com`**, and her Google account uses that
address, but `acme.com` isn't Google's (no `hd` claim). **Sign in with Google** is refused. She
signs in with her password, opens Account › Sign-in methods and chooses **Link** beside Google. She
enters her password and two-factor code, then picks her Google account. The link is made and an
email tells her so. From then on Google signs her in straight away (a known link), and asks for her
two-factor code.

**LinkedIn** behaves the same, except that it is the authority for no domain: it never links by
email, only from the Account page.

## Edge cases

- **A Google account with a non-Google address** (`bob@yahoo.com`, verified once by Google): no
  authority, so it never links by email. It creates an account only if 191's rules allow `yahoo.com`
  for this way in.
- **Dots and `+` in Gmail addresses:** the address is used as Google sends it. Ronne doesn't fold
  `b.ob@gmail.com` into `bob@gmail.com`, so a second account can't appear through spelling, and the
  linked subject decides.
- **The person changes their email at Google:** the subject is the same, so the known link signs
  them in. Ronne's address doesn't change (changing it is 197).
- **Both Google presets set up** (Workspace for `acme.com`, consumer for anyone): they are separate
  providers with separate links. The consumer preset is the authority for `acme.com` only with
  `hd = acme.com`, as the Workspace one already links within its listed domain.
- **The subject is already linked to another account:** link mode refuses (`linked_to_another`) and
  says so on the Account page. Nothing changes.
- **Unlinking the last way in:** the button is disabled, with the reason.
- **Root removes a provider:** its links stay as rows but sign in no more and leave Account ›
  Sign-in methods (106 keeps the `account` rows). People with no other way in ask root to set a
  password for them (008/059's reset), or use forgot password if they have a password (194).
- **LinkedIn sends no `email_verified`, or `false`:** refused (`unverified_email`), audited, and
  shown by *Test sign-in*.
- **LinkedIn's discovery address or issuer changes:** the next sign-in fails as a provider error
  (106's *Failing* badge). The preset is data, so a patch release fixes it.
- **A disabled account, or one awaiting approval (190):** refused as in 106, with the same
  messages.
- **Root's own account:** never linked by email through a social provider; root links it from
  Account. Someone linked by email as a user and later made root keeps signing in through that link
  (owner, 2026-11-29), with two-factor after it when they have it on.
- **A dark theme:** the dark variant of each brand's button. When the theme changes, the buttons
  change with it.
- **No JavaScript:** the buttons are forms that post to the start action, as 106's are.

## Data

- **No new table.** Two-factor after a social provider adds one `verification` row per pending
  second step, `2fa-provider-<identifier>`, beside Better Auth's own `2fa-<identifier>` and its
  attempts counter: the provider's id, nothing personal, expiring with the challenge (10 minutes)
  and used up by the session it opens. The session check (200) reads it in place of the password
  fingerprint row; a second step with neither row is refused. Under *Root only* password sign-in
  (106), a provider's second step still finishes: the policy is for passwords. While root has the
  provider off, its second step is refused (checked when the code arrives, as *Root only* is). The session it opens is capped at 24 hours on the server,
  whatever cookies the browser sends back. Its `auth.signed_in`
  row says `via: "sso"` and the provider, and `auth.sso_signed_in` follows it, as without
  two-factor.
  - A link is a Better Auth `account` row (`provider_id` = the provider's id, `account_id` = the
    subject), as in 106 (`kysely-sso-repository.ts`). *Linked on* is that row's `created_at`.
  - The `kind`, `authority`, `discoveryUrl` and the token authentication method are preset data, not
    stored per provider.
- **Audit:**
  - New events `auth.provider_linked` and `auth.provider_unlinked` (`via: "account"`, the
    provider).
  - New refusal reasons for `auth.sso_failed` and *Test sign-in*: `not_authority` and
    `root_not_linked`.

## Documentation

- **Provider guides** (`provider-guides#google-account`, `provider-guides#linkedin`): setting up
  each, the consent screen and the verification Google asks for, LinkedIn's limits, and how
  linking works (each preset links to its own section from the provider form, as 106's do).
- **Signing in** (`account#signing-in`): the social buttons, two-factor after them, and why an
  existing account must be linked first.
- **Your account** (`account#sign-in-methods`, new): the list, Link, Unlink and the emails.
- **Helpers:** an inline helper on the Sign-in methods section and on the preset's form, through
  `components/help/Help.tsx`. The new topic sections go in `topics.ts` here and in ronne-web.

## Acceptance criteria

- [ ] The *Google* and *LinkedIn* presets fill the form and show their steps. *Google Workspace*
  is unchanged but for sending its client secret in the body, as Google's other preset does.
- [ ] Against the fake provider, LinkedIn's discovery at a path that isn't under its issuer works,
  and an ID token whose `iss` differs from the discovery's issuer is refused.
- [ ] A social provider links by email only for its authority's domains: Google with `gmail.com`,
  and a Workspace domain only with a matching `hd`. Otherwise it refuses `not_authority`; LinkedIn
  never links by email.
- [ ] A social provider never links a root account by email; a link that already exists signs
  in. Company providers are unchanged.
- [ ] A provider with a social preset but another issuer than the preset's links nobody by email.
- [ ] After a social provider, two-factor is asked whenever the account has it on, before any
  session; company providers still skip it.
- [ ] Account › Sign-in methods lists, links (after the password and two-factor) and unlinks. It
  refuses a subject linked elsewhere and refuses to unlink the last way in. Each change is audited
  and sends a notice.
- [ ] The brand buttons render each brand's standard asset in both themes, at equal size, with an
  accessible name in all three languages, and no vendor script loads (the CSP test is unchanged).
- [ ] `CLAUDE.md`, MVP §15 and the third-party notices record the brand exception.
- [ ] The Documentation and helpers listed above say what the feature does.

## Decisions

1. **Presets on 106's OIDC type, not Better Auth's social providers** (Claude, from 106's decision
   3): one decision list, *Test sign-in* and the sealed secret apply as they are.
2. **A social provider links by email only for addresses it owns** (owner, 2026-11-20). Otherwise
   a provider that once verified someone's address could take over that account.
3. **Social providers never claim a root account by themselves** (owner, 2026-11-20). A consumer
   account is outside the company's control. Root links one on purpose, after their password and
   two-factor. A link made by email while the account was a user's still signs in after it becomes
   root (owner, 2026-11-29): dropping it, or recording how each link was made, would lock out a root
   whose only way in is that provider, and Ronne's two-factor still follows it.
4. **Two-factor is asked after a social provider** (owner, 2026-11-20). A company provider applies
   the company's MFA; a consumer account's protection is unknown, so Ronne's own applies.
5. **Brand buttons as static assets** (owner, 2026-11-20, "their standard buttons with their
   brand"; no vendor scripts: Claude). The buttons follow each brand's guidelines while no visitor
   data goes to the vendor before they click.
6. **LinkedIn's quirks live in its preset** (Claude): the issuer check stays exact for every other
   provider.
7. **192 ships in 0.8.0 with LinkedIn unchecked** (owner, 2026-12-05). The LinkedIn preset follows
   LinkedIn's documentation and its discovery document, but no sign-in through a real LinkedIn app
   has confirmed the ID token's `iss`, the client authentication it accepts or PKCE, nor has
   anyone checked its brand resources by hand. The website's LinkedIn guide says so (*Not yet
   confirmed*) and asks root to run *Test connection* and *Test sign-in* first. Task 15 is that
   check; a release fixes the preset if LinkedIn differs.

## Open questions

None. The vendor facts still to check are task 15's, after 0.8.0 (decision 7): LinkedIn's `iss`,
its client authentication and PKCE (if LinkedIn refuses PKCE, the preset turns it off for LinkedIn
only, and the client secret, `state` and `nonce` carry the protection), and its brand resources,
checked by hand.
