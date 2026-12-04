import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bumpCatalogueRevision } from "../../../db/catalogue-revision";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { Logger } from "../../../log";
import { createRoot } from "../../identity/actions/root-account";
import { seedReleasedItem, seedUser, seedWorkspace } from "../../shelves/repositories/test-seed";
import { type Viewer, visibleWorkspaces } from "../../workspaces/models/viewer";
import type { WorkspaceVisibility } from "../../workspaces/models/workspace";
import { GLOBAL_WORKSPACE_ID } from "../../workspaces/models/workspace";
import { kyselySearchSourceRepository } from "../repositories/kysely-search-source-repository";
import { kyselySearchTextRepository } from "../repositories/kysely-search-text-repository";
import { kyselySearchViewRepository } from "../repositories/kysely-search-view-repository";
import { miniSearchIndex } from "../repositories/minisearch-index";
import type { SearchSourceRepository } from "../repositories/search-source-repository";
import {
  type ItemSearch,
  keepSearchCurrent,
  newSearchState,
  pageOfHits,
  SEARCH_RETRY_MS,
  type SearchDeps,
  searchItems,
  snippetsOf,
} from "./search";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: string;
let clock: number;
let lines: { event: string; fields: Record<string, unknown> }[];

const log: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  event: (event, fields = {}) => {
    lines.push({ event, fields: fields as Record<string, unknown> });
  },
  child: () => log,
};

beforeEach(async () => {
  t = await createTestDb();
  ({ id: root } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: "correct horse battery",
  }));
  clock = 1_000_000;
  lines = [];
});
afterEach(() => t.cleanup());

const scope = async (name: string, workspaceId: string) => {
  const id = newId();
  await t.db
    .insertInto("scopes")
    .values({
      id,
      name,
      description: "",
      created_by: null,
      created_at: toDbDate(new Date(), t.dialect),
      workspace_id: workspaceId,
    })
    .execute();
  return id;
};

/** The viewer as each request builds it (093): from the workspaces now and the memberships given. */
const viewerOf = async (
  user: { id: string; role: "user" | "root" } | null,
  memberOf: string[] = [],
): Promise<Viewer> => {
  const rows = await t.db.selectFrom("workspaces").select(["id", "visibility"]).execute();
  return visibleWorkspaces(
    user && {
      id: user.id,
      role: user.role,
      workspaces: Object.fromEntries(memberOf.map((id) => [id, "user" as const])),
    },
    rows.map((row) => ({ id: row.id, visibility: row.visibility as WorkspaceVisibility })),
  );
};

const depsWith = (
  source: SearchSourceRepository = kyselySearchSourceRepository(t.db),
): SearchDeps => ({
  state: newSearchState(),
  source,
  createIndex: miniSearchIndex,
  log,
  now: () => clock,
});

const ready = async (deps: SearchDeps) => {
  await (await keepSearchCurrent(deps)).running;
  expect(deps.state.index).not.toBeNull();
};

const ids = async (deps: SearchDeps, viewer: Viewer, query: ItemSearch) => {
  const answer = await searchItems(
    deps,
    kyselySearchViewRepository(t.db, t.dialect, viewer),
    query,
  );
  if (answer.status !== "ready") throw new Error("not built");
  return answer.hits.map((hit) => hit.id).sort();
};

/** A public item, a private workspace's item, and one in a user's personal workspace. */
const seed = async () => {
  const uma = await seedUser(t, "Uma");
  const vic = await seedUser(t, "Vic");
  const lab = await seedWorkspace(t, "lab", "private");
  const personal = await seedWorkspace(t, "uma-personal", "private");
  await t.db.updateTable("workspaces").set({ owner_id: uma }).where("id", "=", personal).execute();
  await scope("team", GLOBAL_WORKSPACE_ID);
  await scope("secret", lab);
  await scope("mine", personal);
  const shared = (await seedReleasedItem(t, "team", "deploy-shared", root)).itemId;
  const labItem = (await seedReleasedItem(t, "secret", "deploy-lab", root)).itemId;
  const umaItem = (await seedReleasedItem(t, "mine", "deploy-uma", root)).itemId;
  return { uma, vic, lab, personal, shared, labItem, umaItem };
};

