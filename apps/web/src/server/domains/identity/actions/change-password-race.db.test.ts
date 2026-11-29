import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { memoryRateLimiter } from "../../../rate-limit/memory-store";
import { listAuditEvents } from "../../audit/actions/audit";
import { LOGIN_LIMIT } from "../models/login-rate-limiter";
import { argon2PasswordHasher } from "../repositories/argon2-password-hasher";
import type { AppAuth } from "../repositories/auth-instance";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { pausableHasher } from "../testing/pausable-hasher";
import { cookieHeaders, createTestUser, testAppAuth } from "../testing/test-auth";
import { createMyToken } from "./access-tokens";
import { adminEraseUser } from "./erase-user";
import { createRoot } from "./root-account";
import { changePassword, signIn } from "./session";
import { adminDisableUser, adminResetPassword } from "./user-admin";

// Feature 200, task 4: Change password writes only over the password it checked.
let t: TestDb;
let app: AppAuth;
let userId: string;
let asRoot: Headers;
const email = "someone@example.com";
const password = "correct horse battery";
const rootPassword = "root horse battery staple";
const resetTo = "the password root chose";
const many = () => memoryRateLimiter({ ...LOGIN_LIMIT, max: 1000 });
const outside = AsyncLocalStorage.snapshot();

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t, { limiter: many() });
  await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: rootPassword,
  });
  userId = await createTestUser(app, { email, password });
  asRoot = await signedIn("root@example.com", rootPassword);
});
afterEach(() => t.cleanup());

const signedIn = async (address = email, secret = password) => {
  const result = await signIn(
    new Headers(),
    { email: address, password: secret, rememberMe: true },
    app,
  );
  if (!result.ok) throw new Error(`sign-in failed: ${result.error}`);
  return cookieHeaders(result.headers.get("set-cookie"));
};
const canSignIn = async (secret: string) =>
  (
    await signIn(
      new Headers(),
      { email, password: secret, rememberMe: true },
      testAppAuth(t, { limiter: many() }),
    )
  ).ok;
const sessions = async () =>
  (await t.db.selectFrom("session").select("id").where("user_id", "=", userId).execute()).length;
const rootReset = async () => {
  await adminResetPassword(asRoot, userId, resetTo, app);
};
/** Only the hash, nothing ended: the conditional write itself must catch it. */
const hashOnly = async () => {
  const repo = kyselyIdentityRepository(t.db, t.dialect);
  await repo.setPassword(userId, await argon2PasswordHasher.hash(resetTo), new Date());
};
/** Every session ended, the password kept: what root's Reset two-factor and disabling do. */
const sessionsEnded = async () => {
  await t.db.deleteFrom("session").where("user_id", "=", userId).execute();
};
const resetByEmail = async () => {
  const repo = kyselyIdentityRepository(t.db, t.dialect);
  await repo.transaction(async (trx) => {
    await trx.setPassword(userId, await argon2PasswordHasher.hash(resetTo), new Date());
    await trx.deleteSessions(userId);
  });
};

