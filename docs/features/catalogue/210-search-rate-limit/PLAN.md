# 210 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [ ] **1. The limit.** [risky]
  `SEARCH_PERSON_LIMIT` (`domains/items/models/search-limit.ts`), counted in `searchCatalogue`
  before anything is asked when `q` has words and `deps.limits` is given (the catalogue's and the
  API's deps give `app.rateLimits`; the pickers don't);
  `SearchRateLimitedError` → the API's `429 rate_limited` with `retry-after`; the catalogue page's
  `rateLimited` and its warning, `catalogue.view.rateLimited` in en, pt and fr.
  *Done when:* `search-rate-limit.db.test.ts` passes on SQLite, PostgreSQL, MySQL and MariaDB, and
  fails without the count; `catalogue.test.tsx` and the API's tests still pass.
- [ ] **2. The audit events.** [risky]
  `settings.search_index_rebuilt` and `settings.search_index_deleted` with `{ engine }`, recorded
  by `rebuildSearchIndex` and `dropChosenIndex` through the action's `SearchIndexAudit` (who, and the IP address); the audit
  log's sentences in en, pt and fr. *Done when:* `shared-search.db.test.ts`'s 210 test and
  `sentences.test.ts` pass.
- [x] **3. Documentation.** The website's *How often you can search* (Items › Searching) and the
  audit sentence in Settings › Search engine, in en, pt and fr (ronne-web
  `docs/marketplace-210-search-rate-limit`); the threat model's §4.10 and §5 rows.
  *Done when:* the website's docs tests pass and `pnpm docs:check` passes.

## Notes

None yet.
