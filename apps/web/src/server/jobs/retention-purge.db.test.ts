import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../db/dates";
import { newId } from "../db/ids";
import { decodeJson } from "../db/json";
import { createTestDb, type TestDb } from "../db/testing/test-db";
import {
  deleteExpiredRateLimitKeys,
  PURGE_BATCH,
  purgeCutoffs,
  runRetentionPurge,
} from "./retention-purge";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
const NOW = new Date("2026-10-18T12:00:00.000Z");
const POLICY = { ipDays: 90, sessionsDays: 30, feedbackDays: 365 };
// Written out, not derived from `purgeCutoffs`, so a cutoff that drifts from T − days would show.
const IP_CUTOFF = new Date("2026-07-20T12:00:00.000Z");
const SESSIONS_CUTOFF = new Date("2026-09-18T12:00:00.000Z");
const FEEDBACK_CUTOFF = new Date("2025-10-18T12:00:00.000Z");
// Notifications are kept a fixed 90 days (139), whatever root's policy says.
const NOTIFICATION_CUTOFF = new Date("2026-07-20T12:00:00.000Z");
const second = (date: Date, n: number) => new Date(date.getTime() + n * 1000);
/** One second inside the retention (kept) and one second past it (purged). */
const INSIDE_IP = second(IP_CUTOFF, 1);
const OUTSIDE_IP = second(IP_CUTOFF, -1);
const INSIDE_SESSIONS = second(SESSIONS_CUTOFF, 1);
const OUTSIDE_SESSIONS = second(SESSIONS_CUTOFF, -1);

let userId: string;

beforeEach(async () => {
  t = await createTestDb();
  userId = newId();
  await t.db
    .insertInto("user")
    .values({
      id: userId,
      name: "Ana",
      email: "ana@example.com",
      email_verified: t.dialect === "sqlite" ? 1 : true,
      image: null,
      created_at: toDbDate(NOW, t.dialect),
      updated_at: toDbDate(NOW, t.dialect),
    })
    .execute();
});
afterEach(() => t.cleanup());

const at = (date: Date) => toDbDate(date, t.dialect);

const auditEvent = async (
  createdAt: Date,
  fields: {
    action?: string;
    ip?: string | null;
    /** The client (166); none by default. */
    userAgent?: string | null;
    metadata?: Record<string, unknown>;
    /** A chosen id, for a test about the order of ids. */
    id?: string;
  } = {},
) => {
  const id = fields.id ?? newId();
  await t.db
    .insertInto("audit_log")
    .values({
      id,
      actor_id: null,
      action: fields.action ?? "auth.signed_in",
      target_type: "none",
      target_id: null,
      metadata: JSON.stringify(fields.metadata ?? {}),
      ip_address: fields.ip === undefined ? "203.0.113.7" : fields.ip,
      user_agent: fields.userAgent ?? null,
      created_at: at(createdAt),
    })
    .execute();
  return id;
};

const session = async (createdAt: Date, expiresAt: Date, ip: string | null = "203.0.113.7") => {
  const id = newId();
  await t.db
    .insertInto("session")
    .values({
      id,
      token: newId(),
      user_id: userId,
      ip_address: ip,
      user_agent: ip === null ? null : "Mozilla/5.0",
      created_at: at(createdAt),
      updated_at: at(createdAt),
      expires_at: at(expiresAt),
    })
    .execute();
  return id;
};

const grant = async (
  createdAt: Date,
  status: string,
  fields: { expiresAt?: Date; ip?: string | null } = {},
) => {
  const id = newId();
  await t.db
    .insertInto("device_grants")
    .values({
      id,
      device_code_hash: newId() + newId(),
      user_code: id.slice(-8).toUpperCase(),
      client_id: "rmk",
      name: "laptop",
      status,
      user_id: status === "pending" ? null : userId,
      requester_ip: fields.ip === undefined ? "203.0.113.7" : fields.ip,
      approver_ip: fields.ip === undefined ? "198.51.100.9" : fields.ip,
      interval_seconds: 5,
      last_polled_at: null,
      decided_at: null,
      created_at: at(createdAt),
      expires_at: at(fields.expiresAt ?? second(createdAt, 600)),
    })
    .execute();
  return id;
};

const auditRow = (id: string) =>
  t.db
    .selectFrom("audit_log")
    .select(["ip_address", "user_agent", "metadata", "request_id", "via", "outcome"])
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
const sessionRow = (id: string) =>
  t.db
    .selectFrom("session")
    .select(["ip_address", "user_agent"])
    .where("id", "=", id)
    .executeTakeFirst();
const grantRow = (id: string) =>
  t.db
    .selectFrom("device_grants")
    .select(["requester_ip", "approver_ip", "status"])
    .where("id", "=", id)
    .executeTakeFirst();

