import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { memoryRateLimiter } from "../../../rate-limit/memory-store";
import { LOGIN_LIMIT } from "../models/login-rate-limiter";
import { argon2PasswordHasher } from "../repositories/argon2-password-hasher";
import type { AppAuth } from "../repositories/auth-instance";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { pausableHasher } from "../testing/pausable-hasher";
import { cookieHeaders, createTestUser, testAppAuth } from "../testing/test-auth";
import { totpCode } from "../testing/totp";
import { createRoot } from "./root-account";
import { changePassword, signIn } from "./session";
import {
  completeTwoFactorSignIn,
  confirmTwoFactor,
  startTwoFactor,
  turnOffTwoFactor,
} from "./two-factor";
import { adminResetPassword } from "./user-admin";

// Feature 200, task 3: a session is kept only while the password that opened it is the account's.
let t: TestDb;
let app: AppAuth;
let userId: string;
let asRoot: Headers;
const email = "someone@example.com";
const password = "correct horse battery";
const rootPassword = "root horse battery staple";
const newPassword = "a brand new password here";

const many = () => memoryRateLimiter({ ...LOGIN_LIMIT, max: 1000 });

/**
 * Runs a writer outside the racing request's store: a hook runs inside that request, and a call
 * made there would share its store, which two real requests never do.
 */
const outside = AsyncLocalStorage.snapshot();
const sessionIds = async () =>
  new Set(
    (await t.db.selectFrom("session").select("id").where("user_id", "=", userId).execute()).map(
      (row) => row.id,
    ),
  );

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t, { limiter: many() });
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
afterEach(async () => {
  vi.useRealTimers();
  await t.cleanup();
});

const sessions = async () => {
  const rows = await t.db
    .selectFrom("session")
    .select("id")
    .where("user_id", "=", userId)
    .execute();
  return rows.length;
};

const signedIn = async (on: AppAuth = app) => {
  const result = await signIn(new Headers(), { email, password, rememberMe: true }, on);
  if (!result.ok) throw new Error(`sign-in failed: ${result.error}`);
  return cookieHeaders(result.headers.get("set-cookie"));
};

/** The write 194's reset by email makes: a new password, then every session ended. */
const resetByEmail = async () => {
  const repo = kyselyIdentityRepository(t.db, t.dialect);
  await repo.transaction(async (trx) => {
    await trx.setPassword(userId, await argon2PasswordHasher.hash(newPassword), new Date());
    await trx.deleteSessions(userId);
  });
};
const rootReset = async () => {
  await adminResetPassword(asRoot, userId, newPassword, app);
};
/** Another session of the account changes the password. */
const changedElsewhere = async (elsewhere: Headers) => {
  const changed = await changePassword(elsewhere, { current: password, next: newPassword }, app);
  if (!changed.ok) throw new Error(`change failed: ${changed.error}`);
};
/** Only the hash, nothing else ended: the check itself must catch it. */
const hashOnly = async () => {
  const repo = kyselyIdentityRepository(t.db, t.dialect);
  await repo.setPassword(userId, await argon2PasswordHasher.hash(newPassword), new Date());
};

describe("a sign-in racing a password change (200)", () => {
  const writers: [string, (elsewhere: Headers) => Promise<void>][] = [
    ["a reset by email", resetByEmail],
    ["a root reset", rootReset],
    ["another session's Change password", changedElsewhere],
    ["a bare password write", hashOnly],
  ];

  for (const [name, write] of writers) {
    it(`keeps no session when ${name} lands between the check and the insert`, async () => {
      const elsewhere = await signedIn();
      const hasher = pausableHasher();
      const racing = testAppAuth(t, { hasher, limiter: many() });
      const pause = hasher.pauseNextVerify();
      const attempt = signIn(new Headers(), { email, password, rememberMe: true }, racing);
      await pause.reached;
      await write(elsewhere);
      // What the writer left (Change password makes itself a new session): no more may appear.
      const before = await sessionIds();
      pause.release();
      expect(await attempt).toEqual({ ok: false, error: "invalid_credentials" });
      expect([...(await sessionIds())].filter((id) => !before.has(id))).toEqual([]);
    });

    it(`keeps no session when ${name} lands between the insert and the check`, async () => {
      const elsewhere = await signedIn();
      let once = false;
      let raced: string | null = null;
      const racing = testAppAuth(t, {
        limiter: many(),
        onSessionWritten: async (sessionId) => {
          if (once) return;
          once = true;
          raced = sessionId;
          await outside(() => write(elsewhere));
        },
      });
      expect(await signIn(new Headers(), { email, password, rememberMe: true }, racing)).toEqual({
        ok: false,
        error: "invalid_credentials",
      });
      expect(raced).not.toBeNull();
      const left = await t.db
        .selectFrom("session")
        .select("id")
        .where("id", "=", raced ?? "")
        .executeTakeFirst();
      expect(left).toBeUndefined();
    });
  }

  it("keeps the session when nothing changed", async () => {
    const hasher = pausableHasher();
    const racing = testAppAuth(t, { hasher, limiter: many() });
    const pause = hasher.pauseNextVerify();
    const attempt = signIn(new Headers(), { email, password, rememberMe: true }, racing);
    await pause.reached;
    pause.release();
    expect((await attempt).ok).toBe(true);
    expect(await sessions()).toBe(1);
  });

  it("fails exactly like a wrong password, and counts against the same limit", async () => {
    const limiter = memoryRateLimiter({ ...LOGIN_LIMIT, max: 1 });
    const racing = testAppAuth(t, { limiter, onSessionWritten: () => outside(hashOnly) });
    const refused = await signIn(new Headers(), { email, password, rememberMe: true }, racing);
    const wrongApp = testAppAuth(t, { limiter: memoryRateLimiter({ ...LOGIN_LIMIT, max: 1 }) });
    const wrong = await signIn(
      new Headers(),
      { email, password: "not the password", rememberMe: true },
      wrongApp,
    );
    expect(refused).toEqual(wrong);
    const next = await signIn(
      new Headers(),
      { email, password: newPassword, rememberMe: true },
      testAppAuth(t, { limiter }),
    );
    expect(next).toMatchObject({ ok: false, error: "rate_limited" });
  });
});

