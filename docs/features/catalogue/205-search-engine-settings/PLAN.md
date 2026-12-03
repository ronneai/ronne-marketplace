# 205 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [ ] **1. Decision.** MVP.md §15's "Global search" row and §9.4's "Search" row say an external
  engine is optional (Decision 1); `docs/features/README.md` and M22 list 205.
  *Done when:* the docs say this, and `pnpm docs:check` and `pnpm witness:check` pass.

- [ ] **2. The conformance suite.** `searchIndexContract(adapter)` in `server/domains/search/`,
  run against 142's MiniSearch adapter and the fake.
  *Done when:* it covers ranking, prefix, typo, accents, no word forms, filters, update, remove,
  matches and snippets, and passes on both.

- [ ] **3. `search_state` and the lease.** [risky]
  The migration, and taking, renewing and losing the lease.
  *Done when:* db tests on the four databases cover one holder, two at once (one wins), a holder
  that stops (another takes over after `lease_until`) and a holder that lost it stopping.

- [ ] **4. The settings, the credentials and the address checks.** [risky]
  The engine settings in `instance_settings`, the write-only credentials (136's encryption and
  `rotate-secret`), the address rules and `RONNE_SEARCH_HTTP_HOSTS`, the environment variables
  winning, `settings.search` in the audit log.
  *Done when:* tests show credentials absent from page props, action answers, audit metadata and
  logs; every refused address kind refused on save and before connecting; `rotate-secret`
  re-encrypts; the environment shown read-only.

- [ ] **5. The switch, the shared update and the fallback.** [risky]
  The background build and the switch in one step; the shared update under the lease; the
  2-second fallback to the built-in index or `LIKE`; `RONNE_SEARCH_BUILTIN_FALLBACK`; the database
  check on every result.
  *Done when:* db tests with a fake external adapter cover a switch, a failed and a cancelled build,
  switching back, an engine that errors and one that is slow (fallback, warning, no leak), an index
  emptied from outside, and a stale index showing nothing the database wouldn't.

- [ ] **6. Admin › Settings › Search.**
  The tab: engine, connection, Test connection, Rebuild with progress, Status, the confirmation,
  Delete the external index; messages in the three languages.
  *Done when:* component tests cover each state; the parity and raw-text tests pass; the admin e2e
  test switches to a fake engine and back.

- [ ] **7. Documentation.** `admin#search`, the install guide and the Settings runbook, the helper.
  *Done when:* the docs render tests pass, and the helper's link lands on a real section.

## Notes
