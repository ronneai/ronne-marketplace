import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toDbBoolean } from "../../../db/dates";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { listAuditEvents } from "../../audit/actions/audit";
import { BREACH_CHECK_KEYS } from "../../settings/models/breach-check-policy";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import type { AppAuth } from "../repositories/auth-instance";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { cookieHeaders, createTestUser, testAppAuth } from "../testing/test-auth";
import { authenticateToken, exchangePassword } from "./access-tokens";
import { adminEraseUser } from "./erase-user";
import { createRoot } from "./root-account";
import { changePassword, passwordChangeReason, passwordChangeRequired, signIn } from "./session";

// Feature 196, task 6: a right password on the blocklist holds the account, on the web and for
// `rmk login`. The accounts are made with the test helper, which sets a password without the rule,
// as an account from before 196 has one.
let t: TestDb;
let app: AppAuth;
let anaId: string;
const LISTED = "Password1234";
const GOOD = "a long passphrase nobody uses";

beforeEach(async () => {
  vi.stubEnv("PUBLIC_URL", "https://marketplace.acme.example");
  t = await createTestDb();
  app = testAppAuth(t);
  anaId = await createTestUser(app, { email: "ana@example.com", password: LISTED, name: "Ana" });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await t.cleanup();
});

const webSignIn = (email: string, password: string) =>
  signIn(new Headers(), { email, password, rememberMe: false }, app);
const held = async () =>
  (
    await t.db
      .selectFrom("user")
      .select(["password_change_required_at", "password_change_reason"])
      .where("id", "=", anaId)
      .executeTakeFirstOrThrow()
  ).password_change_reason;
const found = async () =>
  (await listAuditEvents(t.db, t.dialect, {})).events.filter(
    (e) => e.action === "user.password_found_breached",
  );
const queued = () => t.db.selectFrom("mail_outbox").select(["template", "user_id"]).execute();

