import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toDbDate } from "../../../db/dates";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { listAuditEvents } from "../../audit/actions/audit";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { createTestUser, testAppAuth } from "../testing/test-auth";
import type { BreachResult } from "./breach-check";
import {
  BREACH_RECHECK_MS,
  checkPasswordAtSignIn,
  type SignedInAccount,
  type SignInCheckDeps,
} from "./breached-sign-in";

let t: TestDb;
let account: SignedInAccount;
const START = new Date("2026-12-04T12:00:00.000Z");
let clock = START;

beforeEach(async () => {
  t = await createTestDb();
  clock = START;
  const id = await createTestUser(testAppAuth(t), {
    email: "frank@example.com",
    password: "a long passphrase nobody uses",
    name: "Frank Moreau",
  });
  account = { id, email: "frank@example.com", name: "Frank Moreau" };
});
afterEach(() => t.cleanup());

const deps = (
  breached?: () => Promise<BreachResult>,
): SignInCheckDeps & { asked: () => number } => {
  const range = breached ? vi.fn(breached) : null;
  return {
    repo: kyselyIdentityRepository(t.db, t.dialect),
    breached: async () => range,
    host: "acme.ronne.dev",
    now: () => clock,
    asked: () => range?.mock.calls.length ?? 0,
  };
};

const user = () =>
  t.db
    .selectFrom("user")
    .select(["password_change_required_at", "password_change_reason"])
    .where("id", "=", account.id)
    .executeTakeFirstOrThrow();
const checkedRow = () =>
  t.db.selectFrom("password_checks").selectAll().where("user_id", "=", account.id).execute();
const found = async () =>
  (await listAuditEvents(t.db, t.dialect, {})).events.filter(
    (e) => e.action === "user.password_found_breached",
  );

describe("the check at sign-in (196)", () => {
  it("holds an account whose right password is on the list, once, and records where", async () => {
    const d = deps();
    expect(await checkPasswordAtSignIn(d, account, "Password1234", "203.0.113.9")).toBe("list");
    const row = await user();
    expect(row.password_change_required_at).not.toBeNull();
    expect(row.password_change_reason).toBe("breached");
    const [event, ...more] = await found();
    expect(more).toEqual([]);
    expect(event).toMatchObject({
      actorId: account.id,
      metadata: { source: "list" },
      ipAddress: "203.0.113.9",
    });
    // Never the password, anywhere in the audit row.
    expect(JSON.stringify(event)).not.toMatch(/password1234/i);
    // A second sign-in, still held: no second notice or event.
    expect(await checkPasswordAtSignIn(d, account, "Password1234", null)).toBeNull();
    expect(await found()).toHaveLength(1);
  });

  it("finds context words and patterns too", async () => {
    expect(await checkPasswordAtSignIn(deps(), account, "FrankMoreau2026", null)).toBe("context");
    await t.db
      .updateTable("user")
      .set({ password_change_required_at: null, password_change_reason: null })
      .execute();
    expect(await checkPasswordAtSignIn(deps(), account, "uvwxyzabcdefgh", null)).toBe("pattern");
  });

  it("leaves a good password, and root's own hold, as they are", async () => {
    expect(
      await checkPasswordAtSignIn(deps(), account, "a long passphrase nobody uses", null),
    ).toBeNull();
    expect((await user()).password_change_required_at).toBeNull();
    await kyselyIdentityRepository(t.db, t.dialect).setPasswordChangeRequired(
      account.id,
      true,
      clock,
    );
    expect(await checkPasswordAtSignIn(deps(), account, "Password1234", null)).toBeNull();
    expect((await user()).password_change_reason).toBe("root");
    expect(await found()).toEqual([]);
  });

  it("asks Have I Been Pwned at most once a day, recording only a clear answer", async () => {
    const good = "a long passphrase nobody uses";
    const clear = deps(async () => "clear");
    expect(await checkPasswordAtSignIn(clear, account, good, null)).toBeNull();
    expect(clear.asked()).toBe(1);
    expect(await checkedRow()).toHaveLength(1);
    clock = new Date(START.getTime() + BREACH_RECHECK_MS - 1000);
    await checkPasswordAtSignIn(clear, account, good, null);
    expect(clear.asked()).toBe(1);
    clock = new Date(START.getTime() + BREACH_RECHECK_MS);
    await checkPasswordAtSignIn(clear, account, good, null);
    expect(clear.asked()).toBe(2);

    // An unavailable answer records nothing: it's asked again next time.
    await t.db.deleteFrom("password_checks").execute();
    const down = deps(async () => "unavailable");
    await checkPasswordAtSignIn(down, account, good, null);
    await checkPasswordAtSignIn(down, account, good, null);
    expect(down.asked()).toBe(2);
    expect(await checkedRow()).toEqual([]);
    expect((await user()).password_change_required_at).toBeNull();
  });

  it("holds the account when Have I Been Pwned finds the password", async () => {
    const hit = deps(async () => "found");
    expect(await checkPasswordAtSignIn(hit, account, "a long passphrase nobody uses", null)).toBe(
      "hibp",
    );
    expect((await user()).password_change_reason).toBe("breached");
    expect((await found())[0]?.metadata).toEqual({ source: "hibp" });
  });

  it("forgets the last clear answer when the password changes, and on erasure's credentials", async () => {
    const repo = kyselyIdentityRepository(t.db, t.dialect);
    await repo.recordPasswordCheck(account.id, clock);
    await repo.recordPasswordCheck(account.id, clock); // twice: still one row
    expect(await checkedRow()).toHaveLength(1);
    expect(await repo.passwordCheckedAt(account.id)).toEqual(clock);
    await repo.setPassword(account.id, "a-new-hash", clock);
    expect(await checkedRow()).toEqual([]);
    // A deleted account takes its row (cascade).
    await t.db
      .insertInto("password_checks")
      .values({ user_id: account.id, checked_at: toDbDate(clock, t.dialect) })
      .execute();
    await t.db.deleteFrom("session").where("user_id", "=", account.id).execute();
    await t.db.deleteFrom("account").where("user_id", "=", account.id).execute();
    await t.db.deleteFrom("user").where("id", "=", account.id).execute();
    expect(await checkedRow()).toEqual([]);
  });

  it("clears the reason with root's hold, and the hold with a change", async () => {
    const repo = kyselyIdentityRepository(t.db, t.dialect);
    expect(await repo.holdForBreach(account.id, clock)).toBe(true);
    expect(await repo.holdForBreach(account.id, clock)).toBe(false);
    expect(await repo.passwordChangeReason(account.id)).toBe("breached");
    await repo.setPasswordChangeRequired(account.id, false, clock);
    expect(await repo.passwordChangeReason(account.id)).toBeNull();
    expect((await user()).password_change_reason).toBeNull();
    // A hold made before 196 has no reason stored: it reads as root's.
    await t.db
      .updateTable("user")
      .set({ password_change_required_at: toDbDate(clock, t.dialect) })
      .where("id", "=", account.id)
      .execute();
    expect(await repo.passwordChangeReason(account.id)).toBe("root");
  });
});