describe("the retention purge (102)", () => {
  it("counts the cutoffs from the moment of the run", () => {
    expect(purgeCutoffs(POLICY, NOW)).toEqual({
      ip: IP_CUTOFF,
      sessions: SESSIONS_CUTOFF,
      feedback: FEEDBACK_CUTOFF,
      notifications: NOTIFICATION_CUTOFF,
    });
  });

  it("clears and deletes exactly what is past each boundary, and nothing else", async () => {
    // The audit log: the IP goes at the IP retention; the event stays. A row exactly at the
    // cutoff is inside it (strictly older goes).
    const oldEvent = await auditEvent(OUTSIDE_IP);
    const newEvent = await auditEvent(INSIDE_IP);
    const atEvent = await auditEvent(IP_CUTOFF);
    const oldNoIp = await auditEvent(OUTSIDE_IP, { ip: null });
    // Failed sign-ins: the typed email goes with the IP; the reason stays. Another action's
    // `email` (a user.created) stays whatever its age.
    const oldFailed = await auditEvent(OUTSIDE_IP, {
      action: "auth.sign_in_failed",
      metadata: { email: "typo@example.com", reason: "invalid" },
    });
    const newFailed = await auditEvent(INSIDE_IP, {
      action: "auth.sign_in_failed",
      metadata: { email: "typo@example.com", reason: "invalid" },
    });
    const atFailed = await auditEvent(IP_CUTOFF, {
      action: "auth.sign_in_failed",
      metadata: { email: "typo@example.com", reason: "invalid" },
    });
    const oldCreated = await auditEvent(OUTSIDE_IP, {
      action: "user.created",
      metadata: { email: "ana@example.com", role: "user" },
    });
    // Sessions: the IP and user agent go at the IP retention, live or not; the row goes once it
    // expired before the sessions retention.
    const oldLive = await session(OUTSIDE_IP, second(NOW, 3600));
    const newLive = await session(INSIDE_IP, second(NOW, 3600));
    const expiredOld = await session(OUTSIDE_IP, OUTSIDE_SESSIONS);
    const expiredRecent = await session(INSIDE_IP, INSIDE_SESSIONS);
    const atBoth = await session(IP_CUTOFF, SESSIONS_CUTOFF);
    // Device grants: the IPs at the IP retention; the row at the sessions retention once finished.
    const spentOld = await grant(OUTSIDE_SESSIONS, "spent");
    const spentRecent = await grant(INSIDE_SESSIONS, "spent");
    const spentAt = await grant(SESSIONS_CUTOFF, "spent");
    const pendingOldExpiringNow = await grant(OUTSIDE_SESSIONS, "pending", { expiresAt: NOW });
    const pendingOld = await grant(OUTSIDE_SESSIONS, "pending");
    const pendingOldStillValid = await grant(OUTSIDE_SESSIONS, "pending", {
      expiresAt: second(NOW, 600),
    });
    // Pending and still valid, so only the IP rule touches them (a finished one that old would go).
    const pendingIpOld = await grant(OUTSIDE_IP, "pending", { expiresAt: second(NOW, 600) });
    const pendingIpRecent = await grant(INSIDE_IP, "pending", { expiresAt: second(NOW, 600) });
    const pendingIpAt = await grant(IP_CUTOFF, "pending", { expiresAt: second(NOW, 600) });

    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW);

    expect(counts).toEqual({
      ipsCleared: { auditLog: 3, sessions: 2, deviceGrants: 1 },
      emailsCleared: 1,
      sessionsDeleted: 1,
      grantsDeleted: 2,
      feedbackDeleted: 0,
      notificationsDeleted: 0,
      rateLimitsDeleted: 0,
      mailDeleted: 0,
      signUpsDeleted: 0,
    });
    expect((await auditRow(oldEvent)).ip_address).toBeNull();
    expect((await auditRow(newEvent)).ip_address).toBe("203.0.113.7");
    expect((await auditRow(atEvent)).ip_address).toBe("203.0.113.7");
    expect(decodeJson((await auditRow(atFailed)).metadata)).toHaveProperty("email");
    expect((await auditRow(oldNoIp)).ip_address).toBeNull();
    expect(decodeJson((await auditRow(oldFailed)).metadata)).toEqual({ reason: "invalid" });
    expect(decodeJson((await auditRow(newFailed)).metadata)).toEqual({
      email: "typo@example.com",
      reason: "invalid",
    });
    expect(decodeJson((await auditRow(oldCreated)).metadata)).toEqual({
      email: "ana@example.com",
      role: "user",
    });
    expect(await sessionRow(oldLive)).toEqual({ ip_address: null, user_agent: null });
    expect(await sessionRow(newLive)).toEqual({
      ip_address: "203.0.113.7",
      user_agent: "Mozilla/5.0",
    });
    expect(await sessionRow(expiredOld)).toBeUndefined();
    expect(await sessionRow(atBoth)).toEqual({
      ip_address: "203.0.113.7",
      user_agent: "Mozilla/5.0",
    });
    expect(await sessionRow(expiredRecent)).toEqual({
      ip_address: "203.0.113.7",
      user_agent: "Mozilla/5.0",
    });
    expect(await grantRow(spentOld)).toBeUndefined();
    expect(await grantRow(pendingOld)).toBeUndefined();
    expect((await grantRow(spentRecent))?.requester_ip).toBe("203.0.113.7");
    expect((await grantRow(pendingOldStillValid))?.status).toBe("pending");
    expect((await grantRow(pendingOldExpiringNow))?.status).toBe("pending");
    expect((await grantRow(spentAt))?.status).toBe("spent");
    expect((await grantRow(pendingIpAt))?.requester_ip).toBe("203.0.113.7");
    expect(await grantRow(pendingIpOld)).toEqual({
      requester_ip: null,
      approver_ip: null,
      status: "pending",
    });
    expect(await grantRow(pendingIpRecent)).toEqual({
      requester_ip: "203.0.113.7",
      approver_ip: "198.51.100.9",
      status: "pending",
    });
    // The user row and the events are untouched.
    expect(await t.db.selectFrom("user").select("id").execute()).toHaveLength(1);
    expect(await t.db.selectFrom("audit_log").select("id").execute()).toHaveLength(8);

    // Idempotent: a second run at the same moment changes nothing.
    expect(await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).toEqual({
      ipsCleared: { auditLog: 0, sessions: 0, deviceGrants: 0 },
      emailsCleared: 0,
      sessionsDeleted: 0,
      grantsDeleted: 0,
      feedbackDeleted: 0,
      notificationsDeleted: 0,
      rateLimitsDeleted: 0,
      mailDeleted: 0,
      signUpsDeleted: 0,
    });
  });

  it("counts the same in a dry run and changes nothing", async () => {
    const event = await auditEvent(OUTSIDE_IP);
    const failed = await auditEvent(OUTSIDE_IP, {
      action: "auth.sign_in_failed",
      metadata: { email: "typo@example.com", reason: "invalid" },
    });
    const old = await session(OUTSIDE_IP, OUTSIDE_SESSIONS);
    const spent = await grant(OUTSIDE_SESSIONS, "spent");
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
      dryRun: true,
      // A dry run counts: no batch to report, for any rule.
      onBatch: () => {
        throw new Error("called in a dry run");
      },
    });
    expect(counts).toEqual({
      ipsCleared: { auditLog: 2, sessions: 1, deviceGrants: 0 },
      emailsCleared: 1,
      sessionsDeleted: 1,
      grantsDeleted: 1,
      feedbackDeleted: 0,
      notificationsDeleted: 0,
      rateLimitsDeleted: 0,
      mailDeleted: 0,
      signUpsDeleted: 0,
    });
    expect((await auditRow(event)).ip_address).toBe("203.0.113.7");
    expect(decodeJson((await auditRow(failed)).metadata)).toHaveProperty("email");
    expect(await sessionRow(old)).toEqual({ ip_address: "203.0.113.7", user_agent: "Mozilla/5.0" });
    expect((await grantRow(spent))?.requester_ip).toBe("203.0.113.7");
    expect(await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).toEqual(counts);
  });

  it("works in batches of 1,000, the oldest first, and a run stopped after one batch leaves the rest for the next", async () => {
    const total = PURGE_BATCH + 5;
    const ids: string[] = [];
    for (let i = 0; i < total; i++) ids.push(await auditEvent(second(OUTSIDE_IP, -i)));
    const stop = new Error("stopped");
    let batches = 0;
    await expect(
      runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
        onBatch: () => {
          batches++;
          throw stop;
        },
      }),
    ).rejects.toBe(stop);
    expect(batches).toBe(1);
    const left = await t.db
      .selectFrom("audit_log")
      .select("id")
      .where("ip_address", "is not", null)
      .execute();
    expect(left).toHaveLength(5);
    // The newest five are what's left: the oldest went first.
    expect(left.map((r) => r.id).sort()).toEqual(ids.slice(0, 5).sort());

    const seen: number[] = [];
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
      onBatch: (done) => {
        seen.push(done);
      },
    });
    expect(counts.ipsCleared.auditLog).toBe(5);
    expect(seen).toEqual([5]);
    expect(
      await t.db.selectFrom("audit_log").select("id").where("ip_address", "is not", null).execute(),
    ).toHaveLength(0);
  });

  it("reports the run's rows so far across the rules, not each rule's own count", async () => {
    // 1,005 audit IPs (two batches), then one failed sign-in's email, then one expired session.
    for (let i = 0; i < PURGE_BATCH + 5; i++) await auditEvent(second(OUTSIDE_IP, -i));
    await auditEvent(OUTSIDE_IP, {
      action: "auth.sign_in_failed",
      ip: null,
      metadata: { email: "typo@example.com", reason: "invalid" },
    });
    await session(OUTSIDE_IP, OUTSIDE_SESSIONS, null);
    const seen: number[] = [];
    await runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
      onBatch: (done) => {
        seen.push(done);
      },
    });
    expect(seen).toEqual([PURGE_BATCH, PURGE_BATCH + 5, PURGE_BATCH + 6, PURGE_BATCH + 7]);
  });

  it("leaves a failed sign-in whose metadata only looks like it has an email", async () => {
    const nested = await auditEvent(OUTSIDE_IP, {
      action: "auth.sign_in_failed",
      metadata: { reason: "invalid", detail: { email: "x" } },
    });
    const plain = await auditEvent(OUTSIDE_IP, {
      action: "auth.sign_in_failed",
      metadata: { email: "a@example.com", reason: "invalid" },
    });
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(counts.emailsCleared).toBe(1);
    expect(decodeJson((await auditRow(nested)).metadata)).toEqual({
      reason: "invalid",
      detail: { email: "x" },
    });
    expect(decodeJson((await auditRow(plain)).metadata)).toEqual({ reason: "invalid" });
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).emailsCleared).toBe(0);
  });

  it("clears every real email behind a full page of look-alikes, and a dry run counts only the real ones", async () => {
    // 1,000 rows the LIKE matches without a top-level `email`, all older than five real ones.
    for (let i = 0; i < PURGE_BATCH; i++)
      await auditEvent(second(OUTSIDE_IP, -10_000 - i), {
        action: "auth.sign_in_failed",
        ip: null,
        metadata: { reason: "invalid", detail: { email: "x" } },
      });
    const real: string[] = [];
    for (let i = 0; i < 5; i++)
      real.push(
        await auditEvent(second(OUTSIDE_IP, -i), {
          action: "auth.sign_in_failed",
          ip: null,
          metadata: { email: `typo${i}@example.com`, reason: "invalid" },
        }),
      );
    const dry = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true });
    expect(dry.emailsCleared).toBe(5);
    for (const id of real)
      expect(decodeJson((await auditRow(id)).metadata)).toHaveProperty("email");
    const seen: number[] = [];
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
      onBatch: (done) => {
        seen.push(done);
      },
    });
    expect(counts.emailsCleared).toBe(5);
    for (const id of real)
      expect(decodeJson((await auditRow(id)).metadata)).toEqual({ reason: "invalid" });
    // The look-alikes filled the first page (no change, no call) and the five came on the second.
    expect(seen).toEqual([5]);
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).emailsCleared).toBe(0);
  });

  it("walks a page boundary inside one created_at by id, skipping and repeating nothing", {
    timeout: 60_000,
  }, async () => {
    // 1,005 failed sign-ins in the same second, ids in a known order; the real emails sit at the
    // first, the middle, both sides of the page boundary (999 and 1000) and the last position.
    // Without the id tie-break the rows after the boundary are skipped; with `>=` on created_at
    // the same full page would be read again, which the rule refuses (the timeout is a backstop).
    const real = new Set([0, 500, 999, 1000, 1004]);
    const ids: string[] = [];
    for (let i = 0; i < PURGE_BATCH + 5; i++) {
      const id = `0SAME${String(i).padStart(21, "0")}`;
      ids.push(id);
      await auditEvent(OUTSIDE_IP, {
        id,
        action: "auth.sign_in_failed",
        ip: null,
        metadata: real.has(i)
          ? { email: `typo${i}@example.com`, reason: "invalid" }
          : { reason: "invalid", detail: { email: "x" } },
      });
    }
    expect(
      (await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true })).emailsCleared,
    ).toBe(5);
    const seen: number[] = [];
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
      onBatch: (done) => {
        seen.push(done);
      },
    });
    expect(counts.emailsCleared).toBe(5);
    // Three on the first page (0, 500, 999), two on the second (1000, 1004).
    expect(seen).toEqual([3, 5]);
    for (const i of real)
      expect(decodeJson((await auditRow(ids[i] as string)).metadata)).toEqual({
        reason: "invalid",
      });
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).emailsCleared).toBe(0);
  });
});

