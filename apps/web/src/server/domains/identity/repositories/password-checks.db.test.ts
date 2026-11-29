import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { hashFingerprint } from "../models/hash-fingerprint";
import type { PasswordHasher } from "../models/password-hasher";
import { pausableHasher } from "../testing/pausable-hasher";
import { createTestUser, TEST_SECRET, testAppAuth } from "../testing/test-auth";
import { argon2PasswordHasher } from "./argon2-password-hasher";
import type { AppAuth } from "./auth-instance";
import {
  checkedAPassword,
  checkedPassword,
  passwordChecksForTests,
  runWithPasswordChecks,
} from "./password-checks";

let t: TestDb;
let app: AppAuth;
let userId: string;
const email = "someone@example.com";
const password = "correct horse battery";

const storedHash = async () => {
  const row = await t.db
    .selectFrom("account")
    // Read as `stored`: argon2 output, never a password (docs/knowledge/codeql-password-hash.md).
    .select("password as stored")
    .where("user_id", "=", userId)
    .where("provider_id", "=", "credential")
    .executeTakeFirstOrThrow();
  return row.stored as string;
};

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t);
  userId = await createTestUser(app, { email, password });
});
afterEach(() => t.cleanup());

describe("a sign-in's password check (200)", () => {
  it("records the fingerprint of the stored password it matched", async () => {
    const fingerprint = hashFingerprint(TEST_SECRET, await storedHash());
    await runWithPasswordChecks(async () => {
      await app.auth.api.signInEmail({ body: { email, password } });
      expect(checkedPassword(fingerprint)).toBe(true);
    });
  });

  it("records nothing for a wrong password", async () => {
    await runWithPasswordChecks(async () => {
      await expect(
        app.auth.api.signInEmail({ body: { email, password: "not the password" } }),
      ).rejects.toThrow();
      expect(checkedAPassword()).toBe(false);
    });
  });

  it("runs each auth.api call in a store of its own, empty when it starts", async () => {
    // What the store held when each check began, read from inside the call by the hasher.
    const seen: (string[] | null)[] = [];
    const spying: PasswordHasher = {
      hash: (value) => argon2PasswordHasher.hash(value),
      verify: async (hash, value) => {
        const store = passwordChecksForTests();
        seen.push(store ? [...store] : null);
        return argon2PasswordHasher.verify(hash, value);
      },
    };
    const spied = testAppAuth(t, { hasher: spying });
    await spied.auth.api.signInEmail({ body: { email, password } });
    const other = "someone-else@example.com";
    await createTestUser(spied, { email: other, password });
    await Promise.all([
      spied.auth.api.signInEmail({ body: { email, password } }),
      spied.auth.api.signInEmail({ body: { email: other, password } }),
    ]);
    // A store in every call (none without the wrapper), never holding another call's check.
    expect(seen).toEqual([[], [], []]);
    expect(checkedAPassword()).toBe(false);
  });
});

describe("pausableHasher", () => {
  it("takes two pauses in order, one per matching check", async () => {
    const hasher = pausableHasher();
    const paused = testAppAuth(t, { hasher });
    const first = hasher.pauseNextVerify();
    const second = hasher.pauseNextVerify();
    const one = paused.auth.api.signInEmail({ body: { email, password } });
    await first.reached;
    const two = paused.auth.api.signInEmail({ body: { email, password } });
    await second.reached;
    first.release();
    second.release();
    await expect(Promise.all([one, two])).resolves.toHaveLength(2);
  });

  it("holds a matching check until released, then signs in", async () => {
    const hasher = pausableHasher();
    const paused = testAppAuth(t, { hasher });
    const pause = hasher.pauseNextVerify();
    let done = false;
    const signIn = paused.auth.api.signInEmail({ body: { email, password } }).then((result) => {
      done = true;
      return result;
    });
    await pause.reached;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(done).toBe(false);
    pause.release();
    await expect(signIn).resolves.toMatchObject({ user: { id: userId } });
  });
});
