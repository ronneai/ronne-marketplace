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
  testAppAuth,
  testRateLimitStore,
} from "../domains/identity/testing/test-auth";
import { browseCatalogue } from "../domains/items/actions/catalogue";
import { SEARCH_PERSON_LIMIT } from "../domains/items/models/search-limit";
import { searchIndexReady } from "../domains/search/actions/search";
import { seedReleasedItem } from "../domains/shelves/repositories/test-seed";
import { GLOBAL_WORKSPACE_ID } from "../domains/workspaces/models/workspace";
import { listItems, type RegistryApiDeps } from "./registry-api";

// 210: searches with words count against their person's minute, 60 of them, in the database (109),
// the catalogue page and the API together; browsing without words never counts.
let t: TestDb;
let app: AppAuth;
let deps: RegistryApiDeps;
let rootId: string;
let rootToken: string;
let miaToken: string;
let asRoot: Headers;
const password = "correct horse battery";

beforeEach(async () => {
  t = await createTestDb();
  // The database's store, as the running app counts (109).
  app = testAppAuth(t, { rateLimits: testRateLimitStore(t) });
  deps = {
    app,
    guard: { ready: async () => true, authenticate: (value) => authenticateToken(value, app) },
  };
  ({ id: rootId } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password,
  }));
  await createTestUser(app, { email: "mia@example.com", password });
  await t.db
    .insertInto("scopes")
    .values({
      id: newId(),
      name: "team",
      description: "",
      created_by: null,
      created_at: toDbDate(new Date(), t.dialect),
      workspace_id: GLOBAL_WORKSPACE_ID,
    })
    .execute();
  await seedReleasedItem(t, "team", "deploy-alpha", rootId);
  await bumpCatalogueRevision(t.db);
  const tokenFor = async (email: string) => {
    const result = await exchangePassword({ email, password, name: "test" }, new Headers(), app);
    if (!result.ok) throw new Error("no token");
    return result.token.token;
  };
  rootToken = await tokenFor("root@example.com");
  miaToken = await tokenFor("mia@example.com");
  const result = await signIn(
    new Headers(),
    { email: "root@example.com", password, rememberMe: false },
    app,
  );
  if (!result.ok) throw new Error(result.error);
  asRoot = cookieHeaders(result.headers.get("set-cookie"));
  await searchIndexReady(app);
});
afterEach(async () => {
  await t.cleanup();
});

const api = (query: string, token = rootToken) =>
  listItems(
    new Request(`http://localhost:3000/api/v1/items?${query}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
    deps,
  );

/** Uses up `count` of root's searches this minute, as earlier searches would have. */
const searched = async (count: number) => {
  for (let i = 0; i < count; i++)
    await app.rateLimits.consume([{ limit: SEARCH_PERSON_LIMIT, key: rootId }], Date.now());
};

describe("the search rate limit (210)", () => {
  it("lets a person make 60 searches a minute, then refuses the catalogue's with a notice", async () => {
    await searched(59);
    const last = await browseCatalogue(asRoot, { q: "deploy" }, app);
    expect(last.rateLimited).toBe(false);
    expect(last.entries.map((e) => e.name)).toEqual(["deploy-alpha"]);

    const refused = await browseCatalogue(asRoot, { q: "deploy", type: "skill" }, app);
    expect(refused.rateLimited).toBe(true);
    expect(refused.entries).toEqual([]);
    expect(refused.nextCursor).toBeNull();
    // The filters stay, to change; what was asked is kept as it was understood.
    expect(refused.scopes).toEqual(["team"]);
    expect(refused.query.q).toBe("deploy");
    expect(refused.query.types).toEqual(["skill"]);
    expect(refused.typeCounts.every((c) => c.count === 0)).toBe(true);
  });

  it("never counts browsing without words, so it goes on working at the limit", async () => {
    await searched(60);
    for (const q of [undefined, "", "   "]) {
      const page = await browseCatalogue(asRoot, { q }, app);
      expect(page.rateLimited).toBe(false);
      expect(page.entries.map((e) => e.name)).toEqual(["deploy-alpha"]);
    }
    expect((await api("type=skill")).status).toBe(200);
    expect((await api("q=")).status).toBe(200);
  });

  it("counts the API's searches with the catalogue's, and answers 429 with retry-after", async () => {
    await searched(58);
    expect((await browseCatalogue(asRoot, { q: "deploy" }, app)).rateLimited).toBe(false);
    expect((await api("q=deploy")).status).toBe(200);
    const refused = await api("q=deploy");
    expect(refused.status).toBe(429);
    const wait = Number(refused.headers.get("retry-after"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(60);
    expect(await refused.json()).toEqual({
      error: {
        code: "rate_limited",
        message: "Too many searches. Try again in a minute.",
        details: { retryAfterSeconds: wait },
      },
    });
    // The catalogue page is refused too: one minute for both.
    expect((await browseCatalogue(asRoot, { q: "deploy" }, app)).rateLimited).toBe(true);
  });

  it("counts each person apart", async () => {
    await searched(60);
    expect((await api("q=deploy")).status).toBe(429);
    expect((await api("q=deploy", miaToken)).status).toBe(200);
  });

  it("refuses nothing once the minute is over", async () => {
    // The window began a minute ago: its counts no longer apply.
    const before = Date.now() - 61_000;
    for (let i = 0; i < 60; i++)
      await app.rateLimits.consume([{ limit: SEARCH_PERSON_LIMIT, key: rootId }], before);
    expect((await api("q=deploy")).status).toBe(200);
  });
});