describe("the client, with the address (166)", () => {
  it("clears an old event's user agent with its IP address, even when it has no address", async () => {
    const both = await auditEvent(OUTSIDE_IP, { userAgent: "rmk/1.0" });
    const clientOnly = await auditEvent(OUTSIDE_IP, { ip: null, userAgent: "Mozilla/5.0" });
    const recent = await auditEvent(INSIDE_IP, { userAgent: "rmk/1.0" });
    const atCutoff = await auditEvent(IP_CUTOFF, { userAgent: "rmk/1.0" });
    // A dry run counts the rows either is on, and changes nothing.
    expect(
      (await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true })).ipsCleared.auditLog,
    ).toBe(2);
    expect((await auditRow(clientOnly)).user_agent).toBe("Mozilla/5.0");
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).ipsCleared.auditLog).toBe(2);
    expect(await auditRow(both)).toMatchObject({ ip_address: null, user_agent: null });
    expect(await auditRow(clientOnly)).toMatchObject({ ip_address: null, user_agent: null });
    for (const kept of [recent, atCutoff])
      expect(await auditRow(kept)).toMatchObject({
        ip_address: "203.0.113.7",
        user_agent: "rmk/1.0",
      });
    // Nothing else about where it came from goes: the request, the channel, the outcome.
    await t.db
      .updateTable("audit_log")
      .set({ request_id: "01K9REQ", via: "api", user_agent: "rmk/1.0", ip_address: "203.0.113.7" })
      .where("id", "=", both)
      .execute();
    await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(await auditRow(both)).toMatchObject({
      ip_address: null,
      user_agent: null,
      request_id: "01K9REQ",
      via: "api",
      outcome: "success",
    });
    // Run again: nothing left to clear.
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).ipsCleared.auditLog).toBe(0);
  });
});

