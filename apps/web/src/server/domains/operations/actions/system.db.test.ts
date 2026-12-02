import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { createRoot } from "../../identity/actions/root-account";
import { signIn } from "../../identity/actions/session";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { AppAuth } from "../../identity/repositories/auth-instance";
import { cookieHeaders, createTestUser, testAppAuth } from "../../identity/testing/test-auth";
import { systemStatus } from "./system";

// Admin › System's action, wired to the real readers, the real limiter and a real session (202).
let t: TestDb;
let app: AppAuth;
const password = "correct horse battery";

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t);
  await createRoot(t.db, t.dialect, { email: "root@example.com", name: "Root", password });
  await createTestUser(app, { email: "ana@example.com", password });
});
afterEach(() => t.cleanup());

const signedIn = async (email: string) => {
  const result = await signIn(new Headers(), { email, password, rememberMe: false }, app);
  if (!result.ok) throw new Error(result.error);
  return cookieHeaders(result.headers.get("set-cookie"));
};

describe("systemStatus action (202)", () => {
  it("reads every panel for root", async () => {
    const status = await systemStatus(await signedIn("root@example.com"), app);
    expect(status.database).toMatchObject({ ok: true, data: { dialect: t.dialect } });
    expect(status.jobs.ok).toBe(true);
    expect(status.instance.ok).toBe(true);
  });

  it("refuses a user and someone not signed in, and reads nothing for them", async () => {
    await expect(systemStatus(await signedIn("ana@example.com"), app)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(systemStatus(new Headers(), app)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
