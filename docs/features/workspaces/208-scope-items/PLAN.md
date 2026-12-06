# 208 — Plan

> Spec: [SPEC.md](./SPEC.md)

Tasks in build order. Each is small enough for one session and ends with a check. Tick a task in
the same change that completes it.

## Tasks

- [x] **1. The link.** `ScopesTable`'s `itemsHref`; the workspace's page passes the catalogue's
  address (`catalogueHref`) for its workspace and each scope; `admin.scopes.items` in the three
  languages. *Done when:* `admin-scopes.test.tsx` renders the links and their tooltip, and plain
  names without `itemsHref`; `catalogue.e2e.ts` follows a scope from `/workspaces/global` to its
  items; `scopes.e2e.ts` still passes.
- [x] **2. The breadcrumb.** `ScopeCrumbs` on the catalogue, from `item.breadcrumb.label` and
  `workspaces.page.list` (no new words). *Done when:* `catalogue.test.tsx` shows it for a seen
  workspace's scope and not otherwise; `catalogue.e2e.ts` follows its links back.
- [x] **3. Documentation.** The bullet in the website's Workspaces topic, in en, pt and fr
  (ronne-web `docs/marketplace-208-scope-items`). *Done when:* criterion 4 holds and the website's
  docs tests pass.

## Notes

None yet.
