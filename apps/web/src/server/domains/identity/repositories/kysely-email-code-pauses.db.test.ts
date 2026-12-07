import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../../../db/create-db";
import { fromDbDate } from "../../../db/dates";
import { deadlockOnInsert } from "../../../db/testing/deadlock-once";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { EMAIL_CODE_PAUSE_AFTER, emailHmac } from "../models/email-code";
import { kyselyEmailCodePauses } from "./kysely-email-code-pauses";

let t: TestDb;
let clock: Date;
const SECRET = "test-secret-test-secret-test-secret-00";
const ANA = "ana@acme.example";
const pauses = (db = t.db) => kyselyEmailCodePauses(db, t.dialect, SECRET);
const advance = (ms: number) => {
  clock = new Date(clock.getTime() + ms);
};
const HOUR = 60 * 60_000;

/** `n` guesses a minute apart, each left counted as wrong. */
const wrongGuesses = async (n: number, email = ANA) => {
  for (let i = 0; i < n; i++) {
    expect((await pauses().claim(email, clock)).ok).toBe(true);
    advance(60_000);
  }
};

beforeEach(async () => {
  t = await createTestDb();
  clock = new Date("2026-12-06T12:00:00.000Z");
});
afterEach(() => t.cleanup());

describe("kyselyEmailCodePauses (209)", () => {
  it("pauses an address for 24 hours from its 20th wrong code in a day", async () => {
    await wrongGuesses(EMAIL_CODE_PAUSE_AFTER - 1);
    expect(await pauses().pausedUntil(ANA, clock)).toBeNull();
    const twentieth = clock;
    await wrongGuesses(1);
    const until = new Date(twentieth.getTime() + 24 * HOUR);
    expect(await pauses().pausedUntil(ANA, clock)).toEqual(until);
    // Compared as stored: trimmed and lowercased.
    expect(await pauses().pausedUntil(" ANA@Acme.Example ", clock)).toEqual(until);
    expect(await pauses().claim(ANA, clock)).toEqual({ ok: false, until });
    // Another address isn't paused.
    expect(await pauses().pausedUntil("bob@acme.example", clock)).toBeNull();
    clock = until;
    expect(await pauses().pausedUntil(ANA, clock)).toBeNull();
    expect((await pauses().claim(ANA, clock)).ok).toBe(true);
  });

  it("doesn't count a guess taken back, and keeps only the address's HMAC", async () => {
    for (let i = 0; i < EMAIL_CODE_PAUSE_AFTER + 5; i++) {
      const claimed = await pauses().claim(ANA, clock);
      if (!claimed.ok) throw new Error("paused");
      await pauses().release(claimed.guess, clock);
      advance(1000);
    }
    expect(await pauses().pausedUntil(ANA, clock)).toBeNull();
    const rows = await t.db.selectFrom("email_code_pauses").selectAll().execute();
    expect(rows.map((r) => r.id)).toEqual([emailHmac(SECRET, ANA)]);
    expect(JSON.stringify(rows)).not.toContain("ana");
    expect(JSON.parse(rows[0]?.wrong_times ?? "")).toEqual([]);
  });

  it("forgets wrong codes older than two days, and moves the purge's date on", async () => {
    await wrongGuesses(10);
    advance(49 * HOUR);
    await wrongGuesses(10);
    expect(await pauses().pausedUntil(ANA, clock)).toBeNull();
    const row = await t.db.selectFrom("email_code_pauses").selectAll().executeTakeFirstOrThrow();
    expect(JSON.parse(row.wrong_times)).toHaveLength(10);
    expect(fromDbDate(row.expires_at).getTime()).toBeGreaterThan(clock.getTime() + 47 * HOUR);
  });

  it("takes nothing back from a row the purge deleted", async () => {
    const claimed = await pauses().claim(ANA, clock);
    if (!claimed.ok) throw new Error("paused");
    await t.db.deleteFrom("email_code_pauses").execute();
    await pauses().release(claimed.guess, clock);
    expect(await t.db.selectFrom("email_code_pauses").selectAll().execute()).toEqual([]);
  });

  it("makes the row again when the database ends its insert as a deadlock", async () => {
    const flaky = deadlockOnInsert(t.db, "email_code_pauses");
    expect((await pauses(flaky.db).claim(ANA, clock)).ok).toBe(true);
    expect(flaky.thrown()).toBe(1);
    await wrongGuesses(EMAIL_CODE_PAUSE_AFTER - 1);
    expect((await pauses().claim(ANA, clock)).ok).toBe(false);
  });

  // A race passes or fails by chance on MySQL and MariaDB: run it five times a run.
  it("lets no more than 20 racing guesses through, on several warm connections", {
    repeats: 4,
  }, async () => {
    const server = t.url !== "file::memory:";
    const pools = server ? Array.from({ length: 6 }, () => createDb(t.url).db) : [t.db];
    try {
      await Promise.all(
        pools.map((db) => db.selectFrom("email_code_pauses").select("id").execute()),
      );
      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) => pauses(pools[i % pools.length]).claim(ANA, clock)),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(EMAIL_CODE_PAUSE_AFTER);
    } finally {
      if (server) await Promise.all(pools.map((db) => db.destroy()));
    }
  });
});
