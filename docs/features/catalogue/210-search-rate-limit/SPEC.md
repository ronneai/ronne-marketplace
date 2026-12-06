# 210 — Search rate limit and audited index changes

> Milestone: M22 · Depends on: 142, 109, 205 · Design: [MVP §15](../../../MVP/MVP.md#15-decision-log) ("Global search") · Contracts: none changed

## Goal

Close two gaps the 0.8.0 threat model found (owner, 2026-12-06): searches had no rate limit,
although one catalogue search with words asks an external engine 12 times; and root's rebuilding
or deleting the external search index left no trace in the audit log.

## Scope

**In:**
- **60 searches with words a minute per person**, counted together across the catalogue page, the
  API (`GET /api/v1/items?q=`), and so `rmk search` and the MCP server's search, in 109's limiter
  in the database (`search-person`, keyed by the user's id), shared by every replica.
- **Over the limit:** the catalogue lists nothing and shows a warning, **Too many searches. Try
  again in a minute.**, with its filters still there; the API answers `429 rate_limited` with
  `retry-after` and `details.retryAfterSeconds`, as its other limits do.
- **Two audit events:** `settings.search_index_rebuilt` (a rebuild asked for) and
  `settings.search_index_deleted` (the external index deleted as root switches back to Built-in),
  each with `{ engine }`, the actor and the IP address.

**Out** (and where it goes instead):
- A per-IP limit for people not signed in: no one searches without signing in (the catalogue and
  the API both need an account), so there is nothing to count (owner's proposal of 30 a minute per
  address, decided moot here).
- The pickers (an item's dependencies, 031's), which look only in the database for an item to
  depend on: not counted, so a long dependency list can't lock its author out of the catalogue.
- Test connection: still not audited (it changes nothing).
- The search view repository in the visibility guard tests: stays a gap in the threat model.

## Behaviour

- A search **with words** is a request whose `q`, trimmed, isn't empty. Each one counts once,
  whatever it asks of the engine (the list and, on the catalogue, each type's count), and each
  page of it counts (a `cursor` is a new request). Browsing, filtering and sorting without words
  never count, so the catalogue keeps working at the limit.
- The window is 109's: fixed, a minute from the first counted search. A refused search isn't
  counted (all or nothing), so waiting out the minute always works.
- Refused, nothing is asked of the index or the database's `LIKE`: the limit is checked first. The
  catalogue page still shows its scope and workspace filters, and every type's count as 0.
- `rebuild` is audited only when it asked for a rebuild (an external engine answering); a delete
  only once the engine deleted the index, so a delete it refused records nothing (and nothing is
  saved, as before). Built-in: nothing to rebuild or delete, nothing recorded.
- The audit log reads them as "Rebuilt the search index on OpenSearch" and "Deleted the search
  index on OpenSearch" (en, pt, fr).

## Edge cases

- Two tabs or `rmk` and the browser at once: one count for the person, from all of them.
- Another person isn't affected by someone's limit.
- An API client sees `retry-after` between 1 and 60 seconds.

## Documentation

- Website, **Items › Searching**: a new subsection, *How often you can search*: 60 a minute per
  person across the catalogue, `rmk search`, the MCP server and the API; the catalogue's words and
  the API's `429 rate_limited` with `Retry-After`; only searches with words count.
- Website, **Settings › Search engine › Test connection and Rebuild**: each rebuild and each
  delete of the external index is in the audit log, with the engine's name.
- In the app: no helper changes; the catalogue's warning is the new message
  `catalogue.view.rateLimited`.

## Acceptance criteria

- [ ] A person's 61st search with words in a minute is refused, on the catalogue (a warning,
  nothing listed, filters kept) and on the API (`429 rate_limited`, `retry-after`), and both count
  together (`search-rate-limit.db.test.ts`).
- [ ] Browsing without words works at the limit, on the catalogue and the API.
- [ ] Each person is counted apart; the minute's counts stop applying after it.
- [ ] A rebuild asked for and a delete done are audited with the engine; a refused delete and
  Built-in record nothing (`shared-search.db.test.ts`).
- [ ] The audit sentences read in en, pt and fr (`sentences.test.ts`).
- [ ] The Documentation listed above says what the feature does now.

## Open questions

None.