describe("the search service (142)", () => {
  it("finds for a member, a non-member, root and nobody signed in what each may see", async () => {
    const s = await seed();
    const deps = depsWith();
    await ready(deps);
    const query = { q: "deploy" };
    expect(
      await ids(deps, await viewerOf({ id: s.uma, role: "user" }, [s.lab, s.personal]), query),
    ).toEqual([s.shared, s.labItem, s.umaItem].sort());
    expect(await ids(deps, await viewerOf({ id: s.vic, role: "user" }), query)).toEqual([s.shared]);
    // Root: everything but other users' personal workspaces…
    expect(await ids(deps, await viewerOf({ id: root, role: "root" }), query)).toEqual(
      [s.shared, s.labItem].sort(),
    );
    // …unless one is named, as the catalogue does (114).
    expect(
      await ids(deps, await viewerOf({ id: root, role: "root" }), {
        q: "deploy",
        workspace: "uma-personal",
      }),
    ).toEqual([s.umaItem]);
    // A user naming another's personal workspace, or a private one they're not in, finds nothing.
    expect(
      await ids(deps, await viewerOf({ id: s.vic, role: "user" }), {
        q: "deploy",
        workspace: "uma-personal",
      }),
    ).toEqual([]);
    expect(
      await ids(deps, await viewerOf({ id: s.vic, role: "user" }), {
        q: "deploy",
        workspace: "lab",
      }),
    ).toEqual([]);
    expect(await ids(deps, await viewerOf(null), query)).toEqual([]);
  });

  it("names a workspace exactly, and filters by type", async () => {
    const s = await seed();
    const deps = depsWith();
    await ready(deps);
    const uma = await viewerOf({ id: s.uma, role: "user" }, [s.lab, s.personal]);
    expect(await ids(deps, uma, { q: "deploy", workspace: " LAB " })).toEqual([s.labItem]);
    expect(await ids(deps, uma, { q: "deploy", workspace: "la" })).toEqual([]);
    expect(await ids(deps, uma, { q: "deploy", types: ["agent"] })).toEqual([]);
    expect(await ids(deps, uma, { q: "deploy", types: ["skill"] })).toHaveLength(3);
  });

  it("shows nothing the database wouldn't from an index a step behind", async () => {
    const s = await seed();
    const deps = depsWith();
    await ready(deps);
    // Updates are kept from running, so the index stays as it was.
    deps.state.failedAt = clock;
    const before = await viewerOf({ id: s.vic, role: "user" }, [s.lab]);
    expect(await ids(deps, before, { q: "deploy" })).toEqual([s.shared, s.labItem].sort());

    // A member removed: their next request's viewer no longer has the workspace.
    expect(await ids(deps, await viewerOf({ id: s.vic, role: "user" }), { q: "deploy" })).toEqual([
      s.shared,
    ]);

    // A workspace made private: the viewer built after it no longer sees it.
    const open = await seedWorkspace(t, "open");
    await scope("pub", open);
    const openItem = (await seedReleasedItem(t, "pub", "deploy-open", root)).itemId;
    deps.state.failedAt = null;
    await ready(deps);
    await (await keepSearchCurrent(deps)).running;
    deps.state.failedAt = clock;
    expect(await ids(deps, await viewerOf({ id: s.vic, role: "user" }), { q: "deploy" })).toContain(
      openItem,
    );
    await t.db
      .updateTable("workspaces")
      .set({ visibility: "private" })
      .where("id", "=", open)
      .execute();
    await bumpCatalogueRevision(t.db);
    expect(
      await ids(deps, await viewerOf({ id: s.vic, role: "user" }), { q: "deploy" }),
    ).not.toContain(openItem);

    // A scope moved out of a public workspace into the private one, the index still placing its
    // item where it was: the engine returns it, the database drops it.
    await t.db
      .updateTable("scopes")
      .set({ workspace_id: s.lab })
      .where("name", "=", "team")
      .execute();
    await bumpCatalogueRevision(t.db);
    const vic = await viewerOf({ id: s.vic, role: "user" });
    const answer = await searchItems(deps, kyselySearchViewRepository(t.db, t.dialect, vic), {
      q: "deploy",
    });
    expect(answer.status === "ready" && answer.hits.map((hit) => hit.id)).not.toContain(s.shared);
    const stale = await deps.state.index?.search({
      text: "deploy",
      workspaceIds: [GLOBAL_WORKSPACE_ID],
      limit: 10,
    });
    expect(stale?.map((hit) => hit.id)).toContain(s.shared);
  });

  it("answers `building` until the first build ends, so the caller uses LIKE", async () => {
    await seed();
    const deps = depsWith();
    const viewer = await viewerOf({ id: root, role: "root" });
    const view = kyselySearchViewRepository(t.db, t.dialect, viewer);
    const first = searchItems(deps, view, { q: "deploy" });
    expect(await first).toEqual({ status: "building" });
    expect(deps.state.running).not.toBeNull();
    await deps.state.running;
    expect((await searchItems(deps, view, { q: "deploy" })).status).toBe("ready");
    expect(lines.map((line) => line.event)).toContain("search.built");
  });

  it("keeps the index as it is when an update fails, and tries again after a minute", async () => {
    const s = await seed();
    const real = kyselySearchSourceRepository(t.db);
    let failing = false;
    const source: SearchSourceRepository = {
      revision: () => real.revision(),
      listedPage: async (after, size) => {
        if (failing) throw new Error("database down");
        return real.listedPage(after, size);
      },
      contents: (ids) => real.contents(ids),
    };
    const deps = depsWith(source);
    await ready(deps);
    const viewer = await viewerOf({ id: root, role: "root" });
    await t.db.updateTable("item_versions").set({ description: "kubernetes now" }).execute();
    await bumpCatalogueRevision(t.db);
    failing = true;
    await (await keepSearchCurrent(deps)).running;
    expect(lines.at(-1)?.event).toBe("search.update_failed");
    expect(await ids(deps, viewer, { q: "deploy" })).toEqual([s.shared, s.labItem].sort());
    expect(await ids(deps, viewer, { q: "kubernetes" })).toEqual([]);
    // Within the minute nothing is tried; after it, the update runs.
    failing = false;
    expect((await keepSearchCurrent(deps)).running).toBeNull();
    clock += SEARCH_RETRY_MS;
    await (await keepSearchCurrent(deps)).running;
    expect(lines.at(-1)?.event).toBe("search.updated");
    expect(await ids(deps, viewer, { q: "kubernetes" })).toEqual([s.shared, s.labItem].sort());
  });

  it("starts the cursor again at the top when the revision changed", async () => {
    await scope("many", GLOBAL_WORKSPACE_ID);
    for (let i = 0; i < 5; i++) await seedReleasedItem(t, "many", `lint-${i}`, root);
    const deps = depsWith();
    await ready(deps);
    const view = kyselySearchViewRepository(
      t.db,
      t.dialect,
      await viewerOf({ id: root, role: "root" }),
    );
    const answer = await searchItems(deps, view, { q: "lint" });
    if (answer.status !== "ready") throw new Error("not built");
    const first = pageOfHits(answer, undefined, 2);
    const second = pageOfHits(answer, first.next ?? undefined, 2);
    expect(second.hits.map((hit) => hit.id)).toEqual(answer.hits.slice(2, 4).map((hit) => hit.id));
    const third = pageOfHits(answer, second.next ?? undefined, 2);
    expect(third.hits).toHaveLength(1);
    expect(third.next).toBeNull();
    const moved = {
      ...answer,
      revision: { ...answer.revision, revision: answer.revision.revision + 1 },
    };
    expect(pageOfHits(moved, first.next ?? undefined, 2).hits).toEqual(first.hits);
    expect(pageOfHits(answer, "not a cursor", 2).hits).toEqual(first.hits);
  });

  it("refuses a query past 100 characters and never logs one", async () => {
    await seed();
    const deps = depsWith();
    await ready(deps);
    const view = kyselySearchViewRepository(
      t.db,
      t.dialect,
      await viewerOf({ id: root, role: "root" }),
    );
    await expect(searchItems(deps, view, { q: "x".repeat(101) })).rejects.toThrow("at most 100");
    await searchItems(deps, view, { q: "deploy-secret-words" });
    expect(JSON.stringify(lines)).not.toContain("deploy-secret-words");
  });

  it("leaves out, for root, an item just moved into another user's personal workspace", async () => {
    const s = await seed();
    const deps = depsWith();
    await ready(deps);
    // The index a step behind: it still places the item in `global`.
    deps.state.failedAt = clock;
    await t.db
      .updateTable("scopes")
      .set({ workspace_id: s.personal })
      .where("name", "=", "team")
      .execute();
    await bumpCatalogueRevision(t.db);
    const rootViewer = await viewerOf({ id: root, role: "root" });
    expect(await ids(deps, rootViewer, { q: "deploy" })).toEqual([s.labItem]);
    // Named, the index still places it in `global`, so only once the update has run is it found
    // there, as in the catalogue (114).
    expect(await ids(deps, rootViewer, { q: "deploy", workspace: "uma-personal" })).toEqual([
      s.umaItem,
    ]);
    deps.state.failedAt = null;
    await (await keepSearchCurrent(deps)).running;
    expect(await ids(deps, rootViewer, { q: "deploy", workspace: "uma-personal" })).toEqual(
      [s.shared, s.umaItem].sort(),
    );
    expect(await ids(deps, rootViewer, { q: "deploy" })).toEqual([s.labItem]);
  });

  it("keeps a named workspace's search to that workspace, from an index a step behind", async () => {
    const s = await seed();
    const deps = depsWith();
    await ready(deps);
    deps.state.failedAt = clock;
    // Moved out of `lab` into `global`; the index still places it in `lab`.
    await t.db
      .updateTable("scopes")
      .set({ workspace_id: GLOBAL_WORKSPACE_ID })
      .where("name", "=", "secret")
      .execute();
    await bumpCatalogueRevision(t.db);
    const uma = await viewerOf({ id: s.uma, role: "user" }, [s.lab, s.personal]);
    expect(await ids(deps, uma, { q: "deploy", workspace: "lab" })).toEqual([]);
  });

  it("starts one build for searches at once, and one more round for a change during an update", async () => {
    await seed();
    const real = kyselySearchSourceRepository(t.db);
    const deps = depsWith();
    const view = kyselySearchViewRepository(
      t.db,
      t.dialect,
      await viewerOf({ id: root, role: "root" }),
    );
    const answers = await Promise.all(
      [1, 2, 3].map(() => searchItems(deps, view, { q: "deploy" })),
    );
    expect(answers.map((answer) => answer.status)).toEqual(["building", "building", "building"]);
    await deps.state.running;
    expect(lines.filter((line) => line.event === "search.built")).toHaveLength(1);

    // A change lands while the update reads its first page.
    let bumped = false;
    deps.source = {
      revision: () => real.revision(),
      listedPage: async (after, size) => {
        const page = await real.listedPage(after, size);
        if (!bumped) {
          bumped = true;
          await t.db.updateTable("item_versions").set({ description: "kubernetes" }).execute();
          await bumpCatalogueRevision(t.db);
        }
        return page;
      },
      contents: (ids) => real.contents(ids),
    };
    await bumpCatalogueRevision(t.db);
    const runs = await Promise.all([keepSearchCurrent(deps), keepSearchCurrent(deps)]);
    expect(runs[0].running).not.toBeNull();
    // The second call joins the running update, or, when that update ended before its revision
    // read came back (a busy pool), finds the index current: never a second update.
    expect([runs[0].running, null]).toContain(runs[1].running);
    await runs[0].running;
    expect(lines.filter((line) => line.event === "search.updated")).toHaveLength(2);
    expect(deps.state.revision).toEqual(await real.revision());
    expect(
      await ids(deps, await viewerOf({ id: root, role: "root" }), { q: "kubernetes" }),
    ).toHaveLength(2);
  });

  it("compares a named workspace byte for byte, whatever the collation", async () => {
    const s = await seed();
    const deps = depsWith();
    await ready(deps);
    const rootViewer = await viewerOf({ id: root, role: "root" });
    const vic = await viewerOf({ id: s.vic, role: "user" });
    // MySQL's and MariaDB's collations would take these for `uma-personal` and `lab`.
    expect(await ids(deps, rootViewer, { q: "deploy", workspace: "uma-personál" })).toEqual([]);
    expect(await ids(deps, rootViewer, { q: "deploy", workspace: "läb" })).toEqual([]);
    for (const workspace of ["UMA-PERSONAL", "uma-personal ", "%", "uma_personal", "_ab"])
      expect(await ids(deps, vic, { q: "deploy", workspace })).toEqual([]);
  });

  it("retries after a clock set back, and logs a database that's down once a minute", async () => {
    const s = await seed();
    const real = kyselySearchSourceRepository(t.db);
    let down = false;
    const deps = depsWith({
      revision: async () => {
        if (down) throw new Error("database down");
        return real.revision();
      },
      listedPage: (after, size) => real.listedPage(after, size),
      contents: (ids) => real.contents(ids),
    });
    await ready(deps);
    const view = kyselySearchViewRepository(
      t.db,
      t.dialect,
      await viewerOf({ id: root, role: "root" }),
    );
    down = true;
    for (let i = 0; i < 5; i++)
      expect((await searchItems(deps, view, { q: "deploy" })).status).toBe("ready");
    expect(lines.filter((line) => line.event === "search.update_failed")).toHaveLength(1);
    // The clock set back an hour: the next search tries again rather than waiting for it.
    down = false;
    await t.db.updateTable("item_versions").set({ description: "kubernetes" }).execute();
    await bumpCatalogueRevision(t.db);
    clock -= 3_600_000;
    await (await keepSearchCurrent(deps)).running;
    expect(
      await ids(deps, await viewerOf({ id: root, role: "root" }), { q: "kubernetes" }),
    ).toEqual([s.shared, s.labItem].sort());
  });

  it("drops a hit whose listed version went away, from an index a step behind", async () => {
    const s = await seed();
    const deps = depsWith();
    await ready(deps);
    deps.state.failedAt = clock;
    await t.db
      .updateTable("items")
      .set({ listed_version_id: null })
      .where("id", "=", s.shared)
      .execute();
    await bumpCatalogueRevision(t.db);
    const rootViewer = await viewerOf({ id: root, role: "root" });
    expect(
      await deps.state.index?.search({
        text: "deploy",
        workspaceIds: [GLOBAL_WORKSPACE_ID],
        limit: 10,
      }),
    ).toHaveLength(1);
    expect(await ids(deps, rootViewer, { q: "deploy" })).toEqual([s.labItem]);
  });
});

