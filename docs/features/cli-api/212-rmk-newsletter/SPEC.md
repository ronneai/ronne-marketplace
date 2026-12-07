# 212 — `rmk newsletter`

> Milestone: M4 · Depends on: 022, ronne-web 006 (the newsletter) · Design: [MVP §6](../../../MVP/MVP.md#6-cli--rmk) · Contracts: the two ronne.ai endpoints below

## Goal

Ronne AI's newsletter (ronne-web 006, on www.ronne.ai) can only be joined from the website's forms. People who live in the terminal get `rmk newsletter`, which subscribes an address or asks for it to be removed, interactively, with a confirmation email for both (owner, 2026-12-06).

## Scope

**In:**
- `rmk newsletter [subscribe | unsubscribe] [<email>]` in `packages/cli` (`newsletter.ts`).
- The contract of two JSON endpoints on www.ronne.ai that the command calls; they're built in ronne-web, on top of 006, once 006 is merged (owner, 2026-12-06).
- The command in `rmk --help`, MVP §6's table, the CLI README and the website's `rmk` reference.

**Out** (and where it goes instead):
- The endpoints' code, the unsubscribe-request email and their tests: ronne-web, in a feature of its own after 006.
- Showing whether an address is subscribed: never; the answers never tell (006's rule).
- Changing the address or the language of a subscription: unsubscribe and subscribe again.

## Behaviour

**Asking.** In a terminal, without `--json`, `rmk newsletter` asks what it wasn't given, in this order:
1. `Subscribe or unsubscribe? [1] Subscribe  [2] Unsubscribe: ` (`1`, `2`, or any start of either word);
2. `Email address: `, trimmed and lower-cased, at most 254 characters, with one `@` and a dot in the domain; anything else is asked again;
3. a confirmation: `Send a confirmation email to <email> to subscribe it to Ronne AI's newsletter? [y/N]`, or `Send an email to <email> with a link to unsubscribe it? [y/N]`.

An empty answer to any question, or anything but `y`/`yes` to the last, stops with "Nothing was sent." (exit 1, code `cancelled`), and nothing is sent. With both the action and the address on the command line, rmk asks nothing: the command is the person's answer.

**Without a terminal, or with `--json`,** rmk never asks: the action and the address are both needed, or it's a usage error (exit 2).

**What's sent.** One `POST` with `{"email", "locale"}` as JSON and `User-Agent: rmk/<version>`, to:
- `https://www.ronne.ai/api/newsletter/subscribe`, or
- `https://www.ronne.ai/api/newsletter/unsubscribe-request`.

`locale` is `pt` or `fr` when `LC_ALL`, `LC_MESSAGES` or `LANG` starts with it, `en` otherwise, so the email is in the person's language. Nothing else is sent: no token, no registry, no machine name. This is the only command that reaches ronne.ai, and only when it runs. `RMK_NEWSLETTER_URL` replaces the site for tests and a local copy of the website: `https://`, or `http://` on `localhost`, `127.0.0.1` or `[::1]` only. Each request waits at most 15 seconds.

**Answers.**
- 2xx: "Check your inbox: click the link in the email from Ronne AI to confirm. Nothing is sent to an address that's already subscribed." or "Check your inbox: if the address is subscribed, an email from Ronne AI has a link to unsubscribe it." `--json`: `{"ok": true, "action", "sent": true}`.
- 429 or `{"error": "rate_limited"}`: "Too many tries. Wait an hour and try again." (code `rate_limited`).
- 400 or `{"error": "invalid_email"}`: "That doesn't look like an email address." (`invalid_email`).
- Anything else: "The newsletter isn't available right now. Try again later." (`unavailable`, with the status).
- No connection: "rmk couldn't reach www.ronne.ai. Check the connection, or subscribe on https://www.ronne.ai." (`unreachable`).

**The endpoints' contract** (for ronne-web; 006's service, limits and tokens unchanged):
- Both take `POST` with `{"email": string, "locale": "en" | "pt" | "fr"}` (an unknown locale is `en`), `application/json` only (anything else is `415 {"error": "unsupported_media_type"}`), and answer JSON.
- `POST /api/newsletter/subscribe` runs 006's subscribe steps 3–6 (no honeypot or fill time, which have no meaning here): the same check of the address, the same three rate limits (per IP, per address, the site's emails an hour), the same insert and confirmation email. Answers `202 {"status": "check_inbox"}` whether the address was new, pending or confirmed.
- `POST /api/newsletter/unsubscribe-request` checks the address and the same limits, then, only when the address is in the list (pending or confirmed) and its last email was a day ago or more, sends an email in its stored language with 006's unsubscribe link (`/{locale}/newsletter/unsubscribe?t=…`, the page with the Unsubscribe button) and the `List-Unsubscribe` headers. Answers `202 {"status": "check_inbox"}` in every case, so it never tells whether an address is subscribed.
- Errors: `400 {"error": "invalid_email"}`, `429 {"error": "rate_limited"}` with `Retry-After: 3600`, `503 {"error": "unavailable"}` (no store, the database or Resend down). The address is never logged.
- No cookies, no CORS (rmk isn't a browser); the routes aren't cached.

## Edge cases

- An address typed with capitals or spaces is the same address (ronne.ai's rule, applied by rmk first).
- Subscribing an address already confirmed sends nothing, and says the same as for a new one.
- Unsubscribing an address that isn't in the list sends nothing, and says the same as for one that is.
- An instance with no internet (self-hosted behind a firewall): "rmk couldn't reach www.ronne.ai"; nothing else of rmk's is affected.
- Ctrl-C at a question ends rmk, as at every other question; nothing is sent.
- Usage queued for a registry (046) still goes out at the end of the command, as after any command; that goes to the registry, never to ronne.ai.

## Documentation

- The website's `rmk` topic (`www/src/content/docs/<lang>/rmk.tsx`, section `newsletter`, "Ronne AI's newsletter"), in en, pt and fr: `rmk newsletter`, what it asks, that it sends one email to confirm, and that it reaches ronne.ai only when it runs. Written with the endpoints, in ronne-web 006 (#134).
- `rmk --help`, MVP §6's command table, and `packages/cli/README.md`'s list of commands.
- The app's help topics (`apps/web/src/components/help/topics.ts`): the `rmk` topic lists the website's new `newsletter` section, so `pnpm docs:links` matches (added 2026-12-07, with the 209 deadlock fix).
- The app's screens: none change.

## Acceptance criteria

- [x] In a terminal, `rmk newsletter` asks the action, the address and a confirmation, and sends one request with the address trimmed and lower-cased and the terminal's language (`newsletter.test.ts`).
- [x] An empty answer, or "no", sends nothing and ends with "Nothing was sent." (`newsletter.test.ts`).
- [x] With every argument rmk asks nothing; without a terminal or with `--json` a missing argument is a usage error and nothing is sent (`newsletter.test.ts`).
- [x] Each answer from ronne.ai, and no connection, gives its message and code (`newsletter.test.ts`).
- [x] `RMK_NEWSLETTER_URL` takes `https://`, or `http://` only on this computer (`newsletter.test.ts`).
- [x] The ronne.ai endpoints answer as the contract says (ronne-web's tests), and the whole flow works against a local copy of the website with Mailpit (manual, with `RMK_NEWSLETTER_URL`).
- [x] The Documentation listed above says what the command does.

## Open questions

- None.
