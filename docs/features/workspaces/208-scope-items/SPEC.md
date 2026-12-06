# 208 — A scope's items from its workspace's page

> Milestone: [M13 — Workspaces](../../milestones/M13-workspaces.md) · Depends on: 010, 018, 090,
> 115, 118 · Status: done

## Goal

A workspace's page (090, 115) lists its scopes, but a scope's name leads nowhere: someone browsing
a workspace can't go on to see what's in a scope. Each scope's name now opens its items (owner,
2026-12-05).

## Scope

- **In:** the scopes table on a workspace's page (`ScopesTable`, `workspaces/[name]/page.tsx`), and
  a breadcrumb back on the catalogue (`ScopeCrumbs`, `catalogue/page.tsx`).
- **Out:** a page of its own for a scope; the scope on item cards and item pages; drafts (the
  catalogue lists released items only, as everywhere).

## Behaviour

- On a workspace's page, each scope's name is a link to the catalogue filtered to that workspace and
  scope: `/catalogue?scope=<scope>&workspace=<workspace>`. Scope names are unique within a workspace
  (118), so the two filters name exactly one scope. The catalogue shows them as active filters, which
  can be removed, and its search, types, sort and layout work as usual.
- The link's tooltip says where it goes: "Items in @<scope>" (pt "Itens em @<scope>", fr "Éléments
  de @<scope>"). Its text stays the scope's name, so the table reads as before.
- Everyone who sees the workspace's page gets the links; the catalogue shows each reader only the
  items they may see (093), so a private workspace's scope shows its items to its members and root.
- `ScopesTable` links names only when the page passes where a scope's items are (`itemsHref`);
  without it, names stay plain text.
- **The way back (owner, 2026-12-05):** whenever the catalogue is filtered to one scope of a
  workspace the reader sees, a breadcrumb above its title reads *Workspaces / <workspace> /
  @<scope>*: *Workspaces* opens the Workspaces page, the workspace's name its page with the scopes.
  It isn't there without a scope, or for a workspace the reader doesn't see (the same words as for
  no workspace at all, 093).

## Edge cases

- **A scope with no released item:** the catalogue says nothing matches, as for any filter.
- **A reader with a current workspace (120):** the link names its workspace, so the catalogue doesn't
  redirect to the current one.
- **A renamed workspace (113) or a moved scope (115):** the page builds each link from the names it
  shows, so the link always matches the row.

## Documentation

- The website's Workspaces topic, section *What a workspace is* (`workspaces.tsx`, en, pt and fr):
  a bullet saying a scope's name on a workspace's page opens its items in the catalogue, with a
  breadcrumb back. No topic or
  section changes, so no helper or `topics.ts` changes.

## Acceptance criteria

1. On a workspace's page, a scope's name links to `/catalogue?scope=<scope>&workspace=<workspace>`,
   with the tooltip in the reader's language.
2. Following it lists the scope's released items, with the scope and workspace as active filters,
   under the breadcrumb, whose links open the workspace's page and the Workspaces page.
3. `ScopesTable` without `itemsHref` renders names as plain text.
4. The website's Workspaces topic says so in en, pt and fr.

## Decisions

1. **The catalogue, filtered, rather than a scope page** (Claude, 2026-12-05): the catalogue
   already filters by workspace and scope, with search, types, sort and pages; a page of its own
   would repeat it.

## Open questions

None.