describe("the check at sign-in (196)", () => {
  it("signs a web user in, held, and the hold page says why", async () => {
    const result = await webSignIn("ana@example.com", LISTED);
    if (!result.ok) throw new Error(result.error);
    const headers = cookieHeaders(result.headers.get("set-cookie"));
    expect(await passwordChangeRequired(headers, app)).toBe(true);
    expect(await passwordChangeReason(headers, app)).toBe("breached");
    expect(await found()).toMatchObject([{ actorId: anaId, metadata: { source: "list" } }]);
    // Signing in again while held: no second event.
    expect((await webSignIn("ana@example.com", LISTED)).ok).toBe(true);
    expect(await found()).toHaveLength(1);
  });

  it("holds before the second step, for an account with two-factor", async () => {
    await t.db
      .updateTable("user")
      .set({ two_factor_enabled: toDbBoolean(true, t.dialect) })
      .where("id", "=", anaId)
      .execute();
    const result = await webSignIn("ana@example.com", LISTED);
    expect(result).toMatchObject({ ok: true, twoFactor: true });
    expect(await held()).toBe("breached");
  });

  it("checks nothing for a wrong password", async () => {
    expect((await webSignIn("ana@example.com", "Password12345")).ok).toBe(false);
    expect(await held()).toBeNull();
    expect(await found()).toEqual([]);
  });

  it("holds an rmk login too: the token works only for /me until the password is replaced", async () => {
    const result = await exchangePassword(
      { email: "ana@example.com", password: LISTED, name: "laptop" },
      new Headers(),
      app,
    );
    if (!result.ok) throw new Error(result.error);
    expect(await held()).toBe("breached");
    const auth = await authenticateToken(result.token.token, app);
    expect(auth).toMatchObject({ ok: true, value: { passwordChangeRequired: true } });
  });

  it("asks Have I Been Pwned when root turned it on, once a day, and holds on a hit", async () => {
    const bob = await createTestUser(app, {
      email: "bob@example.com",
      password: GOOD,
      name: "Bob",
    });
    await kyselySettingsRepository(t.db, t.dialect).set(
      BREACH_CHECK_KEYS.enabled,
      "on",
      null,
      new Date(),
    );
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(String(url));
        return new Response("0000000000000000000000000000000000A:0\n", { status: 200 });
      }),
    );
    expect((await webSignIn("bob@example.com", GOOD)).ok).toBe(true);
    expect((await webSignIn("bob@example.com", GOOD)).ok).toBe(true);
    // Asked once: the clear answer is kept for a day. Only the 5-character prefix was sent.
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/);

    // A hit: the suffix of GOOD's SHA-1 in the answer.
    await t.db.deleteFrom("password_checks").execute();
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(GOOD));
    const suffix = Buffer.from(digest).toString("hex").toUpperCase().slice(5);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(`${suffix}:12\n`, { status: 200 })),
    );
    expect((await webSignIn("bob@example.com", GOOD)).ok).toBe(true);
    const reason = await t.db
      .selectFrom("user")
      .select("password_change_reason")
      .where("id", "=", bob)
      .executeTakeFirstOrThrow();
    expect(reason.password_change_reason).toBe("breached");
    expect((await found()).at(-1)?.metadata).toEqual({ source: "hibp" });
  });

  it("lets a sign-in through when Have I Been Pwned doesn't answer", async () => {
    await createTestUser(app, { email: "bob@example.com", password: GOOD });
    await kyselySettingsRepository(t.db, t.dialect).set(
      BREACH_CHECK_KEYS.enabled,
      "on",
      null,
      new Date(),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect((await webSignIn("bob@example.com", GOOD)).ok).toBe(true);
    expect(await t.db.selectFrom("password_checks").selectAll().execute()).toEqual([]);
    expect(
      (await kyselySettingsRepository(t.db, t.dialect).get(BREACH_CHECK_KEYS.lastFailedAt))?.value,
    ).toBeTruthy();
  });

  it("queues the notice only when email is set up", async () => {
    // Without email set up, nothing is queued (189's rule), but the hold and the event stand.
    await webSignIn("ana@example.com", LISTED);
    expect(await queued()).toEqual([]);
    expect(await held()).toBe("breached");
  });

  const recordClear = () =>
    kyselyIdentityRepository(t.db, t.dialect).recordPasswordCheck(anaId, new Date());
  const checkRows = () =>
    t.db.selectFrom("password_checks").selectAll().where("user_id", "=", anaId).execute();
  const sessions = () =>
    t.db.selectFrom("session").select("id").where("user_id", "=", anaId).execute();

  it("forgets the last clear answer when the password is changed on the Password tab", async () => {
    await createTestUser(app, { email: "cy@example.com", password: GOOD });
    const result = await webSignIn("cy@example.com", GOOD);
    if (!result.ok) throw new Error(result.error);
    const cy = cookieHeaders(result.headers.get("set-cookie"));
    const cyId = (
      await t.db
        .selectFrom("user")
        .select("id")
        .where("email", "=", "cy@example.com")
        .executeTakeFirstOrThrow()
    ).id;
    await kyselyIdentityRepository(t.db, t.dialect).recordPasswordCheck(cyId, new Date());
    expect(
      (await changePassword(cy, { current: GOOD, next: "another long passphrase of mine" }, app))
        .ok,
    ).toBe(true);
    expect(
      await t.db.selectFrom("password_checks").selectAll().where("user_id", "=", cyId).execute(),
    ).toEqual([]);
  });

  it("deletes the row when the account is erased (103)", async () => {
    await createRoot(t.db, t.dialect, { email: "root@example.com", name: "Root", password: GOOD });
    const asRoot = await webSignIn("root@example.com", GOOD);
    if (!asRoot.ok) throw new Error(asRoot.error);
    await recordClear();
    await adminEraseUser(
      cookieHeaders(asRoot.headers.get("set-cookie")),
      anaId,
      "ana@example.com",
      app,
    );
    expect(await checkRows()).toEqual([]);
  });

  it("records nothing for a 200 that isn't Have I Been Pwned's answer", async () => {
    await createTestUser(app, { email: "bob@example.com", password: GOOD });
    await kyselySettingsRepository(t.db, t.dialect).set(
      BREACH_CHECK_KEYS.enabled,
      "on",
      null,
      new Date(),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>captive portal</html>", { status: 200 })),
    );
    expect((await webSignIn("bob@example.com", GOOD)).ok).toBe(true);
    expect(await t.db.selectFrom("password_checks").selectAll().execute()).toEqual([]);
  });

  it("ends only the session it opened when the check itself fails", async () => {
    await webSignIn("ana@example.com", LISTED); // held: an earlier session stays
    const before = await sessions();
    expect(before).toHaveLength(1);
    await t.db
      .updateTable("user")
      .set({ password_change_required_at: null, password_change_reason: null })
      .execute();
    // The check's write fails: the table is gone.
    await t.db.schema.dropTable("password_checks").execute();
    await kyselySettingsRepository(t.db, t.dialect).set(
      BREACH_CHECK_KEYS.enabled,
      "on",
      null,
      new Date(),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("0000000000000000000000000000000000A:0\n", { status: 200 })),
    );
    await t.db
      .updateTable("account")
      .set({ password: await (await app.auth.$context).password.hash(GOOD) })
      .where("user_id", "=", anaId)
      .execute();
    await expect(webSignIn("ana@example.com", GOOD)).rejects.toThrow();
    expect(await sessions()).toEqual(before);
  });

  it("makes no token when the check fails during rmk login", async () => {
    await t.db.schema.dropTable("password_checks").execute();
    await kyselySettingsRepository(t.db, t.dialect).set(
      BREACH_CHECK_KEYS.enabled,
      "on",
      null,
      new Date(),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(`${"0".repeat(34)}A:0\n`, { status: 200 })),
    );
    await t.db
      .updateTable("account")
      .set({ password: await (await app.auth.$context).password.hash(GOOD) })
      .where("user_id", "=", anaId)
      .execute();
    await expect(
      exchangePassword({ email: "ana@example.com", password: GOOD }, new Headers(), app),
    ).rejects.toThrow();
    expect(await t.db.selectFrom("access_tokens").selectAll().execute()).toEqual([]);
  });
});