describe("handled feedback (127)", () => {
  const feedback = async (
    status: "new" | "handled",
    handledAt: Date | null,
    sentAt: Date = new Date("2024-01-01T00:00:00Z"),
  ) => {
    const id = newId();
    await t.db
      .insertInto("feedback")
      .values({
        id,
        user_id: userId,
        kind: "idea",
        message: "m",
        version: "1.0.0",
        status,
        handled_by: status === "handled" ? userId : null,
        handled_at: handledAt ? at(handledAt) : null,
        created_at: at(sentAt),
      })
      .execute();
    return id;
  };
  const left = async () =>
    (await t.db.selectFrom("feedback").select("id").orderBy("id").execute()).map((r) => r.id);

  it("deletes only feedback handled before the feedback retention, by when it was handled", async () => {
    const old = await feedback("handled", second(FEEDBACK_CUTOFF, -1));
    const edge = await feedback("handled", FEEDBACK_CUTOFF);
    const inside = await feedback("handled", second(FEEDBACK_CUTOFF, 1));
    // Sent long ago, handled recently: kept. And new feedback is kept however old.
    const sentOldHandledNow = await feedback("handled", NOW);
    const stillNew = await feedback("new", null);
    expect(
      (await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true })).feedbackDeleted,
    ).toBe(1);
    expect(await left()).toHaveLength(5);
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(counts.feedbackDeleted).toBe(1);
    expect(await left()).toEqual([edge, inside, sentOldHandledNow, stillNew].sort());
    expect(old).toBeTruthy();
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).feedbackDeleted).toBe(0);
  });

  it("keeps a message that is not handled, even with an old handled_at", async () => {
    const odd = await feedback("new", second(FEEDBACK_CUTOFF, -1));
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).feedbackDeleted).toBe(0);
    expect(await left()).toEqual([odd]);
  });

  it("follows root's number of days", async () => {
    const handled = await feedback("handled", new Date("2026-10-10T12:00:00Z"));
    await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(await left()).toEqual([handled]);
    const counts = await runRetentionPurge(t.db, t.dialect, { ...POLICY, feedbackDays: 7 }, NOW);
    expect(counts.feedbackDeleted).toBe(1);
    expect(await left()).toEqual([]);
  });

  it("deletes more than a batch, in batches", async () => {
    for (let i = 0; i < PURGE_BATCH + 3; i++)
      await feedback("handled", second(FEEDBACK_CUTOFF, -10));
    const seen: number[] = [];
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
      onBatch: (done) => {
        seen.push(done);
      },
    });
    expect(counts.feedbackDeleted).toBe(PURGE_BATCH + 3);
    expect(seen).toEqual([PURGE_BATCH, PURGE_BATCH + 3]);
    expect(await left()).toEqual([]);
  });

  it("leaves the audit log alone", async () => {
    await feedback("handled", second(FEEDBACK_CUTOFF, -1));
    const before = await t.db.selectFrom("audit_log").select("id").execute();
    await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(await t.db.selectFrom("audit_log").select("id").execute()).toEqual(before);
  });
});

