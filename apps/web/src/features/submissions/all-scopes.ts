import { formatScopeName } from "@ronneai/core";
import { listScopes } from "@/server/domains/items/actions/scopes";
import type { ScopeOption } from "./types";

/** Scopes are few (root creates each one), so the picker gets them all, up to a generous cap. */
const MAX_SCOPE_PAGES = 20;

export const allScopes = async (headers: Headers): Promise<ScopeOption[]> => {
  const found: ScopeOption[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_SCOPE_PAGES; page++) {
    const { scopes, nextCursor } = await listScopes(headers, { cursor });
    // Scope names are unique per workspace (118): `acme/infra` outside global, `infra` in it.
    found.push(
      ...scopes.map(({ name, description, workspace, personal }) => ({
        name: formatScopeName({ workspace: workspace.name, scope: name }).slice(1),
        description,
        personal,
      })),
    );
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  // By workspace, the person's personal one first (114), then `global`, so each workspace's
  // scopes sit together (118).
  const rank = (option: ScopeOption) => (option.personal ? 0 : option.name.includes("/") ? 2 : 1);
  return found.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
};