/** The listed version's text for search (144), as publish or the backfill writes it. */
const withText = async (itemId: string, text: string) => {
  const { listed_version_id } = await t.db
    .selectFrom("items")
    .select("listed_version_id")
    .where("id", "=", itemId)
    .executeTakeFirstOrThrow();
  await kyselySearchTextRepository(t.db, t.dialect).put(
    listed_version_id ?? "",
    { files: [{ path: "SKILL.md", text }], filesIndexed: 1, filesSkipped: 0, truncated: false },
    new Date(),
  );
};

describe("file contents in the index (144)", () => {
  it("indexes a version's text once its row arrives, as the backfill writes it", async () => {
    const s = await seed();
    const deps = depsWith();
    await ready(deps);
    const rootViewer = await viewerOf({ id: root, role: "root" });
    expect(await ids(deps, rootViewer, { q: "helmfile" })).toEqual([]);
    // The backfill's batch: the row, then the revision raised in the same transaction.
    await kyselySearchTextRepository(t.db, t.dialect).putBatch(
      [
        {
          versionId: (
            await t.db
              .selectFrom("items")
              .select("listed_version_id")
              .where("id", "=", s.shared)
              .executeTakeFirstOrThrow()
          ).listed_version_id as string,
          text: {
            files: [{ path: "SKILL.md", text: "Applies the helmfile." }],
            filesIndexed: 1,
            filesSkipped: 0,
            truncated: false,
          },
        },
      ],
      new Date(),
    );
    await ready(deps);
    expect(await ids(deps, rootViewer, { q: "helmfile" })).toEqual([s.shared]);
    expect(lines.filter((line) => line.event === "search.updated").at(-1)?.fields).toMatchObject({
      changed: 1,
    });
  });

  it("leaves contents out with RONNE_SEARCH_CONTENTS=off, and the rest as it was", async () => {
    const s = await seed();
    await withText(s.shared, "Applies the helmfile.");
    const off = depsWith(kyselySearchSourceRepository(t.db, { contents: false }));
    await ready(off);
    const rootViewer = await viewerOf({ id: root, role: "root" });
    expect(await ids(off, rootViewer, { q: "helmfile" })).toEqual([]);
    expect(await ids(off, rootViewer, { q: "deploy-shared" })).toEqual([s.shared]);
    // A row arriving changes no fingerprint when contents are off: nothing to re-index.
    await withText(s.labItem, "More helmfile.");
    await bumpCatalogueRevision(t.db);
    await ready(off);
    expect(lines.filter((line) => line.event === "search.updated").at(-1)?.fields).toMatchObject({
      changed: 0,
    });
    const on = depsWith();
    await ready(on);
    expect(await ids(on, rootViewer, { q: "helmfile" })).toEqual([s.labItem, s.shared].sort());
  });

  it("reads a listed version's text only for an item the viewer sees", async () => {
    const s = await seed();
    await withText(s.shared, "Shared text.");
    await withText(s.labItem, "Lab text.");
    await withText(s.umaItem, "Uma's text.");
    const texts = async (viewer: Viewer) =>
      [
        ...(
          await kyselySearchViewRepository(t.db, t.dialect, viewer).listedTexts([
            s.shared,
            s.labItem,
            s.umaItem,
          ])
        ).keys(),
      ].sort();
    expect(await texts(await viewerOf({ id: s.vic, role: "user" }))).toEqual([s.shared]);
    expect(await texts(await viewerOf(null))).toEqual([]);
    expect(await texts(await viewerOf({ id: s.uma, role: "user" }, [s.lab, s.personal]))).toEqual(
      [s.shared, s.labItem, s.umaItem].sort(),
    );
    // Root, every workspace but other users' personal ones (114), as the catalogue reads them.
    expect(await texts(await viewerOf({ id: root, role: "root" }))).toEqual(
      expect.arrayContaining([s.shared, s.labItem]),
    );
  });

  it("gives snippets for the given hits only, after reading them again with the viewer", async () => {
    const s = await seed();
    await withText(s.shared, "Runs the helmfile apply.");
    await withText(s.labItem, "The lab's helmfile secrets.");
    const vic = kyselySearchViewRepository(
      t.db,
      t.dialect,
      await viewerOf({ id: s.vic, role: "user" }),
    );
    // A hit for the lab item, as a stale index could give: the read through the viewer drops it.
    const snippets = await snippetsOf(vic, [
      { id: s.shared, matches: ["contents"], contentsTerms: ["helmfile"] },
      { id: s.labItem, matches: ["contents"], contentsTerms: ["helmfile"] },
    ]);
    expect(Object.keys(snippets)).toEqual([s.shared]);
    expect(snippets[s.shared]).toEqual({
      path: "SKILL.md",
      text: "Runs the helmfile apply.",
      marks: [[9, 17]],
    });
  });
});