describe("notifications (139)", () => {
  const notification = async (createdAt: Date, user = userId, read = false) => {
    const id = newId();
    await t.db
      .insertInto("notifications")
      .values({
        id,
        user_id: user,
        kind: "submission.approved",
        subject_type: "submission",
        subject_id: newId(),
        params: "{}",
        created_at: at(createdAt),
        read_at: read ? at(createdAt) : null,
      })
      .execute();
    return id;
  };
  const left = async () =>
    (await t.db.selectFrom("notifications").select("id").orderBy("id").execute()).map((r) => r.id);
  const other = async () => {
    const id = newId();
    await t.db
      .insertInto("user")
      .values({
        id,
        name: "Bruno",
        email: "bruno@example.com",
        email_verified: t.dialect === "sqlite" ? 1 : true,
        image: null,
        created_at: toDbDate(NOW, t.dialect),
        updated_at: toDbDate(NOW, t.dialect),
      })
      .execute();
    return id;
  };

  it("deletes those older than 90 days, read or not, of anyone, and keeps the rest", async () => {
    const bruno = await other();
    await notification(second(NOTIFICATION_CUTOFF, -1));
    await notification(second(NOTIFICATION_CUTOFF, -1), userId, true);
    await notification(second(NOTIFICATION_CUTOFF, -1), bruno);
    // A row exactly at the cutoff is inside it: strictly older goes, as in the other rules.
    const edge = await notification(NOTIFICATION_CUTOFF);
    const inside = await notification(second(NOTIFICATION_CUTOFF, 1), bruno, true);
    const recent = await notification(NOW);
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(counts.notificationsDeleted).toBe(3);
    expect(await left()).toEqual([edge, inside, recent].sort());
    // Idempotent: a second run at the same moment changes nothing.
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).notificationsDeleted).toBe(0);
    expect(await left()).toHaveLength(3);
  });

  it("keeps to 90 days whatever root's retention numbers are", async () => {
    const old = await notification(new Date("2026-09-01T12:00:00Z"));
    await runRetentionPurge(t.db, t.dialect, { ipDays: 1, sessionsDays: 1, feedbackDays: 1 }, NOW);
    expect(await left()).toEqual([old]);
  });

  it("counts the same in a dry run and changes nothing", async () => {
    await notification(second(NOTIFICATION_CUTOFF, -5));
    await notification(second(NOTIFICATION_CUTOFF, -5), userId, true);
    await notification(NOW);
    const dry = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true });
    expect(dry.notificationsDeleted).toBe(2);
    expect(await left()).toHaveLength(3);
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).notificationsDeleted).toBe(2);
    expect(await left()).toHaveLength(1);
  });

  it("deletes more than a batch, in batches, the oldest first", async () => {
    for (let i = 0; i < PURGE_BATCH + 3; i++)
      await notification(second(NOTIFICATION_CUTOFF, -10 - i));
    const seen: number[] = [];
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
      onBatch: (done) => {
        seen.push(done);
      },
    });
    expect(counts.notificationsDeleted).toBe(PURGE_BATCH + 3);
    expect(seen).toEqual([PURGE_BATCH, PURGE_BATCH + 3]);
    expect(await left()).toEqual([]);
  });

  it("leaves the audit log alone", async () => {
    await notification(second(NOTIFICATION_CUTOFF, -1));
    const before = await t.db.selectFrom("audit_log").select("id").execute();
    await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(await t.db.selectFrom("audit_log").select("id").execute()).toEqual(before);
  });
});

