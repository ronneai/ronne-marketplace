import { afterEach, beforeEach, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { kyselyOutboxRepository } from "./kysely-outbox-repository";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default).
let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

const now = new Date("2026-12-02T12:00:00.000Z");
const insert = (id: string, status: string, tried: Date) =>
  t.db
    .insertInto("mail_outbox")
    .values({
      id,
      template: "password_changed",
      locale: "en",
      recipient_hmac: "h".repeat(64),
      user_id: null,
      body_enc: null,
      status,
      attempts: 1,
      next_attempt_at: toDbDate(tried, t.dialect),
      claim_expires_at: null,
      claim_id: null,
      expires_at: null,
      last_error: null,
      created_at: toDbDate(tried, t.dialect),
      sent_at: null,
    })
    .execute();

it("counts what waits and what failed in the window, and nothing else (203)", async () => {
  const minutes = (n: number) => new Date(now.getTime() - n * 60_000);
  await insert("a1", "queued", minutes(5));
  await insert("a2", "sending", minutes(1));
  await insert("a3", "sent", minutes(2));
  await insert("a4", "dropped", minutes(2));
  await insert("f1", "failed", minutes(30));
  await insert("f2", "failed", minutes(59));
  await insert("f3", "failed", minutes(61));
  const repo = kyselyOutboxRepository(t.db, t.dialect);
  expect(await repo.health(minutes(60))).toEqual({ queued: 2, failedSince: 2 });
});

it("is zero on an empty outbox", async () => {
  const repo = kyselyOutboxRepository(t.db, t.dialect);
  expect(await repo.health(now)).toEqual({ queued: 0, failedSince: 0 });
});
