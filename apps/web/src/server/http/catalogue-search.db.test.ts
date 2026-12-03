import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bumpCatalogueRevision } from "../db/catalogue-revision";
import { toDbDate } from "../db/dates";
import { newId } from "../db/ids";
import { createTestDb, type TestDb } from "../db/testing/test-db";
import { authenticateToken, exchangePassword } from "../domains/identity/actions/access-tokens";
import { createRoot } from "../domains/identity/actions/root-account";
import { signIn } from "../domains/identity/actions/session";
import type { AppAuth } from "../domains/identity/repositories/auth-instance";
import {
  cookieHeaders,
  createTestUser,
  setWorkspaceRole,
  testAppAuth,
} from "../domains/identity/testing/test-auth";
import { browseCatalogue } from "../domains/items/actions/catalogue";
import { searchIndexReady } from "../domains/search/actions/search";
import { SEARCH_LIMIT } from "../domains/search/models/search";
import { kyselySearchTextRepository } from "../domains/search/repositories/kysely-search-text-repository";
import { addFavorite } from "../domains/shelves/actions/favorites";
import { seedReleasedItem, seedWorkspace } from "../domains/shelves/repositories/test-seed";
import { GLOBAL_WORKSPACE_ID } from "../domains/workspaces/models/workspace";
import { setLoggerForTests } from "../log";
import { listItems, type RegistryApiDeps } from "./registry-api";

// 142, task 6: the catalogue and `GET /api/v1/items?q=` answered from the search index: Best match
// first with a query, the other sorts over its matches, every filter, and the viewer's workspaces.
let t: TestDb;
let app: AppAuth;
let deps: RegistryApiDeps;
let rootToken: string;
let miaToken: string;
let ollyToken: string;
let asRoot: Headers;
let asMia: Headers;
let ids: Record<"alpha" | "beta" | "gamma" | "lab" | "lint", string>;
const BASE = "http://localhost:3000/api/v1";
const password = "correct horse battery";

const scope = async (name: string, workspaceId: string) => {
  await t.db
    .insertInto("scopes")
    .values({
      id: newId(),
      name,
      description: "",
      created_by: null,
      created_at: toDbDate(new Date(), t.dialect),
      workspace_id: workspaceId,
    })
    .execute();
};

/** A released item, with its type, downloads, keywords and when it was last published. */
const item = async (
  scopeName: string,
  name: string,
  facts: { type?: string; downloads?: number; minutes: number; keywords?: string; root: string },
) => {
  const { itemId, versionId } = await seedReleasedItem(t, scopeName, name, facts.root);
  await t.db
    .updateTable("items")
    .set({
      type: facts.type ?? "skill",
      download_count: facts.downloads ?? 0,
      last_published_at: toDbDate(new Date(Date.UTC(2026, 10, 1, 0, facts.minutes)), t.dialect),
    })
    .where("id", "=", itemId)
    .execute();
  if (facts.keywords)
    await t.db
      .updateTable("item_versions")
      .set({ keywords: facts.keywords })
      .where("id", "=", versionId)
      .execute();
  return itemId;
};

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t);
  deps = {
    app,
    guard: { ready: async () => true, authenticate: (value) => authenticateToken(value, app) },
  };
  const { id: root } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password,
  });
  const mia = await createTestUser(app, { email: "mia@example.com", password });
  await createTestUser(app, { email: "olly@example.com", password });
  const lab = await seedWorkspace(t, "lab", "private");
  await setWorkspaceRole(app, mia, "user", lab);
  await scope("team", GLOBAL_WORKSPACE_ID);
  await scope("tools", GLOBAL_WORKSPACE_ID);
  await scope("secret", lab);
  ids = {
    alpha: await item("team", "deploy-alpha", { downloads: 5, minutes: 1, root }),
    beta: await item("team", "deploy-beta", { type: "agent", downloads: 9, minutes: 3, root }),
    gamma: await item("tools", "deploy-gamma", { downloads: 1, minutes: 2, root }),
    lab: await item("secret", "deploy-lab", { downloads: 2, minutes: 4, root }),
    lint: await item("team", "lint-check", { keywords: "deploy", minutes: 5, root }),
  };
  await bumpCatalogueRevision(t.db);
  const tokenFor = async (email: string) => {
    const result = await exchangePassword({ email, password, name: "test" }, new Headers(), app);
    if (!result.ok) throw new Error("no token");
    return result.token.token;
  };
  rootToken = await tokenFor("root@example.com");
  miaToken = await tokenFor("mia@example.com");
  ollyToken = await tokenFor("olly@example.com");
  const signedIn = async (email: string) => {
    const result = await signIn(new Headers(), { email, password, rememberMe: false }, app);
    if (!result.ok) throw new Error(result.error);
    return cookieHeaders(result.headers.get("set-cookie"));
  };
  asRoot = await signedIn("root@example.com");
  asMia = await signedIn("mia@example.com");
  await searchIndexReady(app);
});
afterEach(async () => {
  setLoggerForTests();
  await t.cleanup();
});

