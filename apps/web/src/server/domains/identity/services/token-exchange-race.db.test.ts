import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { forUpdate } from "../../../db/locks";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { memoryRateLimiter } from "../../../rate-limit/memory-store";
import { createRoot } from "../actions/root-account";
import { signIn } from "../actions/session";
import { tokenDeps } from "../actions/token-deps";
import { adminResetPassword } from "../actions/user-admin";
import { LOGIN_LIMIT } from "../models/login-rate-limiter";
import type { PasswordHasher } from "../models/password-hasher";
import { argon2PasswordHasher } from "../repositories/argon2-password-hasher";
import type { AppAuth } from "../repositories/auth-instance";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { pausableHasher } from "../testing/pausable-hasher";
import { cookieHeaders, createTestUser, testAppAuth } from "../testing/test-auth";
import { exchangePasswordForToken } from "./token-exchange";

// Feature 200, task 5: `rmk login` makes a token only while the password it checked is current.
let t: TestDb;
let app: AppAuth;
let userId: string;
let asRoot: Headers;
const email = "someone@example.com";
const password = "correct horse battery";
const rootPassword = "root horse battery staple";
const newPassword = "a brand new password here";

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t, { limiter: memoryRateLimiter({ ...LOGIN_LIMIT, max: 1000 }) });
  await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: rootPassword,
  });
  userId = await createTestUser(app, { email, password });
  const root = await signIn(
    new Headers(),
    { email: "root@example.com", password: rootPassword, rememberMe: false },
    app,
  );
  if (!root.ok) throw new Error("root not signed in");
  asRoot = cookieHeaders(root.headers.get("set-cookie"));
});
afterEach(() => t.cleanup());

const exchange = (hasher: PasswordHasher = pausableHasher()) =>
  exchangePasswordForToken(
    {
      identity: kyselyIdentityRepository(t.db, t.dialect),
      tokens: tokenDeps(app),
      hasher,
      limiter: memoryRateLimiter({ ...LOGIN_LIMIT, max: 1000 }),
    },
    { email, password, name: "laptop" },
    { ip: null, userAgent: null },
  );
const tokens = async () =>
  (await t.db.selectFrom("access_tokens").select("id").where("user_id", "=", userId).execute())
    .length;
const created = async () =>
  (
    await t.db
      .selectFrom("audit_log")
      .select("id")
      .where("action", "=", "access_token.created")
      .execute()
  ).length;

/** Runs `write` while the exchange's password check is held. */
const heldWhile = async (write: () => Promise<void>) => {
  const hasher = pausableHasher();
  const pause = hasher.pauseNextVerify();
  const attempt = exchange(hasher);
  await pause.reached;
  await write();
  pause.release();
  return attempt;
};

describe("rmk's password exchange (200)", () => {
  it("makes a token when nothing changed", async () => {
    expect(await heldWhile(async () => {})).toMatchObject({ ok: true });
    expect(await tokens()).toBe(1);
  });

  for (const [name, write] of [
    ["a root reset", () => adminResetPassword(asRoot, userId, newPassword, app).then(() => {})],
    [
      "a reset by email",
      async () => {
        const repo = kyselyIdentityRepository(t.db, t.dialect);
        await repo.transaction(async (trx) => {
          await trx.setPassword(userId, await argon2PasswordHasher.hash(newPassword), new Date());
          await trx.deleteSessions(userId);
        });
      },
    ],
    [
      "a bare password write",
      async () => {
        const repo = kyselyIdentityRepository(t.db, t.dialect);
        await repo.setPassword(userId, await argon2PasswordHasher.hash(newPassword), new Date());
      },
    ],
    [
      "disabling the account",
      async () => {
        await t.db
          .updateTable("user")
          .set({ disabled_at: toDbDate(new Date(), t.dialect) })
          .where("id", "=", userId)
          .execute();
      },
    ],
  ] as const) {
    it(`answers invalid and makes no token when ${name} lands during its check`, async () => {
      const before = await created();
      expect(await heldWhile(write)).toEqual({ ok: false, error: "invalid_credentials" });
      expect(await tokens()).toBe(0);
      expect(await created()).toBe(before);
    });
  }

  it("answers invalid when the stored hash changes only in letter case during its check", async () => {
    // MySQL compares text without case by default: only an exact compare tells these apart.
    const flipped = async () => {
      const row = await t.db
        .selectFrom("account")
        .select(["id", "password"])
        .where("user_id", "=", userId)
        .where("provider_id", "=", "credential")
        .executeTakeFirstOrThrow();
      const hash = row.password ?? "";
      const at = [...hash].findIndex((char) => char.toLowerCase() !== char.toUpperCase());
      const char = hash[at] ?? "";
      const swapped = char === char.toLowerCase() ? char.toUpperCase() : char.toLowerCase();
      await t.db
        .updateTable("account")
        .set({ password: `${hash.slice(0, at)}${swapped}${hash.slice(at + 1)}` })
        .where("id", "=", row.id)
        .execute();
    };
    expect(await heldWhile(flipped)).toEqual({ ok: false, error: "invalid_credentials" });
    expect(await tokens()).toBe(0);
  });

  // SQLite runs one writer at a time in one connection: a second transaction can't be held open.
  it.runIf(Boolean(process.env.TEST_DATABASE_URL))(
    "waits for a reset holding the account's row, then answers invalid",
    async () => {
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked = () => {};
      const held = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const newHash = await argon2PasswordHasher.hash(newPassword);
      const reset = t.db.transaction().execute(async (trx) => {
        await forUpdate(
          trx.selectFrom("user").select("id").where("id", "=", userId),
          t.dialect,
        ).execute();
        await trx
          .updateTable("account")
          .set({ password: newHash })
          .where("user_id", "=", userId)
          .where("provider_id", "=", "credential")
          .execute();
        locked();
        await gate;
      });
      await held;
      // The exchange reads the old, committed hash and checks it; its token then waits for the row.
      const attempt = exchange(argon2PasswordHasher);
      await new Promise((resolve) => setTimeout(resolve, 500));
      release();
      await reset;
      expect(await attempt).toEqual({ ok: false, error: "invalid_credentials" });
      expect(await tokens()).toBe(0);
    },
  );
});