/** Turns two-factor on for the user; returns its URI and its backup codes. */
const enrolled = async () => {
  const session = await signedIn();
  const started = await startTwoFactor(session, { password }, app);
  if (!started.ok) throw new Error(started.error);
  const on = await confirmTwoFactor(
    session,
    { code: totpCode(started.uri), uri: started.uri },
    app,
  );
  if (!on.ok) throw new Error(on.error);
  return { uri: started.uri, backupCodes: started.backupCodes };
};
const firstStep = async () => {
  const result = await signIn(new Headers(), { email, password, rememberMe: true }, app);
  if (!result.ok || !result.twoFactor) throw new Error("no second step");
  return cookieHeaders(result.headers.get("set-cookie"));
};
/** Signs in through both steps with a backup code; returns the session's headers. */
const bothSteps = async (code: string) => {
  const done = await completeTwoFactorSignIn(
    await firstStep(),
    { code, method: "backup_code" },
    app,
  );
  if (!done.ok) throw new Error(`second step failed: ${done.error}`);
  return cookieHeaders(done.headers.get("set-cookie"));
};
const pendingRows = () =>
  t.db
    .selectFrom("verification")
    .select(["identifier", "value"])
    .where("identifier", "like", "2fa-password-%")
    .execute();
const gone = async (sessionId: string | null) =>
  (await t.db
    .selectFrom("session")
    .select("id")
    .where("id", "=", sessionId ?? "")
    .executeTakeFirst()) === undefined;

/** A writer that runs once, outside the racing request, when its session is written. */
const onceWritten = (write: () => Promise<void>) => {
  const state: { raced: string | null } = { raced: null };
  const hook = async (sessionId: string) => {
    if (state.raced) return;
    state.raced = sessionId;
    await outside(write);
  };
  return { state, hook };
};

const allWriters = (elsewhere: () => Headers) =>
  [
    ["a reset by email", resetByEmail],
    ["a root reset", rootReset],
    ["another session's Change password", () => changedElsewhere(elsewhere())],
    ["a bare password write", hashOnly],
  ] as const;

describe("two-factor's second step (200)", () => {
  let codes: string[] = [];
  let elsewhere: Headers;
  beforeEach(async () => {
    codes = (await enrolled()).backupCodes;
    elsewhere = await bothSteps(codes[9] ?? "");
  });
  const second = (pending: Headers, on: AppAuth = app) =>
    completeTwoFactorSignIn(pending, { code: codes[0] ?? "", method: "backup_code" }, on);

  it("keeps the first step's password beside the pending sign-in, as a fingerprint only", async () => {
    await firstStep();
    const rows = await pendingRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.value).toMatch(/^[0-9a-f]{64}$/);
  });

  it("signs in when the password is unchanged, and spends the pending row", async () => {
    const done = await second(await firstStep());
    expect(done.ok).toBe(true);
    expect(await pendingRows()).toHaveLength(0);
  });

  for (const [name, write] of allWriters(() => elsewhere)) {
    it(`refuses when ${name} lands between the two steps`, async () => {
      const pending = await firstStep();
      await write();
      const before = await sessionIds();
      expect(await second(pending)).toEqual({ ok: false, error: "refused" });
      expect([...(await sessionIds())].filter((id) => !before.has(id))).toEqual([]);
    });

    it(`refuses when ${name} lands between the second step's insert and the check`, async () => {
      const pending = await firstStep();
      const { state, hook } = onceWritten(write);
      const racing = testAppAuth(t, { limiter: many(), onSessionWritten: hook });
      expect(await second(pending, racing)).toEqual({ ok: false, error: "refused" });
      expect(state.raced).not.toBeNull();
      expect(await gone(state.raced)).toBe(true);
    });
  }

  it("refuses when its session ends between the check and the read", async () => {
    const pending = await firstStep();
    // A reset landing just after the check kept it: the session is gone when it's looked up.
    const ctx = await app.auth.$context;
    const lookup = vi.spyOn(ctx.internalAdapter, "findSession").mockResolvedValueOnce(null);
    try {
      expect(await second(pending)).toEqual({ ok: false, error: "refused" });
    } finally {
      lookup.mockRestore();
    }
  });

  it("refuses when the pending row is missing", async () => {
    const pending = await firstStep();
    await t.db.deleteFrom("verification").where("identifier", "like", "2fa-password-%").execute();
    const before = await sessionIds();
    expect(await second(pending)).toEqual({ ok: false, error: "refused" });
    expect([...(await sessionIds())].filter((id) => !before.has(id))).toEqual([]);
  });
});