type ApiItem = { name: string; matches?: string[] };
const api = async (query: string, token = rootToken) =>
  listItems(
    new Request(`${BASE}/items?${query}`, { headers: { authorization: `Bearer ${token}` } }),
    deps,
  );
const apiNames = async (query: string, token = rootToken) =>
  ((await (await api(query, token)).json()).items as ApiItem[]).map((i) => i.name);

/** Every page of a search, following `nextCursor`, `limit` at a time. */
const allPages = async (query: string, token = rootToken) => {
  const names: string[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < 50; pages++) {
    const body: { items: ApiItem[]; nextCursor: string | null } = await (
      await api(`${query}${cursor ? `&cursor=${cursor}` : ""}`, token)
    ).json();
    names.push(...body.items.map((i) => i.name));
    cursor = body.nextCursor;
    if (!cursor) return names;
  }
  throw new Error("too many pages");
};
const browseNames = async (headers: Headers, query: Parameters<typeof browseCatalogue>[1]) =>
  (await browseCatalogue(headers, query, app)).entries.map((e) => `${e.scope}/${e.name}`);

describe("the catalogue and the API on the search index (142)", () => {
  it("answers Best match by default with a query, with where each item matched", async () => {
    const response = await api("q=deploy");
    expect(response.status).toBe(200);
    const body = await response.json();
    const byName = Object.fromEntries((body.items as ApiItem[]).map((i) => [i.name, i.matches]));
    // The names match first, though the word is in every name and only one item's keywords.
    expect(Object.keys(byName).at(-1)).toBe("@team/lint-check");
    expect(byName["@team/deploy-alpha"]).toEqual(["name", "description"]);
    expect(byName["@team/lint-check"]).toEqual(["keywords"]);
    expect(Object.keys(byName)).toHaveLength(5);
    expect(await apiNames("q=deploy&sort=relevance")).toEqual(Object.keys(byName));
  });

  it("pages every sort with a query, each item once, in its order", async () => {
    const best = await allPages("q=deploy&limit=2");
    expect(best).toEqual(await apiNames("q=deploy"));
    expect(await allPages("q=deploy&limit=2&sort=recent")).toEqual([
      "@team/lint-check",
      "@lab/secret/deploy-lab",
      "@team/deploy-beta",
      "@tools/deploy-gamma",
      "@team/deploy-alpha",
    ]);
    expect(await allPages("q=deploy&limit=2&sort=name")).toEqual([
      "@lab/secret/deploy-lab",
      "@team/deploy-alpha",
      "@team/deploy-beta",
      "@team/lint-check",
      "@tools/deploy-gamma",
    ]);
    // Most installed is the catalogue's own sort.
    const installs = await browseCatalogue(asRoot, { q: "deploy", sort: "installs" }, app);
    expect(installs.query.sort).toBe("installs");
    expect(installs.entries.map((e) => e.name)).toEqual([
      "deploy-beta",
      "deploy-alpha",
      "deploy-lab",
      "deploy-gamma",
      "lint-check",
    ]);
  });

  it("starts a Best match cursor again at the top after the catalogue changed", async () => {
    const first = await (await api("q=deploy&limit=2")).json();
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
    const again = await (await api(`q=deploy&limit=2&cursor=${first.nextCursor}`)).json();
    expect(again.items).toEqual(first.items);
  });

  it("keeps every filter with a query", async () => {
    expect(await apiNames("q=deploy&type=agent")).toEqual(["@team/deploy-beta"]);
    expect(await apiNames("q=deploy&scope=tools")).toEqual(["@tools/deploy-gamma"]);
    expect(await apiNames("q=deploy&scope=@tools")).toEqual(["@tools/deploy-gamma"]);
    expect(await apiNames("q=deploy&workspace=lab", miaToken)).toEqual(["@lab/secret/deploy-lab"]);
    // A tool the listed version is turned off for (026).
    await t.db
      .updateTable("item_versions")
      .set({ disabled_targets: " claude-code " })
      .where("item_id", "=", ids.alpha)
      .execute();
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
    expect(await apiNames("q=deploy&tool=claude-code")).not.toContain("@team/deploy-alpha");
    expect(await apiNames("q=deploy&tool=codex")).toContain("@team/deploy-alpha");
    // The catalogue's types, scope, workspace and favorites.
    expect(
      (await browseNames(asRoot, { q: "deploy", type: ["agent", "skill"], scope: "team" })).sort(),
    ).toEqual(["team/deploy-alpha", "team/deploy-beta", "team/lint-check"]);
    expect(await browseNames(asMia, { q: "deploy", workspace: "lab" })).toEqual([
      "secret/deploy-lab",
    ]);
    await addFavorite(asMia, ids.gamma, app);
    expect(await browseNames(asMia, { q: "deploy", favorites: "1" })).toEqual([
      "tools/deploy-gamma",
    ]);
    // The type counts are over the matches of every type.
    const page = await browseCatalogue(asRoot, { q: "deploy", type: "agent" }, app);
    expect(page.typeCounts.find((c) => c.type === "skill")?.count).toBe(4);
    expect(page.typeCounts.find((c) => c.type === "agent")?.count).toBe(1);
  });

  it("orders `relevance` without a query as Recent, with no matches", async () => {
    const body = await (await api("sort=relevance")).json();
    expect((body.items as ApiItem[]).map((i) => i.name)).toEqual(await apiNames("sort=recent"));
    expect(body.items[0]).not.toHaveProperty("matches");
    const page = await browseCatalogue(asRoot, { sort: "relevance" }, app);
    expect(page.query.sort).toBe("recent");
  });

  it("refuses a query past 100 characters in the API, and cuts it in the catalogue", async () => {
    const response = await api(`q=${"x".repeat(101)}`);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("invalid_request");
    expect((await api(`q=${"x".repeat(100)}`)).status).toBe(200);
    const page = await browseCatalogue(asRoot, { q: `deploy-alpha${" x".repeat(60)}` }, app);
    expect(page.query.q).toHaveLength(100);
  });

  it("finds nothing in an unknown workspace, or one the caller isn't in", async () => {
    expect(await apiNames("q=deploy&workspace=nowhere")).toEqual([]);
    expect(await apiNames("q=deploy&workspace=lab", ollyToken)).toEqual([]);
    expect(await browseNames(asMia, { q: "deploy", workspace: "nowhere" })).toEqual([]);
  });

  it("finds nothing for a token whose user sees none of the matches", async () => {
    expect(await apiNames("q=deploy-lab", ollyToken)).toEqual([]);
    expect(await apiNames("q=deploy", ollyToken)).not.toContain("@lab/secret/deploy-lab");
    expect(await apiNames("q=deploy-lab", miaToken)).toEqual(["@lab/secret/deploy-lab"]);
  });

  it("lists only the best 1,000 of more matches, in every sort, and counts what each type lists", async () => {
    await scope("bulk", GLOBAL_WORKSPACE_ID);
    const root = (
      await t.db
        .selectFrom("user")
        .select("id")
        .where("email", "=", "root@example.com")
        .executeTakeFirstOrThrow()
    ).id;
    for (let i = 0; i < SEARCH_LIMIT; i++) await seedReleasedItem(t, "bulk", `many-${i}`, root);
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
    // Exactly the limit: all listed, nothing left out.
    expect((await browseCatalogue(asRoot, { q: "many" }, app)).capped).toBe(false);
    await seedReleasedItem(t, "bulk", `many-${SEARCH_LIMIT}`, root);
    // An agent whose only match is its description ranks below every skill named `many-…`.
    const agent = await item("bulk", "zz-agent", { type: "agent", minutes: 9, root });
    await t.db
      .updateTable("item_versions")
      .set({ description: "One of many." })
      .where("item_id", "=", agent)
      .execute();
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
    const best = await allPages("q=many&limit=100");
    expect(best).toHaveLength(SEARCH_LIMIT);
    expect(new Set(best).size).toBe(SEARCH_LIMIT);
    expect(best).not.toContain("@bulk/zz-agent");
    expect(await allPages("q=many&limit=100&sort=name")).toHaveLength(SEARCH_LIMIT);
    expect((await browseCatalogue(asRoot, { q: "many" }, app)).capped).toBe(true);
    expect((await browseCatalogue(asRoot, { q: "deploy" }, app)).capped).toBe(false);
    // Each type counts what choosing it lists.
    const agents = await browseCatalogue(asRoot, { q: "many", type: "agent" }, app);
    expect(agents.entries.map((e) => e.name)).toEqual(["zz-agent"]);
    expect(agents.typeCounts.find((c) => c.type === "agent")?.count).toBe(1);
    expect(agents.typeCounts.find((c) => c.type === "skill")?.count).toBe(SEARCH_LIMIT);
  }, 120_000);

  it("leaves a list without a query as it was", async () => {
    const body = await (await api("")).json();
    expect((body.items as ApiItem[]).map((i) => i.name)).toEqual([
      "@team/lint-check",
      "@lab/secret/deploy-lab",
      "@team/deploy-beta",
      "@tools/deploy-gamma",
      "@team/deploy-alpha",
    ]);
    expect(body.items[0]).not.toHaveProperty("matches");
    const page = await browseCatalogue(asRoot, {}, app);
    expect(page.query.sort).toBe("recent");
    expect(page.capped).toBe(false);
  });

  it("writes no query text to any log line", async () => {
    const lines: string[] = [];
    setLoggerForTests({ level: "debug", format: "json", write: (line) => lines.push(line) });
    const secret = "zebrawords";
    await apiNames(`q=${secret}`);
    await browseCatalogue(asRoot, { q: secret, sort: "name" }, app);
    // A change, so an update runs and logs, and a refused query.
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
    await apiNames(`q=${secret}`);
    await api(`q=${secret}${"x".repeat(100)}`);
    expect(lines.some((line) => line.includes("search.updated"))).toBe(true);
    expect(lines.filter((line) => line.includes(secret))).toEqual([]);
  });
});