describe("Change password (200)", () => {
  it("changes the password and leaves one session, as before", async () => {
    const mine = await signedIn();
    await signedIn();
    expect(
      await changePassword(mine, { current: password, next: "my own new password" }, app),
    ).toMatchObject({ ok: true });
    expect(await sessions()).toBe(1);
    expect(await canSignIn("my own new password")).toBe(true);
    expect(await canSignIn(password)).toBe(false);
  });

  /** Starts a change, runs `write` while its password check is held, then lets it go on. */
  const changeHeldWhile = async (write: () => Promise<void>) => {
    const mine = await signedIn();
    const hasher = pausableHasher();
    const racing = testAppAuth(t, { hasher, limiter: many() });
    const pause = hasher.pauseNextVerify();
    const attempt = changePassword(
      mine,
      { current: password, next: "my own new password" },
      racing,
    );
    await pause.reached;
    await write();
    pause.release();
    return attempt;
  };

  for (const [name, reset] of [
    ["a root reset", rootReset],
    ["a reset by email", resetByEmail],
  ] as const) {
    it(`answers signed out and writes nothing when ${name} lands between its check and its write`, async () => {
      expect(await changeHeldWhile(reset)).toEqual({ ok: false, error: "not_signed_in" });
      // The reset ended every session, and the changer got no new one.
      expect(await sessions()).toBe(0);
      expect(await canSignIn(resetTo)).toBe(true);
      expect(await canSignIn("my own new password")).toBe(false);
    });

    it(`keeps no session when ${name} lands after its write, before the check`, async () => {
      const mine = await signedIn();
      let once = false;
      const racing = testAppAuth(t, {
        limiter: many(),
        onSessionWritten: async () => {
          if (once) return;
          once = true;
          await outside(reset);
        },
      });
      expect(
        await changePassword(mine, { current: password, next: "my own new password" }, racing),
      ).toEqual({
        ok: false,
        error: "wrong_password",
      });
      expect(once).toBe(true);
      expect(await sessions()).toBe(0);
      expect(await canSignIn(resetTo)).toBe(true);
    });
  }

  it("writes nothing when only the password changed between its check and its write", async () => {
    expect(await changeHeldWhile(hashOnly)).toEqual({ ok: false, error: "wrong_password" });
    expect(await canSignIn(resetTo)).toBe(true);
    expect(await canSignIn("my own new password")).toBe(false);
  });

  it("answers signed out and writes nothing when its session ended meanwhile", async () => {
    expect(await changeHeldWhile(sessionsEnded)).toEqual({ ok: false, error: "not_signed_in" });
    expect(await sessions()).toBe(0);
    expect(await canSignIn(password)).toBe(true);
    expect(await canSignIn("my own new password")).toBe(false);
  });

  for (const [name, spare] of [
    ["every session, the new one too", false],
    ["every session but the new one, as if it ended before the insert", true],
  ] as const) {
    it(`records the change and signs out when ${name} ends after its write`, async () => {
      const mine = await signedIn();
      await createMyToken(mine, { name: "laptop" }, app);
      let raced: string | null = null;
      const racing = testAppAuth(t, {
        limiter: many(),
        onSessionWritten: async (sessionId) => {
          if (raced) return;
          raced = sessionId;
          await outside(() =>
            t.db
              .deleteFrom("session")
              .where("user_id", "=", userId)
              .where("id", "!=", spare ? sessionId : "")
              .execute(),
          );
        },
      });
      expect(
        await changePassword(mine, { current: password, next: "my own new password" }, racing),
      ).toEqual({ ok: true, required: false, signedOut: true });
      expect(raced).not.toBeNull();
      expect(await sessions()).toBe(0);
      // The change stands, and is recorded as any change is: the audit row, the tokens revoked.
      const changes = (await listAuditEvents(t.db, t.dialect, {})).events.filter(
        (event) => event.action === "user.password_changed",
      );
      expect(changes).toHaveLength(1);
      const live = await t.db
        .selectFrom("access_tokens")
        .select("id")
        .where("user_id", "=", userId)
        .where("revoked_at", "is", null)
        .execute();
      expect(live).toEqual([]);
      expect(await canSignIn("my own new password")).toBe(true);
      expect(await canSignIn(password)).toBe(false);
    });
  }

  it("leaves no session when only the password changes after its write", async () => {
    const mine = await signedIn();
    let once = false;
    const racing = testAppAuth(t, {
      limiter: many(),
      onSessionWritten: async () => {
        if (once) return;
        once = true;
        await outside(hashOnly);
      },
    });
    expect(
      await changePassword(mine, { current: password, next: "my own new password" }, racing),
    ).toEqual({ ok: false, error: "wrong_password" });
    // Its own session ends whether the new one is kept or not.
    expect(await sessions()).toBe(0);
    expect(await canSignIn(resetTo)).toBe(true);
  });

  const storedHash = async () =>
    (
      await t.db
        .selectFrom("account")
        .select("password")
        .where("user_id", "=", userId)
        .where("provider_id", "=", "credential")
        .executeTakeFirstOrThrow()
    ).password;
  const passwordChanges = async () =>
    (await listAuditEvents(t.db, t.dialect, {})).events.filter(
      (event) => event.action === "user.password_changed",
    ).length;
  const disable = async () => {
    await adminDisableUser(asRoot, userId, app);
  };

  it("writes nothing when the account is disabled between its check and its write", async () => {
    const before = await storedHash();
    expect(await changeHeldWhile(disable)).toEqual({ ok: false, error: "not_signed_in" });
    expect(await storedHash()).toBe(before);
    expect(await passwordChanges()).toBe(0);
  });

  it("writes nothing when the account is marked disabled, its sessions left, before its write", async () => {
    const before = await storedHash();
    const markedDisabled = async () => {
      await t.db
        .updateTable("user")
        .set({ disabled_at: toDbDate(new Date(), t.dialect) })
        .where("id", "=", userId)
        .execute();
    };
    expect(await changeHeldWhile(markedDisabled)).toEqual({ ok: false, error: "not_signed_in" });
    expect(await storedHash()).toBe(before);
  });

  for (const [name, end] of [
    ["the account is disabled", disable],
    ["every session ends", sessionsEnded],
  ] as const) {
    it(`records the change when ${name} right after its write, before its session`, async () => {
      const mine = await signedIn();
      const before = await storedHash();
      let once = false;
      const racing = testAppAuth(t, {
        limiter: many(),
        onPasswordWritten: async () => {
          if (once) return;
          once = true;
          await outside(end);
        },
      });
      expect(
        await changePassword(mine, { current: password, next: "my own new password" }, racing),
      ).toEqual({ ok: true, required: false, signedOut: true });
      expect(once).toBe(true);
      expect(await storedHash()).not.toBe(before);
      expect(await passwordChanges()).toBe(1);
      expect(await sessions()).toBe(0);
    });
  }

  it("records nothing when the account is erased right after its write", async () => {
    const mine = await signedIn();
    let once = false;
    const racing = testAppAuth(t, {
      limiter: many(),
      onPasswordWritten: async () => {
        if (once) return;
        once = true;
        await outside(async () => {
          await adminEraseUser(asRoot, userId, email, app);
        });
      },
    });
    expect(
      await changePassword(mine, { current: password, next: "my own new password" }, racing),
    ).toEqual({ ok: false, error: "not_signed_in" });
    expect(once).toBe(true);
    expect(await passwordChanges()).toBe(0);
    expect(await sessions()).toBe(0);
  });

  it("lets exactly one of two changes at once write its password", async () => {
    const first = await signedIn();
    const second = await signedIn();
    const hasher = pausableHasher();
    const racing = testAppAuth(t, { hasher, limiter: many() });
    const pauses = [hasher.pauseNextVerify(), hasher.pauseNextVerify()];
    const one = changePassword(
      first,
      { current: password, next: "the first new password" },
      racing,
    );
    await pauses[0]?.reached;
    const two = changePassword(
      second,
      { current: password, next: "the second new password" },
      racing,
    );
    await pauses[1]?.reached;
    // Both have checked the old password; the first writes, then the second goes on.
    pauses[0]?.release();
    expect(await one).toMatchObject({ ok: true });
    pauses[1]?.release();
    // The first ended every session, the second's included: it writes nothing.
    expect(await two).toEqual({ ok: false, error: "not_signed_in" });
    expect(await canSignIn("the first new password")).toBe(true);
    expect(await canSignIn("the second new password")).toBe(false);
  });
});
