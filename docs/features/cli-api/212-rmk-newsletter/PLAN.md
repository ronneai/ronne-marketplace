# 212 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. The command.** `newsletter.ts`: the questions, the address and language, the request to ronne.ai or `RMK_NEWSLETTER_URL`, and every answer; in `rmk --help`, MVP §6 and the CLI README.
  *Done when:* `newsletter.test.ts` and `cli.test.ts` pass.

- [ ] **2. The ronne.ai endpoints.** In ronne-web, once 006 is merged: `POST /api/newsletter/subscribe` and `POST /api/newsletter/unsubscribe-request` as the spec's contract says, with the unsubscribe-request email in en, pt and fr, and their tests.
  *Done when:* ronne-web's tests for both routes pass (each answer, the limits, nothing sent for an address not in the list, the same answer in every case), and `rmk newsletter` against `make db-up` with Mailpit delivers both emails, whose links subscribe and unsubscribe.

- [ ] **3. Documentation.** The website's `rmk` reference, in en, pt and fr.
  *Done when:* ronne-web's docs tests pass, and the section names the command as `rmk --help` does.

## Notes

- The endpoints are public and unauthenticated, like 006's form; 006's three rate limits are what protects them, as the honeypot and fill time can't apply to a command line.