/** Gives an item's listed version its text for search (144), as publish or the backfill would. */
const withText = async (itemId: string, files: { path: string; text: string }[]) => {
  const { listed_version_id } = await t.db
    .selectFrom("items")
    .select("listed_version_id")
    .where("id", "=", itemId)
    .executeTakeFirstOrThrow();
  await kyselySearchTextRepository(t.db, t.dialect).put(
    listed_version_id ?? "",
    { files, filesIndexed: files.length, filesSkipped: 0, truncated: false },
    new Date(),
  );
};
type ContentsMatch = {
  field: "contents";
  path: string;
  snippet: string;
  marks: [number, number][];
};
const matchesOf = async (query: string, token = rootToken) =>
  Object.fromEntries(
    ((await (await api(query, token)).json()).items as { name: string; matches: unknown[] }[]).map(
      (i) => [i.name, i.matches],
    ),
  );

describe("file contents in the search (144)", () => {
  beforeEach(async () => {
    await withText(ids.alpha, [
      { path: "ronne.yaml", text: "name: deploy-alpha\ntype: skill\n" },
      { path: "SKILL.md", text: "# Alpha\n\nRuns   kubectl rollout restart\nafter the release." },
    ]);
    await withText(ids.lab, [{ path: "SKILL.md", text: "The lab's kubectl secrets live here." }]);
    await withText(ids.gamma, [{ path: "notes/lint.md", text: "Runs the linter before kubectl." }]);
    // The index picks the rows up at its next update, as after the backfill's batch: each row
    // changes the item's fingerprint.
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
  });

  it("finds a word only in a file, saying which file, with a snippet and its marks", async () => {
    const found = await matchesOf("q=rollout");
    expect(Object.keys(found)).toEqual(["@team/deploy-alpha"]);
    const [match] = found["@team/deploy-alpha"] as ContentsMatch[];
    expect(match).toEqual({
      field: "contents",
      path: "SKILL.md",
      snippet: "# Alpha Runs kubectl rollout restart after the release.",
      marks: [[21, 28]],
    });
    expect(match?.snippet.slice(...(match.marks[0] ?? [0, 0]))).toBe("rollout");
  });

  it("ranks a name match above a file match, and keeps the name match's fields", async () => {
    const found = await matchesOf("q=lint");
    expect(Object.keys(found)).toEqual(["@team/lint-check", "@tools/deploy-gamma"]);
    expect(found["@team/lint-check"]).toEqual(["name", "description"]);
    expect(found["@tools/deploy-gamma"]).toEqual([
      expect.objectContaining({ field: "contents", path: "notes/lint.md" }),
    ]);
  });

  it("shows a file match next to a name match for the same item", async () => {
    const found = await matchesOf("q=alpha");
    expect(found["@team/deploy-alpha"]).toEqual([
      "name",
      "description",
      expect.objectContaining({ field: "contents", path: "ronne.yaml" }),
    ]);
  });

  it("never shows a file of an item the reader can't open", async () => {
    // Olly isn't in lab: its item, though its file has the word, isn't found, and no snippet shows.
    const forOlly = await matchesOf("q=kubectl", ollyToken);
    expect(Object.keys(forOlly).sort()).toEqual(["@team/deploy-alpha", "@tools/deploy-gamma"]);
    expect(JSON.stringify(forOlly)).not.toContain("secrets");
    const forMia = await matchesOf("q=kubectl", miaToken);
    expect(forMia["@lab/secret/deploy-lab"]).toEqual([
      expect.objectContaining({ snippet: "The lab's kubectl secrets live here." }),
    ]);
    // The catalogue's page as Mia: the same snippets, by id.
    const page = await browseCatalogue(asMia, { q: "kubectl" }, app);
    expect(page.snippets?.[ids.lab]?.path).toBe("SKILL.md");
  });

  it("shows nothing from an index a step behind: a scope moved into a private workspace", async () => {
    const lab = await t.db
      .selectFrom("workspaces")
      .select("id")
      .where("name", "=", "lab")
      .executeTakeFirstOrThrow();
    // Moved with no revision raise: the index still places gamma in the public workspace.
    await t.db
      .updateTable("scopes")
      .set({ workspace_id: lab.id })
      .where("name", "=", "tools")
      .execute();
    const asOlly = await matchesOf("q=linter", ollyToken);
    expect(asOlly).toEqual({});
    expect(await matchesOf("q=linter", miaToken)).toEqual({
      "@lab/tools/deploy-gamma": [expect.objectContaining({ path: "notes/lint.md" })],
    });
  });

  it("leaves a file match out of the API when its text changed since the index read it", async () => {
    // The listed version's row rewritten without the word, and no revision raise.
    await withText(ids.alpha, [{ path: "SKILL.md", text: "Nothing here now." }]);
    expect(await matchesOf("q=rollout")).toEqual({ "@team/deploy-alpha": [] });
  });
});

