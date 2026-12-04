# 205 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it. Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, permissions, migrations, deleting data, secrets or security checks: it's then
ticked only once the [state witness](../../../knowledge/state-witness.md) met it in an adversarial
pass ([WITNESS.md](./WITNESS.md)). When in doubt, mark it risky.

## Tasks

- [x] **1. Decision.** MVP.md §15's "Global search" row and §9.4's "Search" row say an external
  engine is optional (Decision 1); `docs/features/README.md` and M22 list 205.
  *Done when:* the docs say this, and `pnpm docs:check` and `pnpm witness:check` pass.

- [x] **2. The conformance suite.** `searchIndexContract(adapter)` in `server/domains/search/`,
  run against 142's MiniSearch adapter and the fake.
  *Done when:* it covers ranking, prefix, typo, accents, no word forms, filters, update, remove,
  matches and snippets, and passes on both.

- [x] **3. `search_state` and the lease.** [risky]
  The migration, and taking, renewing and losing the lease.
  *Done when:* db tests on the four databases cover one holder, two at once (one wins), a holder
  that stops (another takes over after `lease_expires_at`) and a holder that lost it stopping.

- [x] **4. The settings, the credentials and the address checks.** [risky]
  The engine settings in `instance_settings`, the write-only credentials (136's encryption and
  `rotate-secret`), the address rules and `RONNE_SEARCH_HTTP_HOSTS`, the environment variables
  winning, `settings.search` in the audit log.
  *Done when:* tests show credentials absent from page props, action answers, audit metadata and
  logs; every refused address kind refused on save and before connecting; `rotate-secret`
  re-encrypts; the environment shown read-only.

- [x] **5. The search engine on the System page.** [risky]
  A row in 203's Services panel for the external engine chosen (owner, 2026-12-04): one bare GET
  with no credentials, after `checkSearchAddress` again, to the checked addresses only, no redirect
  followed; OpenSearch and Elasticsearch at the address's root, Solr at `admin/info/system`; a 401
  or 403 is the cluster answering.
  *Done when:* probe tests cover up, slow, refused, a wrong answer, a secured cluster (401), an
  address that no longer passes (`not_allowed`, never connected to) and no credentials on the
  request; Built-in has no row; the row's name is in the three languages.

- [x] **6. The switch, the shared update and the fallback.** [risky]
  The background build and the switch in one step; the shared update under the lease; the
  2-second fallback to the built-in index or `LIKE`; `RONNE_SEARCH_BUILTIN_FALLBACK`; the database
  check on every result.
  *Done when:* db tests with a fake external adapter cover a switch, a failed and a cancelled build,
  switching back, an engine that errors and one that is slow (fallback, warning, no leak), an index
  emptied from outside, and a stale index showing nothing the database wouldn't.

- [x] **7. Admin › Settings › Search.**
  The tab: engine, connection, Test connection, Rebuild with progress, Status, the confirmation,
  Delete the external index; messages in the three languages.
  *Done when:* component tests cover each state; the parity and raw-text tests pass; the admin e2e
  test chooses an external engine, confirms, tests it and goes back to Built-in (switching to a
  fake engine needs a connector: 206's e2e does it, against a fake OpenSearch server).

- [x] **8. Documentation.** `settings#search`, the install guide and the Settings runbook, the helper.
  *Done when:* the docs render tests pass, and the helper's link lands on a real section.

## Notes

**Task 1 (2026-12-04).** Already true when 205 was specified (owner, 2026-12-02): MVP.md §9.4's
"Search" row and §15's "Global search" row say root may use OpenSearch, Elasticsearch or Solr
instead of the built-in engine, the default; 142's Decision 1 reads "a search server only if root
chooses one"; the index and M22's file list 205–207. Nothing to change.

**Task 2 (2026-12-04).** `searchIndexContract(engine, { create, skip })` in
`repositories/search-index-contract.ts`: 18 tests (ranking by best field, then weight, then name;
the last word by its start; one typo from five letters; accents and case; no word forms; every
word; workspace and type filters; no words and the limit; put again, remove and fingerprints; the
file words matched, only for a file match; tabs; a snippet marking them). 142's and 144's adapter
tests moved into it from `minisearch-index.test.ts`. The fake, unused until now, was rewritten to
meet it (it ranked in insertion order and had no typos), so it can stand in for an external engine
in task 6. `skip` names a test an engine can't pass; its connector's spec says why. Checked by
breaking the fake four ways (typo from four letters, no tiers, every word by its start, file words
from other fields): the first version missed three, so tests were added until each broke one.

**Task 3 (2026-12-03).** `search_state` (0054) holds the lease and what the external index holds.
The lease is taken and renewed in `writeTransaction` with the row locked; recording the revision
and releasing check the holder on the locked row, in code, since MySQL's collation ignores case.
The witness (WITNESS.md) found the column `lease_until` broke restore's `_at` rule, `releaseLease`
compared in SQL, and 0054's insert had no guard: fixed and re-checked. Lesson: a migration's
change runs `src/server/backup/` on the servers too, as `timestamp-names.md` says.

**Task 5 (2026-12-04).** Added at the owner's request: the external engine as a row in 203's
Services panel. The probe reuses task 4's `checkSearchAddress` before connecting and 203's
`healthRequest` (no credentials, pinned addresses, no redirect). The witness found a Solr base with
an empty `?` or `#` was asked outside its base: `targetOf` builds from the origin and path, and task
4's check now refuses such an address anyway.

**Task 6 (2026-12-04).** `services/shared-search.ts`: the choice (`ChosenEngine`, read from the
settings every 5 s), the holder's turn under the lease (renewed and the choice checked before each
batch, so Cancel is root choosing again), and `guardedExternal` (2 s, connecting included; after a
failure the engine is skipped for 5 s; the fallback's revision on its answers). An index is known by
its name and a digest of the engine and address, so a moved cluster is built from nothing; from one
external engine to another, Built-in answers meanwhile (SPEC, Claude). No connector yet:
`SEARCH_CONNECTORS` is empty until 206 and 207, so an external engine records `no_connector`. The
witness found five gaps (the connect outside the limit, two waits per page, a start build with the
fallback off, no test needing the renewal, the external revision on a fallback answer): fixed, each
with a test that fails without its fix.

**Task 7 (2026-12-04).** `features/admin-settings/search/`: Status (what answers, a build's
progress, the count, the revision, the last error, the fallback warning within the hour), the setup
form (the environment's parts read-only, credentials write-only), Test connection, Rebuild. The
confirmation is the server's answer to Save (`confirm`), so it works without JavaScript and can't
be skipped; Delete the external index is a box on the Save back to Built-in. Test connection asks
the engine saved, not the form. The e2e test can't switch to a fake engine until a connector
exists (206); a test-only connector in the server was ruled out.


**After task 7 (owner, 2026-12-04).** The System page's Services panel shows the index on the
search card (items, size, last update, building), and a Built-in card when Built-in is chosen. The
index port gained `stats()` (in the contract suite), replacing the external port's `count()`; the
Search tab's Status shows the size too.
