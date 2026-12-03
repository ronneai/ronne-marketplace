import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { createRoot } from "../../identity/actions/root-account";
import { kyselyItemRepository } from "../../items/repositories/kysely-item-repository";
import { seedReleasedItem, seedWorkspace } from "../../shelves/repositories/test-seed";
import { UNFILTERED } from "../../workspaces/models/viewer";
import { GLOBAL_WORKSPACE_ID } from "../../workspaces/models/workspace";
import { kyselyWorkspaceRepository } from "../../workspaces/repositories/kysely-workspace-repository";
import type { SearchDocument, SearchIndex } from "../models/search";
import { kyselySearchSourceRepository } from "../repositories/kysely-search-source-repository";
import { miniSearchIndex } from "../repositories/minisearch-index";
import { buildSearchIndex, SEARCH_PAGE_SIZE, updateSearchIndex } from "./search-index";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: string;

beforeEach(async () => {
  t = await createTestDb();
  ({ id: root } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: "correct horse battery",
  }));
});
afterEach(() => t.cleanup());

const scope = async (name: string, workspaceId = GLOBAL_WORKSPACE_ID) => {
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

/** The index, counting the ids each `put` and `remove` gets. */
const counted = () => {
  const index = miniSearchIndex();
  const put: string[] = [];
  const removed: string[] = [];
  const wrapped: SearchIndex = {
    ...index,
    put: async (documents: readonly SearchDocument[]) => {
      put.push(...documents.map((document) => document.id));
      await index.put(documents);
    },
    remove: async (ids: readonly string[]) => {
      removed.push(...ids);
      await index.remove(ids);
    },
  };
  return { index: wrapped, put, removed };
};

const find = async (index: SearchIndex, text: string, workspaceIds: string[]) =>
  (await index.search({ text, workspaceIds, limit: 100 })).map((hit) => hit.id);

describe("building and updating the search index (142)", () => {
  it("builds from every listed item, with full names, old names and workspaces", async () => {
    const acme = await seedWorkspace(t, "acme", "private");
    await scope("team");
    await scope("tools", acme);
    const { itemId: lint } = await seedReleasedItem(t, "team", "lint", root);
    const { itemId: deploy } = await seedReleasedItem(t, "tools", "deploy", root);
    // An item with no version isn't listed, so not indexed.
    await kyselyItemRepository(t.db, t.dialect, UNFILTERED).insertItem({
      scopeId: await scope("drafts"),
      name: "unreleased",
      type: "skill",
      description: "",
      ownerId: null,
      createdAt: new Date(),
    });
    const source = kyselySearchSourceRepository(t.db);
    const page = await source.listedPage(null, 10);
    expect(page.map((document) => [document.name, document.workspaceId]).sort()).toEqual(
      [
        ["@acme/tools/deploy", acme],
        ["@team/lint", GLOBAL_WORKSPACE_ID],
      ].sort(),
    );
    expect(page.find((document) => document.id === lint)?.description).toBe("The lint item.");

    const { index } = counted();
    const build = await buildSearchIndex(source, index);
    expect(build.items).toBe(2);
    expect(build.revision).toEqual(await source.revision());
    expect(await find(index, "deploy", [acme])).toEqual([deploy]);
    expect(await find(index, "deploy", [GLOBAL_WORKSPACE_ID])).toEqual([]);
    expect(await find(index, "acme tools", [acme, GLOBAL_WORKSPACE_ID])).toEqual([deploy]);
  });

  it("reads more than one page", async () => {
    await scope("many");
    const created = [];
    for (let i = 0; i < 3; i++)
      created.push((await seedReleasedItem(t, "many", `item-${i}`, root)).itemId);
    const source = kyselySearchSourceRepository(t.db);
    const first = await source.listedPage(null, 2);
    const second = await source.listedPage(first[1]?.id ?? null, 2);
    expect([...first, ...second].map((document) => document.id)).toEqual([...created].sort());
    expect(SEARCH_PAGE_SIZE).toBe(500);
  });

  it("updates only what changed: an edit, a rename, a move, a new item and one no longer listed", async () => {
    const acme = await seedWorkspace(t, "acme");
    const other = await seedWorkspace(t, "other");
    await scope("team");
    const toolsScope = await scope("tools", acme);
    const landing = await scope("landing", other);
    const items = kyselyItemRepository(t.db, t.dialect, UNFILTERED);
    const { itemId: kept } = await seedReleasedItem(t, "team", "kept", root);
    const { itemId: edited } = await seedReleasedItem(t, "team", "edited", root);
    const { itemId: renamed } = await seedReleasedItem(t, "tools", "renamed", root);
    const { itemId: moved } = await seedReleasedItem(t, "team", "moved", root);
    const { itemId: dropped } = await seedReleasedItem(t, "team", "dropped", root);

    const source = kyselySearchSourceRepository(t.db);
    const { index, put, removed } = counted();
    await buildSearchIndex(source, index);
    put.length = 0;
    const all = [GLOBAL_WORKSPACE_ID, acme, other];

    // An edit: a new version with another description.
    const v2 = await items.insertVersion({
      itemId: edited,
      version: "2.0.0",
      manifest: { description: "Now about kubernetes." },
      readme: null,
      files: [],
      notes: null,
      artifactPath: "team/edited/2.0.0.tgz",
      sha256: "0".repeat(64),
      size: 1,
      publishedBy: root,
      publishedAt: new Date(),
      submissionId: null,
      dependencies: [],
      riskFlags: [],
    });
    await items.setTag(edited, "latest", v2);
    // A rename of the workspace holding `renamed`, its old name kept.
    const workspaces = kyselyWorkspaceRepository(t.db, t.dialect);
    await workspaces.rename(acme, "acme-labs", new Date());
    await workspaces.setAliases(
      [{ name: "@acme/tools/renamed", itemId: renamed }],
      [],
      "rename",
      new Date(),
    );
    // A move to another workspace's scope.
    await t.db.updateTable("items").set({ scope_id: landing }).where("id", "=", moved).execute();
    // A new item, and one no longer listed.
    const { itemId: added } = await seedReleasedItem(t, "team", "added", root);
    await t.db
      .updateTable("items")
      .set({ listed_version_id: null })
      .where("id", "=", dropped)
      .execute();

    const update = await updateSearchIndex(source, index);
    expect([...put].sort()).toEqual([added, edited, moved, renamed].sort());
    expect(removed).toEqual([dropped]);
    expect(update).toMatchObject({ changed: 4, removed: 1 });
    expect(update.revision).toEqual(await source.revision());
    expect(put).not.toContain(kept);

    expect(await find(index, "kubernetes", all)).toEqual([edited]);
    expect(await find(index, "acme-labs", all)).toEqual([renamed]);
    expect(await find(index, "acme tools renamed", all)).toEqual([renamed]);
    expect(await find(index, "moved", [other])).toEqual([moved]);
    expect(await find(index, "moved", [GLOBAL_WORKSPACE_ID])).toEqual([]);
    expect(await find(index, "dropped", all)).toEqual([]);
    expect(await find(index, "added", all)).toEqual([added]);
    expect(toolsScope).toBeTruthy();

    // Nothing changed since: nothing put or removed.
    put.length = 0;
    expect(await updateSearchIndex(source, index)).toMatchObject({ changed: 0, removed: 0 });
    expect(put).toEqual([]);
  });
});