describe("rate limit counters (109)", () => {
  const counter = async (hash: string, expiresAt: Date) => {
    await t.db
      .insertInto("rate_limits")
      .values({
        key_hash: hash.padEnd(64, "0"),
        window_started_at: toDbDate(new Date(expiresAt.getTime() - 60_000), t.dialect),
        hits: 3,
        expires_at: toDbDate(expiresAt, t.dialect),
      })
      .execute();
    return hash.padEnd(64, "0");
  };
  const left = async () =>
    (await t.db.selectFrom("rate_limits").select("key_hash").execute())
      .map((r) => r.key_hash)
      .sort();

  it("deletes counters whose window has ended, keeps the running ones, and counts them", async () => {
    await counter("a", second(NOW, -3600));
    await counter("b", second(NOW, -1));
    // Ending exactly now is ended for an attempt too (its window runs while expires_at > now)…
    const edge = await counter("c", NOW);
    const running = await counter("d", second(NOW, 1));
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(counts.rateLimitsDeleted).toBe(2);
    // …but the purge, like the other rules, takes only what is strictly older.
    expect(await left()).toEqual([edge, running].sort());
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).rateLimitsDeleted).toBe(0);
  });

  it("counts without deleting on a dry run", async () => {
    await counter("a", second(NOW, -60));
    await counter("b", second(NOW, -60));
    expect(
      (await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true })).rateLimitsDeleted,
    ).toBe(2);
    expect(await left()).toHaveLength(2);
  });

  it("deletes in batches, reporting each", async () => {
    for (let i = 0; i < PURGE_BATCH + 5; i++)
      await counter(i.toString(16).padStart(6, "0"), second(NOW, -60));
    const reported: number[] = [];
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, {
      onBatch: (done) => {
        reported.push(done);
      },
    });
    expect(counts.rateLimitsDeleted).toBe(PURGE_BATCH + 5);
    expect(reported.at(-1)).toBe(PURGE_BATCH + 5);
    expect(reported.length).toBeGreaterThanOrEqual(2);
    expect(await left()).toEqual([]);
  });

  it("keeps a counter whose window an attempt restarted after the keys were read", async () => {
    // The batch read both keys as ended; one has since had a new window started on it.
    const ended = await counter("a", second(NOW, -60));
    const restarted = await counter("b", second(NOW, 60));
    expect(await deleteExpiredRateLimitKeys(t.db, t.dialect, [ended, restarted], NOW)).toBe(1);
    expect(await left()).toEqual([restarted]);
  });

  it("runs a batch again when the database ended a deadlock", async () => {
    const key = await counter("a", second(NOW, -60));
    // The first transaction the batch opens is chosen as a deadlock's victim.
    let failed = false;
    const deadlock = () => {
      failed = true;
      return Object.assign(new Error("deadlock detected"), { code: "40P01" });
    };
    const once = new Proxy(t.db, {
      get: (target, prop, receiver) => {
        const value = Reflect.get(target, prop, receiver);
        if ((prop !== "transaction" && prop !== "connection") || failed)
          return typeof value === "function" ? value.bind(target) : value;
        return () => ({
          setIsolationLevel: () => ({ execute: () => Promise.reject(deadlock()) }),
          execute: () => Promise.reject(deadlock()),
        });
      },
    });
    expect(await deleteExpiredRateLimitKeys(once, t.dialect, [key], NOW)).toBe(1);
    expect(failed).toBe(true);
    expect(await left()).toEqual([]);
  });
});

