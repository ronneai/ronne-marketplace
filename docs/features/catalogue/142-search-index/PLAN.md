# 142 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it, once the [state witness](../../../knowledge/state-witness.md) met
it ([WITNESS.md](./WITNESS.md)). Put `[risky]` on a task's first line when it touches sign-in,
tokens, roles, migrations, deleting data or security checks: it then needs an adversarial pass too.

## Tasks

- [x] **1. Decision.**
  - MVP.md §9.4's "Search" row, §11's `GET /items?q=` and §15's "Search" row say what SPEC.md's
    Decisions say (the catalogue is where items are searched; 143 on hold).
  - `docs/features/README.md` lists 142 in M22 with its dependencies.
  - *Done when:* the docs say this, and `pnpm witness:check` passes.

- [ ] **2. Engine check and the dependency.**
  - A throwaway script builds Orama and MiniSearch indexes from 10,000 generated items (names,
    descriptions, keywords) and prints build time, heap used, and the median and 95th-percentile
    query time with a workspace filter of 1 and of 50 workspaces.
  - If Orama holds, add `@orama/orama` to `apps/web` through
    [the dependency policy](../../../policies/dependencies.md) checklist (latest stable, licence,
    `minimumReleaseAge`, no install scripts); if not, MiniSearch, and SPEC.md's Decision 3 changes.
  - *Done when:* the numbers are in this plan's Notes, `pnpm install --frozen-lockfile`,
    `pnpm licenses:check` and `pnpm audit --audit-level high` pass.

- [ ] **3. Revision coverage.** [risky]
  - List every write that changes an indexed field (description, listed version, tags, deprecation,
    yank, item and scope moves, renames, aliases, workspace visibility) and check each raises the
    catalogue revision in its transaction; add the ones that don't.
  - *Done when:* a db test per write shows the revision raised, and the existing feed tests pass.

- [ ] **4. The port, the adapter and the builder.**
  - `server/domains/search/`: `SearchIndex` and its documents in `models`, the Orama adapter and a
    fake in `repositories`, `buildSearchIndex` reading listed items in keyset pages, and
    `updateSearchIndex` changing only the items whose fingerprint differs.
  - Ranking, prefix, one typo, accent and case folding as SPEC.md says.
  - *Done when:* unit tests on the adapter cover ranking order, prefix, typo, accents, aliases and
    the `where` filter, and no stemming; db tests on the four databases build from a seeded
    database and update it after an edit, a rename, a move, a new item and an unlisted one (only
    those items re-indexed).

- [ ] **5. The search service.** [risky]
  - The process's index, its revision check, one background update at a time, the `LIKE` fallback
    before the first build, and a failed update keeping the index as it is.
  - Visibility: the allowed workspaces in the engine's query, then the ids read again through the
    catalogue repository with the viewer.
  - *Done when:* db tests cover a member, a non-member, root and a signed-out viewer; a stale index
    after a member is removed, a workspace made private and a scope moved out (nothing leaks); root
    and another user's personal workspace named and not; the fallback; a failed update; the cursor
    across a revision change.

- [ ] **6. The catalogue and `GET /api/v1/items?q=` on the search.** [risky]
  - `browseCatalogue` and the read API's list use the search service when `q` isn't empty: the best
    1,000 ids, then the repository with the viewer and every filter; Best match (`relevance`) by
    default with a query, the other sorts over the matches; `matches` in the API's items.
  - No query text in any log line.
  - *Done when:* db and route tests cover each sort with a query and its paging, every filter with a
    query, `relevance` without a query, a query past 100 characters, an unknown workspace, a token whose user sees nothing, more than 1,000
    matches, no `q` unchanged, and a log capture without the query.

- [ ] **7. The catalogue's screen.**
  - Best match in the sort menu (first, and the default with a query), the 1,000-match line, the
    helper beside the search box; messages in the `catalogue` namespace in the three languages.
  - *Done when:* component tests cover the sort menu with and without a query and the line; the
    parity and raw-text tests pass; the catalogue e2e test finds an item by a typo.

- [ ] **8. Documentation.**
  - The `items#search` section (website, three languages), `rmk search`, and the API reference, if
    it lists endpoints; `topics.ts` here and in ronne-web; the helper's link.
  - *Done when:* the docs render tests pass, and the section is reachable from `topics.ts`.

## Notes

Things learned while building that the next person should know. Anything that changes behaviour
goes into `SPEC.md` instead.
