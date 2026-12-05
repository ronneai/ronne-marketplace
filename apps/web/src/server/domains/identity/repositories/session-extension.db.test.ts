import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fromDbDate, toDbDate } from "../../../db/dates";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { type Auth, createAuth, mayExtendSession } from "./better-auth";

// #337: a session made for a day (without "Remember me", or a provider's) is never extended, even
// when the browser drops Better Auth's `dont_remember` cookie; one made with it still is.

let t: TestDb;
let auth: Auth;
let userId: string;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SESSION_COOKIE = "ronne.session_token";
const MARK_COOKIE = "ronne.dont_remember";

beforeAll(async () => {
  t = await createTestDb();
  auth = createAuth({
    validateSchema: false, // no background query left when the pool closes
    db: t.db,
    dialect: t.dialect,
    secret: "test-secret-test-secret-test-secret-00",
    baseURL: "http://localhost:3000",
  });
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser(
    { email: "someone@example.com", name: "Someone", emailVerified: false },
    { method: "admin" },
  );
  userId = user.id;
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.password.hash("correct horse battery"),
  });
});
afterAll(() => t.cleanup());

/** The `name=value` pairs a response set, by name. */
const cookies = (headers: Headers) =>
  new Map(
    (headers.get("set-cookie") ?? "")
      .split(/,(?=\s*[\w.-]+=)/)
      .map((cookie) => cookie.trim().split(";")[0] ?? "")
      .map((pair) => [pair.slice(0, pair.indexOf("=")), pair] as const),
  );

/** Signs in with a password; the session's token and the cookies the browser got. */
const signIn = async (rememberMe: boolean) => {
  const { headers, response } = await auth.api.signInEmail({
    body: { email: "someone@example.com", password: "correct horse battery", rememberMe },
    returnHeaders: true,
  });
  return { token: response.token, cookies: cookies(headers) };
};

/** Opens a provider's session, as identity's callback does (106). */
const providerSignIn = async () => {
  const { headers } = await auth.api.ronneSsoSession({ body: { userId }, returnHeaders: true });
  const set = cookies(headers);
  const pair = set.get(SESSION_COOKIE) ?? "";
  // The cookie's value is `<token>.<signature>`, URL-encoded.
  const token = decodeURIComponent(pair.slice(pair.indexOf("=") + 1)).split(".")[0] ?? "";
  return { token, cookies: set };
};

const row = async (token: string) => {
  const found = await t.db
    .selectFrom("session")
    .select(["created_at", "expires_at"])
    .where("token", "=", token)
    .executeTakeFirstOrThrow();
  return { createdAt: fromDbDate(found.created_at), expiresAt: fromDbDate(found.expires_at) };
};

/** Moves the session back in time by `ms`, both its dates, as if it were made that long ago. */
const age = async (token: string, ms: number) => {
  const { createdAt, expiresAt } = await row(token);
  await t.db
    .updateTable("session")
    .set({
      created_at: toDbDate(new Date(createdAt.getTime() - ms), t.dialect),
      expires_at: toDbDate(new Date(expiresAt.getTime() - ms), t.dialect),
    })
    .where("token", "=", token)
    .execute();
};

/** Reads the session as the app does, sending only the cookies named. */
const read = (set: Map<string, string>, names: string[]) =>
  auth.api.getSession({
    headers: new Headers({ cookie: names.map((name) => set.get(name) ?? "").join("; ") }),
  });

describe("extending a session (#337)", () => {
  it("never extends a session without Remember me, with or without its mark", async () => {
    const { token, cookies: set } = await signIn(false);
    expect(set.has(MARK_COOKIE)).toBe(true);
    await age(token, 20 * HOUR);
    const before = await row(token);
    expect(await read(set, [SESSION_COOKIE, MARK_COOKIE])).not.toBeNull();
    // The issue's step 2: the mark dropped, the session cookie kept.
    const session = await read(set, [SESSION_COOKIE]);
    // Still signed in, until the expiry it was made with.
    expect(session?.session.token).toBe(token);
    expect((await row(token)).expiresAt.getTime()).toBe(before.expiresAt.getTime());
  });

  it("never extends a provider's session without its mark", async () => {
    const { token, cookies: set } = await providerSignIn();
    expect(token).not.toBe("");
    const made = await row(token);
    expect(made.expiresAt.getTime() - made.createdAt.getTime()).toBeLessThanOrEqual(DAY + 1000);
    await age(token, 20 * HOUR);
    const before = await row(token);
    expect((await read(set, [SESSION_COOKIE]))?.session.token).toBe(token);
    expect((await row(token)).expiresAt.getTime()).toBe(before.expiresAt.getTime());
    // Read again: still not extended.
    await read(set, [SESSION_COOKIE]);
    expect((await row(token)).expiresAt.getTime()).toBe(before.expiresAt.getTime());
  });

  it("ends a provider's session at its first expiry", async () => {
    const { token, cookies: set } = await providerSignIn();
    await age(token, DAY + HOUR);
    expect(await read(set, [SESSION_COOKIE])).toBeNull();
  });

  it("still extends a session made with Remember me, a day after its last extension", async () => {
    const { token, cookies: set } = await signIn(true);
    // No mark: none set, or one cleared.
    expect(set.get(MARK_COOKIE) ?? `${MARK_COOKIE}=`).toBe(`${MARK_COOKIE}=`);
    await age(token, 2 * DAY);
    await read(set, [SESSION_COOKIE]);
    const after = await row(token);
    const days = (after.expiresAt.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });

  it("writes no new expiry when it can't tell which session it is", async () => {
    const { token } = await signIn(true);
    await age(token, 2 * DAY);
    const before = await row(token);
    // Outside a request: no session cookie names it.
    const ctx = await auth.$context;
    const updated = await ctx.internalAdapter.updateSession(token, {
      expiresAt: new Date(Date.now() + 90 * DAY),
    });
    expect(updated).toBeNull();
    expect((await row(token)).expiresAt.getTime()).toBe(before.expiresAt.getTime());
  });

  it("tells the two kinds apart by the lifetime a session was made with", () => {
    const createdAt = new Date("2026-12-04T12:00:00Z");
    const at = (ms: number) => ({ createdAt, expiresAt: new Date(createdAt.getTime() + ms) });
    expect(mayExtendSession(at(DAY))).toBe(false);
    expect(mayExtendSession(at(DAY + 59_000))).toBe(false);
    expect(mayExtendSession(at(DAY + 61_000))).toBe(true);
    expect(mayExtendSession(at(30 * DAY))).toBe(true);
    // A session that replaced one without Remember me keeps its expiry: less than a day.
    expect(mayExtendSession(at(5 * HOUR))).toBe(false);
  });
});