describe("self-registration's data in the purge (190)", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const ended = (ms: number) => new Date(NOW.getTime() - ms);
  const pending = async (id: string, expiresAt: Date) =>
    t.db
      .insertInto("pending_sign_ups")
      .values({
        id,
        email: `${id.toLowerCase()}@acme.com`,
        name: "Ana",
        password_hash: null,
        locale: "en",
        terms_version: null,
        terms_accepted_at: null,
        created_at: at(new Date(expiresAt.getTime() - 15 * 60_000)),
        expires_at: at(expiresAt),
      })
      .execute();
  const code = async (id: string, expiresAt: Date) =>
    t.db
      .insertInto("email_codes")
      .values({
        id,
        purpose: "sign_up",
        subject_id: id,
        email_hmac: "h",
        code_hmac: "c",
        attempts: 0,
        created_at: at(new Date(expiresAt.getTime() - 15 * 60_000)),
        expires_at: at(expiresAt),
        consumed_at: null,
      })
      .execute();
  const challenge = async (key: string, expiresAt: Date) =>
    t.db
      .insertInto("challenges_used")
      .values({ challenge_hmac: key, expires_at: at(expiresAt) })
      .execute();

  it("deletes pending sign-ups, codes and used challenges a day past their end, no sooner", async () => {
    await pending("01OLDPENDING0000000000000A", ended(DAY + 1000));
    await pending("01NEWPENDING0000000000000A", ended(DAY - 1000));
    await code("01OLDCODE00000000000000000", ended(DAY + 1000));
    await code("01NEWCODE00000000000000000", ended(60_000));
    // Exactly a day past its end: still kept (the cutoff is strictly before).
    await code("01EDGECODE0000000000000000", ended(DAY));
    await challenge("old-challenge", ended(DAY + 1000));
    await challenge("new-challenge", ended(1000));
    const dry = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true });
    expect(dry.signUpsDeleted).toBe(3);
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(counts.signUpsDeleted).toBe(3);
    expect(await t.db.selectFrom("pending_sign_ups").select("id").execute()).toEqual([
      { id: "01NEWPENDING0000000000000A" },
    ]);
    expect(
      (await t.db.selectFrom("email_codes").select("id").execute()).map((r) => r.id).sort(),
    ).toEqual(["01EDGECODE0000000000000000", "01NEWCODE00000000000000000"]);
    expect(await t.db.selectFrom("challenges_used").select("challenge_hmac").execute()).toEqual([
      { challenge_hmac: "new-challenge" },
    ]);
  });

  it("deletes forgot password's reset flows and their codes a day past their end, no sooner (194)", async () => {
    const flow = async (id: string, expiresAt: Date) =>
      t.db
        .insertInto("password_reset_flows")
        .values({
          id,
          token_hash: id.padEnd(64, "0"),
          user_id: null,
          step: "code",
          expires_at: at(expiresAt),
          two_factor_at: null,
          created_at: at(new Date(expiresAt.getTime() - 15 * 60_000)),
        })
        .execute();
    await flow("01OLDFLOW00000000000000000", ended(DAY + 1000));
    await flow("01NEWFLOW00000000000000000", ended(DAY - 1000));
    await t.db
      .insertInto("email_codes")
      .values({
        id: "01OLDRESETCODE000000000000",
        purpose: "password_reset",
        subject_id: "01OLDFLOW00000000000000000",
        email_hmac: "h",
        code_hmac: "c",
        attempts: 0,
        created_at: at(ended(DAY + 16 * 60_000)),
        expires_at: at(ended(DAY + 1000)),
        consumed_at: null,
      })
      .execute();
    const dry = await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true });
    expect(dry.signUpsDeleted).toBe(2);
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).signUpsDeleted).toBe(2);
    expect(await t.db.selectFrom("password_reset_flows").select("id").execute()).toEqual([
      { id: "01NEWFLOW00000000000000000" },
    ]);
    expect(
      await t.db
        .selectFrom("email_codes")
        .select("id")
        .where("purpose", "=", "password_reset")
        .execute(),
    ).toEqual([]);
  });

  it("deletes an email change a day past its end, no sooner (197)", async () => {
    const other = newId();
    await t.db
      .insertInto("user")
      .values({
        id: other,
        name: "Bo",
        email: "bo@example.com",
        email_verified: t.dialect === "sqlite" ? 1 : true,
        image: null,
        created_at: at(NOW),
        updated_at: at(NOW),
      })
      .execute();
    const change = (id: string, user: string, expiresAt: Date) =>
      t.db
        .insertInto("email_changes")
        .values({
          id,
          user_id: user,
          new_email: `${id.toLowerCase()}@newco.com`,
          created_at: at(new Date(expiresAt.getTime() - 15 * 60_000)),
          expires_at: at(expiresAt),
        })
        .execute();
    await change("01OLDCHANGE000000000000000", userId, ended(DAY + 1000));
    await change("01NEWCHANGE000000000000000", other, ended(DAY - 1000));
    expect(
      (await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true })).signUpsDeleted,
    ).toBe(1);
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).signUpsDeleted).toBe(1);
    expect(await t.db.selectFrom("email_changes").select("id").execute()).toEqual([
      { id: "01NEWCHANGE000000000000000" },
    ]);
  });

  it("deletes an address's wrong codes a day after they end (209)", async () => {
    const pause = (id: string, expiresAt: Date) =>
      t.db
        .insertInto("email_code_pauses")
        .values({ id, wrong_times: "[]", expires_at: toDbDate(expiresAt, t.dialect) })
        .execute();
    await pause("a".repeat(64), new Date(NOW.getTime() - DAY - 1000));
    await pause("b".repeat(64), new Date(NOW.getTime() - DAY + 1000));
    expect(
      (await runRetentionPurge(t.db, t.dialect, POLICY, NOW, { dryRun: true })).signUpsDeleted,
    ).toBe(1);
    expect((await runRetentionPurge(t.db, t.dialect, POLICY, NOW)).signUpsDeleted).toBe(1);
    expect(await t.db.selectFrom("email_code_pauses").select("id").execute()).toEqual([
      { id: "b".repeat(64) },
    ]);
  });

  it("clears the emails typed at sign-up with the IP retention, as failed sign-ins' are", async () => {
    const actions = [
      "auth.sign_up_requested",
      "auth.sign_up_code_failed",
      "user.signed_up",
      "user.declined",
    ];
    const old = await Promise.all(
      actions.map((action) =>
        auditEvent(OUTSIDE_IP, { action, metadata: { email: "ana@acme.com", outcome: "sent" } }),
      ),
    );
    const kept = await auditEvent(INSIDE_IP, {
      action: "auth.sign_up_requested",
      metadata: { email: "ana@acme.com", outcome: "sent" },
    });
    // An account's own email in another event stays.
    const created = await auditEvent(OUTSIDE_IP, {
      action: "user.approved",
      metadata: { email: "ana@acme.com" },
    });
    const counts = await runRetentionPurge(t.db, t.dialect, POLICY, NOW);
    expect(counts.emailsCleared).toBe(4);
    const metadata = async (id: string) =>
      decodeJson<Record<string, unknown>>(
        (
          await t.db
            .selectFrom("audit_log")
            .select("metadata")
            .where("id", "=", id)
            .executeTakeFirstOrThrow()
        ).metadata,
      );
    for (const id of old) expect(await metadata(id)).toEqual({ outcome: "sent" });
    expect(await metadata(kept)).toMatchObject({ email: "ana@acme.com" });
    expect(await metadata(created)).toMatchObject({ email: "ana@acme.com" });
  });
});