describe("turning two-factor off (200)", () => {
  let codes: string[] = [];
  let signedInHeaders: Headers;
  let elsewhere: Headers;
  beforeEach(async () => {
    codes = (await enrolled()).backupCodes;
    signedInHeaders = await bothSteps(codes[9] ?? "");
    elsewhere = await bothSteps(codes[8] ?? "");
  });
  const off = (on: AppAuth) =>
    turnOffTwoFactor(signedInHeaders, { password, code: codes[0] ?? "" }, on);

  it("turns it off when nothing changed", async () => {
    expect((await off(app)).ok).toBe(true);
  });

  for (const [name, write] of allWriters(() => elsewhere)) {
    // Turning off checks the password twice: Ronne's own check first, then Better Auth's.
    for (const [which, pauses] of [
      ["its first password check", 1],
      ["Better Auth's password check", 2],
    ] as const) {
      it(`answers signed out when ${name} lands during ${which}`, async () => {
        const hasher = pausableHasher();
        const racing = testAppAuth(t, { hasher, limiter: many() });
        const held = Array.from({ length: pauses }, () => hasher.pauseNextVerify());
        const attempt = off(racing);
        for (const [index, pause] of held.entries()) {
          await pause.reached;
          if (index === held.length - 1) await write();
          pause.release();
        }
        const before = await sessionIds();
        const answer = await attempt;
        if (name === "a bare password write" && pauses === 1) {
          // Its session lives on and Better Auth's own check then finds the password wrong.
          expect(answer.ok).toBe(false);
        } else {
          expect(answer).toEqual({ ok: false, error: "not_signed_in" });
        }
        expect([...(await sessionIds())].filter((id) => !before.has(id))).toEqual([]);
      });
    }

    it(`answers signed out when ${name} lands between the insert and the check`, async () => {
      const { state, hook } = onceWritten(write);
      const racing = testAppAuth(t, { limiter: many(), onSessionWritten: hook });
      expect(await off(racing)).toEqual({ ok: false, error: "not_signed_in" });
      expect(state.raced).not.toBeNull();
      expect(await gone(state.raced)).toBe(true);
    });
  }
});

describe("turning two-factor on (200)", () => {
  let session: Headers;
  let elsewhere: Headers;
  let uri: string;
  beforeEach(async () => {
    session = await signedIn();
    elsewhere = await signedIn();
    const started = await startTwoFactor(session, { password }, app);
    if (!started.ok) throw new Error(started.error);
    uri = started.uri;
  });
  const confirm = (on: AppAuth) => confirmTwoFactor(session, { code: totpCode(uri), uri }, on);
  // Confirming checks no password: a bare write ends nothing, so only writers that end sessions.
  const ending = allWriters(() => elsewhere).filter(([name]) => name !== "a bare password write");

  it("turns it on when nothing changed", async () => {
    expect((await confirm(app)).ok).toBe(true);
  });

  for (const [name, write] of ending) {
    it(`answers signed out when ${name} lands before the confirmation`, async () => {
      await write();
      const before = await sessionIds();
      expect(await confirm(app)).toMatchObject({ ok: false, error: "not_signed_in" });
      expect([...(await sessionIds())].filter((id) => !before.has(id))).toEqual([]);
    });

    it(`answers signed out when ${name} lands between the insert and the check`, async () => {
      const { state, hook } = onceWritten(write);
      const racing = testAppAuth(t, { limiter: many(), onSessionWritten: hook });
      expect(await confirm(racing)).toMatchObject({ ok: false, error: "not_signed_in" });
      expect(state.raced).not.toBeNull();
      expect(await gone(state.raced)).toBe(true);
    });
  }

  it("answers signed out when the session it replaces ended meanwhile", async () => {
    const { state, hook } = onceWritten(async () => {
      await t.db
        .deleteFrom("session")
        .where("user_id", "=", userId)
        .where("id", "!=", state.raced ?? "")
        .execute();
    });
    const racing = testAppAuth(t, { limiter: many(), onSessionWritten: hook });
    expect(await confirm(racing)).toMatchObject({ ok: false, error: "not_signed_in" });
    expect(await gone(state.raced)).toBe(true);
  });
});
