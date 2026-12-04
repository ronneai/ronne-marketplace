import type { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../testing/test-db";
import { searchState } from "./0054_search_state";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

describe("0054_search_state (205)", () => {
  it("runs again over its own table and row, leaving one row (witness, task 3)", async () => {
    // On MySQL a failure after the DDL leaves the table, and the migration runs again.
    await searchState(t.dialect).up(t.db as unknown as Kysely<unknown>);
    const rows = await t.db.selectFrom("search_state").select(["id", "engine"]).execute();
    expect(rows).toEqual([{ id: 1, engine: "builtin" }]);
  });
});
