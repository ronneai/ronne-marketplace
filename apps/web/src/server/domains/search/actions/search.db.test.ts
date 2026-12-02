import { afterEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { testAppAuth } from "../../identity/testing/test-auth";
import { seedReleasedItem, seedUser } from "../../shelves/repositories/test-seed";
import { UNFILTERED } from "../../workspaces/models/viewer";
import { GLOBAL_WORKSPACE_ID } from "../../workspaces/models/workspace";
import { searchIndexReady, searchItemsAs } from "./search";

// 142: one index per database. A process serves one, but tests open many, and an index must
// never answer for another database's items.
const opened: TestDb[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.cleanup();
});

const withItem = async (t: TestDb, name: string) => {
  opened.push(t);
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
  return (await seedReleasedItem(t, "team", name, await seedUser(t))).itemId;
};

describe("the search index per database (142)", () => {
  it("never answers one database's search from another's index", async () => {
    const a = await createTestDb();
    const b = await createTestDb({ fresh: true });
    const inA = await withItem(a, "deploy-one");
    const inB = await withItem(b, "deploy-two");
    const appA = testAppAuth(a);
    const appB = testAppAuth(b);
    await searchIndexReady(appA);
    // B's index isn't built: B answers `building`, not from A's.
    expect(await searchItemsAs(appB, UNFILTERED, { q: "deploy" })).toEqual({ status: "building" });
    await searchIndexReady(appB);
    const ids = async (app: typeof appA) => {
      const answer = await searchItemsAs(app, UNFILTERED, { q: "deploy" });
      return answer.status === "ready" ? answer.hits.map((hit) => hit.id) : null;
    };
    expect(await ids(appA)).toEqual([inA]);
    expect(await ids(appB)).toEqual([inB]);
  });
});
