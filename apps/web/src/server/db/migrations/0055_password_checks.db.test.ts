import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { seedUser } from "../../domains/shelves/repositories/test-seed";
import { toDbDate } from "../dates";
import { migrateToLatest } from "../migrate";
import { createTestDb, type TestDb } from "../testing/test-db";

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

describe("0055_password_checks", () => {
  it("adds the hold's reason, null on every account, and one check row per account", async () => {
    const u = await seedUser(t);
    const row = await t.db
      .selectFrom("user")
      .select("password_change_reason")
      .where("id", "=", u)
      .executeTakeFirstOrThrow();
    expect(row.password_change_reason).toBeNull();
    const at = toDbDate(new Date(), t.dialect);
    await t.db.insertInto("password_checks").values({ user_id: u, checked_at: at }).execute();
    await expect(
      t.db.insertInto("password_checks").values({ user_id: u, checked_at: at }).execute(),
    ).rejects.toThrow();
  });

  it("goes with the account (cascade), and needs a real one", async () => {
    const u = await seedUser(t);
    const at = toDbDate(new Date(), t.dialect);
    await t.db.insertInto("password_checks").values({ user_id: u, checked_at: at }).execute();
    await t.db.deleteFrom("user").where("id", "=", u).execute();
    expect(await t.db.selectFrom("password_checks").selectAll().execute()).toEqual([]);
    await expect(
      t.db.insertInto("password_checks").values({ user_id: "nobody", checked_at: at }).execute(),
    ).rejects.toThrow();
  });

  it("has nothing left to apply", async () => {
    expect(await migrateToLatest(t.db, t.dialect)).toEqual([]);
  });
});