describe("no file text from an index a step behind (144, 142's cases with contents)", () => {
  const labId = async () =>
    (
      await t.db
        .selectFrom("workspaces")
        .select("id")
        .where("name", "=", "lab")
        .executeTakeFirstOrThrow()
    ).id;

  beforeEach(async () => {
    await withText(ids.alpha, [{ path: "SKILL.md", text: "Runs kubectl rollout restart." }]);
    await withText(ids.lab, [{ path: "SKILL.md", text: "The lab's kubectl topsecret here." }]);
    await withText(ids.gamma, [{ path: "notes/x.md", text: "gamma kubectl topsecret notes" }]);
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
  });

  it("shows none to a member removed from the workspace", async () => {
    expect(JSON.stringify(await matchesOf("q=topsecret", miaToken))).toContain("lab's");
    await t.db
      .deleteFrom("workspace_members")
      .where("workspace_id", "=", await labId())
      .execute();
    expect(JSON.stringify(await matchesOf("q=topsecret", miaToken))).not.toContain("lab's");
  });

  it("shows none to a non-member once the workspace is made private", async () => {
    const pub = await seedWorkspace(t, "pub", "public");
    await t.db
      .updateTable("scopes")
      .set({ workspace_id: pub })
      .where("name", "=", "tools")
      .execute();
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
    expect(JSON.stringify(await matchesOf("q=topsecret", ollyToken))).toContain("gamma kubectl");
    await t.db
      .updateTable("workspaces")
      .set({ visibility: "private" })
      .where("id", "=", pub)
      .execute();
    expect(JSON.stringify(await matchesOf("q=topsecret", ollyToken))).not.toContain("gamma");
  });

  it("shows root none of an item just moved into another user's personal workspace, and keeps a named workspace to itself", async () => {
    const mia = await t.db
      .selectFrom("user")
      .select("id")
      .where("email", "=", "mia@example.com")
      .executeTakeFirstOrThrow();
    const personal = await seedWorkspace(t, "mia-personal", "private");
    await t.db
      .updateTable("workspaces")
      .set({ owner_id: mia.id })
      .where("id", "=", personal)
      .execute();
    await t.db
      .updateTable("scopes")
      .set({ workspace_id: personal })
      .where("name", "=", "tools")
      .execute();
    expect(JSON.stringify(await matchesOf("q=topsecret"))).not.toContain("gamma kubectl");
    const lab = await matchesOf("q=topsecret&workspace=lab");
    expect(Object.keys(lab)).toEqual(["@lab/secret/deploy-lab"]);
    expect(await matchesOf("q=topsecret&workspace=lab", ollyToken)).toEqual({});
  });

  it("takes the snippet from the listed version now, and indexes a new one's text after the update", async () => {
    const relist = async (itemId: string, version: string, text: string | null) => {
      const { listed_version_id } = await t.db
        .selectFrom("items")
        .select("listed_version_id")
        .where("id", "=", itemId)
        .executeTakeFirstOrThrow();
      const row = await t.db
        .selectFrom("item_versions")
        .selectAll()
        .where("id", "=", listed_version_id as string)
        .executeTakeFirstOrThrow();
      const id = newId();
      await t.db
        .insertInto("item_versions")
        .values({ ...row, id, version })
        .execute();
      await t.db
        .updateTable("items")
        .set({ listed_version_id: id })
        .where("id", "=", itemId)
        .execute();
      if (text !== null)
        await kyselySearchTextRepository(t.db, t.dialect).put(
          id,
          { files: [{ path: "NEW.md", text }], filesIndexed: 1, filesSkipped: 0, truncated: false },
          new Date(),
        );
    };
    // Relisted without a revision raise: the old version's words find it, its new text doesn't have them.
    await relist(ids.alpha, "2.0.0", "Nothing to see.");
    expect(await matchesOf("q=rollout")).toEqual({ "@team/deploy-alpha": [] });
    await relist(ids.alpha, "3.0.0", null);
    expect(await matchesOf("q=rollout")).toEqual({ "@team/deploy-alpha": [] });
    await t.db
      .updateTable("items")
      .set({ listed_version_id: null })
      .where("id", "=", ids.alpha)
      .execute();
    expect(await matchesOf("q=rollout")).toEqual({});
    await relist(ids.gamma, "2.0.0", "fresh zebrafish words");
    await bumpCatalogueRevision(t.db);
    await searchIndexReady(app);
    expect(await matchesOf("q=zebrafish")).toEqual({
      "@tools/deploy-gamma": [expect.objectContaining({ path: "NEW.md" })],
    });
    expect(JSON.stringify(await matchesOf("q=topsecret"))).not.toContain("gamma kubectl");
  });

  it("gives the catalogue's page no snippet of an item the reader can't open, in every sort", async () => {
    await t.db
      .updateTable("scopes")
      .set({ workspace_id: await labId() })
      .where("name", "=", "tools")
      .execute();
    const result = await signIn(
      new Headers(),
      { email: "olly@example.com", password, rememberMe: false },
      app,
    );
    if (!result.ok) throw new Error(result.error);
    const asOlly = cookieHeaders(result.headers.get("set-cookie"));
    for (const sort of ["relevance", "recent", "name", "installs"]) {
      const page = await browseCatalogue(asOlly, { q: "topsecret", sort }, app);
      expect(page.entries).toEqual([]);
      expect(page.snippets).toEqual({});
    }
  });
});
