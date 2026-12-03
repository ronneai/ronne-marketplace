# 203 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. The `Probe` interface and the HTTP probes.** `[risky]`
  - Write `server/domains/operations/services/probes/` with `{ kind, configured(config), run(signal) }`.
  - Add these probes:
    - the public address: `GET <PUBLIC_URL>/api/health`, no redirects, the body's shape checked
    - the scanners: reuse 156's address check function, never the scan key
    - the OIDC discovery documents: reuse 106's issuer rules, and check that `issuer` matches
  - Before connecting, each probe re-runs the address's own check, and an address that fails it is
    refused with `not_allowed`. The mail probe (task 2) also refuses a name now resolving inward;
    the scanner and sign-in checks are of shape only (SPEC, Safety).

  *Done when:*
  - The probe tests against local fake servers cover up, slow, refused, timeout, wrong answer and
    an address refused before connecting.
  - A test captures every outgoing request and finds no key, token, login or secret.

- [x] **2. Mail and the collector.** `[risky]`
  - SMTP: connect to `checkSmtpHost`'s addresses, greeting, `EHLO`, `QUIT`, with TLS checked as
    sending does on 465. No `AUTH` and no `MAIL FROM`.
  - The API mail kinds: the outbox's queued and failed counts and its last result, from the mail
    repository, with no network.
  - The collector: a small accessor on 101's `failures.ts` for the last export's result.

  *Done when:*
  - An SMTP fake server test records the exact commands sent: `EHLO` and `QUIT` only.
  - The outbox tests use a test database.
  - A collector test runs with telemetry on and with it off.

- [ ] **3. The Services panel.**
  - `systemStatus` (202) runs the configured probes in parallel with 3-second deadlines, logs
    `system.probe_failed` with the kind only, and returns stable codes.
  - `ServicesPanel.tsx` lists the rows, with the helper and the messages in three languages.
  - A probe result less than 30 seconds old is reused.

  *Done when:* the component tests pass, a test shows no response body or exception message in the
  result or the log, and the i18n tests pass.

- [ ] **4. Documentation.** In ronne-web, the *Services* part of *The System page*, with what
  each row checks, the error codes, and `docker compose ps` and `docker stats`. Also the inline
  helper.

  *Done when:* the docs render tests pass, and the helper's link lands on a real section.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.

- The outbox keeps no failure time, so "failed in the last hour" counts failed rows whose last
  scheduled try is in the last hour (`kyselyOutboxRepository.health`). No migration for this.
- A failed collector export shows as `refused`: the error codes are a closed list.
- Task 3's config builder must set `collector` from `exportStatus().started`, and test it.