describe("contents after the witness of task 5 (144)", () => {
  it("reads text at an update only for the items it re-indexes", async () => {
    const s = await seed();
    await withText(s.shared, "Applies the helmfile.");
    await withText(s.labItem, "Lab words.");
    const real = kyselySearchSourceRepository(t.db);
    const asked: string[][] = [];
    const deps = depsWith({
      ...real,
      contents: async (versionIds) => {
        asked.push([...versionIds]);
        return real.contents(versionIds);
      },
    });
    await ready(deps);
    expect(asked.flat()).toHaveLength(3);
    asked.length = 0;
    await withText(s.umaItem, "Uma's words.");
    await bumpCatalogueRevision(t.db);
    await ready(deps);
    const { listed_version_id } = await t.db
      .selectFrom("items")
      .select("listed_version_id")
      .where("id", "=", s.umaItem)
      .executeTakeFirstOrThrow();
    expect(asked.flat()).toEqual([listed_version_id]);
  });

  it("indexes a row written under a higher cap only up to today's", async () => {
    const s = await seed();
    await withText(s.shared, `${"early ".repeat(2000)}latecomer`);
    const rootViewer = await viewerOf({ id: root, role: "root" });
    const small = depsWith(
      kyselySearchSourceRepository(t.db, { contents: true, maxBytes: 8 * 1024 }),
    );
    await ready(small);
    expect(await ids(small, rootViewer, { q: "early" })).toEqual([s.shared]);
    expect(await ids(small, rootViewer, { q: "latecomer" })).toEqual([]);
    const whole = depsWith();
    await ready(whole);
    expect(await ids(whole, rootViewer, { q: "latecomer" })).toEqual([s.shared]);
  });
});
