import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toDbBoolean, toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { memoryRateLimiter } from "../../../rate-limit/memory-store";
import { listAuditEvents } from "../../audit/actions/audit";
import { openBody } from "../../mail/models/outbox";
import { saveMailSetup } from "../../mail/services/mail-setup";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import type { CurrentUser } from "../models/user";
import type { AppAuth } from "../repositories/auth-instance";
import { kyselyIdentityProviderRepository } from "../repositories/kysely-identity-provider-repository";
import { kyselySignInMethodsRepository } from "../repositories/kysely-sign-in-methods-repository";
import { PROVIDER_TYPES } from "../repositories/provider-type-registry";
import {
  createProvider,
  enableProvider,
  type IdentityProviderDeps,
  markProviderTested,
} from "../services/identity-providers";
import { linkProvider } from "../services/sign-in-methods";
import { type FakeOidc, followAuthorize, startFakeOidc } from "../testing/fake-oidc-server";
import { cookieHeaders, createTestUser, TEST_BASE_URL, testAppAuth } from "../testing/test-auth";
import { totpCode } from "../testing/totp";
import { signIn } from "./session";
import {
  setPasswordFromAccount,
  signInMethods,
  startProviderLink,
  unlinkFromAccount,
} from "./sign-in-methods";
import { completeSsoSignIn, SSO_LIMIT, SSO_STATE_COOKIE } from "./sso";
import { confirmTwoFactor, startTwoFactor } from "./two-factor";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let app: AppAuth;
let fake: FakeOidc;
let root: CurrentUser;
let deps: IdentityProviderDeps;
const limiter = memoryRateLimiter({ ...SSO_LIMIT, max: 10_000 });
const PASSWORD = "correct horse battery";
const AUTH_SECRET = "test-secret-test-secret-test-secret-00";

const signedIn = async (email: string) => {
  const result = await signIn(new Headers(), { email, password: PASSWORD, rememberMe: false }, app);
  if (!result.ok) throw new Error("not signed in");
  return cookieHeaders(result.headers.get("set-cookie"));
};

const addProvider = async (id: string, preset: string) => {
  const created = await createProvider(deps, { user: root, ip: null }, id, {
    type: "oidc",
    preset,
    name: id === "google" ? "Google" : "LinkedIn",
    config: {
      issuer: fake.issuer,
      clientId: fake.clientId,
      clientSecret: fake.clientSecret,
      scopes: "openid email profile",
    },
    domains: "",
    linkByEmail: false,
    groupsClaim: "",
  });
  await markProviderTested(deps, { user: root, ip: null }, id, created.updatedAt);
  await enableProvider(deps, { user: root, ip: null }, id);
};

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t);
  fake = await startFakeOidc();
  const rootId = await createTestUser(app, {
    email: "root@acme.com",
    password: PASSWORD,
    role: "root",
  });
  root = { id: rootId, email: "root@acme.com", name: "Root", role: "root", workspaces: {} };
  deps = {
    repo: kyselyIdentityProviderRepository(t.db, t.dialect),
    types: PROVIDER_TYPES,
    authSecret: AUTH_SECRET,
  };
  await addProvider("google", "google-account");
});
afterEach(async () => {
  await fake.close();
  await t.cleanup();
});

/** Link mode's round trip from `browser`: the start, the provider, the callback in that browser. */
const link = async (
  browser: Headers,
  input: { provider?: string; password?: string; code?: string } = {},
  callbackBrowser: Headers = browser,
) => {
  const started = await startProviderLink(
    browser,
    {
      provider: input.provider ?? "google",
      password: input.password ?? PASSWORD,
      code: input.code ?? "",
    },
    app,
  );
  if (!started.ok) return { started, location: null };
  const back = await followAuthorize(started.url);
  const cookie = [callbackBrowser.get("cookie"), `${SSO_STATE_COOKIE}=${started.cookie.value}`]
    .filter(Boolean)
    .join("; ");
  const response = await completeSsoSignIn(
    new Request(back.href, { headers: { cookie } }),
    input.provider ?? "google",
    app,
    { limiter },
  );
  return { started, location: response.headers.get("location") ?? "" };
};
const links = async (email: string) => {
  const user = await t.db
    .selectFrom("user")
    .select("id")
    .where("email", "=", email)
    .executeTakeFirst();
  const rows = await t.db
    .selectFrom("account")
    .select(["provider_id", "account_id"])
    .where("user_id", "=", user?.id ?? "")
    .execute();
  return rows.map((r) => r.provider_id).sort();
};
const audit = async (action: string) =>
  (await listAuditEvents(t.db, t.dialect, { dir: "asc" })).events.filter(
    (e) => e.action === action,
  );
const sessions = async () => (await t.db.selectFrom("session").select("id").execute()).length;

describe("linking a provider from Account › Sign-in methods (192)", () => {
  it("links after the password, whatever the provider's email, and signs nobody in", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    const browser = await signedIn("alice@acme.com");
    fake.user = { sub: "sub-alice", email: "someone-else@yahoo.com", emailVerified: false };
    const before = await sessions();
    const { location } = await link(browser);
    expect(location).toBe(`${TEST_BASE_URL}/account/sign-in-methods?linked=google`);
    expect(await links("alice@acme.com")).toEqual(["credential", "google"]);
    expect(await sessions()).toBe(before);
    expect(await audit("auth.provider_linked")).toMatchObject([
      { metadata: { via: "account", provider: "google" } },
    ]);
    const methods = await signInMethods(browser, app);
    expect(methods?.linked.map((p) => [p.providerId, p.name])).toEqual([["google", "Google"]]);
    expect(methods?.linkable).toEqual([]);
  });

  it("refuses a wrong password, and starts nothing", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    const browser = await signedIn("alice@acme.com");
    const { started } = await link(browser, { password: "not the password" });
    expect(started).toMatchObject({ ok: false, error: "wrong_password" });
    expect(await links("alice@acme.com")).toEqual(["credential"]);
  });

  it("asks for the two-factor code too, and refuses a wrong one", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    let browser = await signedIn("alice@acme.com");
    const begun = await startTwoFactor(browser, { password: PASSWORD }, app);
    if (!("uri" in begun)) throw new Error("not started");
    const uri = begun.uri as string;
    const on = await confirmTwoFactor(browser, { code: totpCode(uri), uri }, app);
    if (!on.ok) throw new Error("not on");
    browser = cookieHeaders(on.headers.get("set-cookie"));
    fake.user = { sub: "sub-alice", email: "alice@acme.com", emailVerified: true };
    expect((await link(browser, { code: "" })).started).toMatchObject({ error: "wrong_code" });
    expect((await link(browser, { code: "000000" })).started).toMatchObject({
      error: "wrong_code",
    });
    const { location } = await link(browser, { code: totpCode(uri, { step: 1 }) });
    expect(location).toContain("linked=google");
    // The same code again is spent.
    expect((await link(browser, { code: totpCode(uri, { step: 1 }) })).started).toMatchObject({
      ok: false,
    });
  });

  it("refuses a subject already linked to another account, changing nothing", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    await createTestUser(app, { email: "bob@acme.com", password: PASSWORD });
    fake.user = { sub: "sub-shared", email: "x@gmail.com", emailVerified: true };
    expect((await link(await signedIn("alice@acme.com"))).location).toContain("linked=google");
    const { location } = await link(await signedIn("bob@acme.com"));
    expect(location).toBe(
      `${TEST_BASE_URL}/account/sign-in-methods?error=linked_to_another&provider=google`,
    );
    expect(await links("bob@acme.com")).toEqual(["credential"]);
  });

  it("links one subject to one account, though two links finish at the same moment", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    await createTestUser(app, { email: "bob@acme.com", password: PASSWORD });
    fake.user = { sub: "sub-shared", email: "x@gmail.com", emailVerified: true };
    const start = async (email: string) => {
      const browser = await signedIn(email);
      const started = await startProviderLink(
        browser,
        { provider: "google", password: PASSWORD, code: "" },
        app,
      );
      if (!started.ok) throw new Error("not started");
      const back = await followAuthorize(started.url);
      const cookie = `${browser.get("cookie")}; ${SSO_STATE_COOKIE}=${started.cookie.value}`;
      return () =>
        completeSsoSignIn(new Request(back.href, { headers: { cookie } }), "google", app, {
          limiter,
        });
    };
    const finish = await Promise.all([start("alice@acme.com"), start("bob@acme.com")]);
    const answers = await Promise.all(finish.map((run) => run()));
    const where = answers.map((r) => r.headers.get("location") ?? "").sort();
    expect(where.filter((l) => l.includes("linked=google"))).toHaveLength(1);
    expect(where.filter((l) => l.includes("error=linked_to_another"))).toHaveLength(1);
    const rows = await t.db
      .selectFrom("account")
      .select("user_id")
      .where("provider_id", "=", "google")
      .execute();
    expect(rows).toHaveLength(1);
  });

  it("spends no code on a provider that isn't on, or isn't there", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    const browser = await signedIn("alice@acme.com");
    expect(
      (await startProviderLink(browser, { provider: "nope", password: "wrong", code: "" }, app)).ok,
    ).toBe(false);
    expect(
      await startProviderLink(browser, { provider: "nope", password: "wrong", code: "" }, app),
    ).toMatchObject({ error: "unavailable" });
  });

  it("finishes only in the browser of the account that started it", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    await createTestUser(app, { email: "bob@acme.com", password: PASSWORD });
    const alice = await signedIn("alice@acme.com");
    fake.user = { sub: "sub-alice", email: "alice@acme.com", emailVerified: true };
    const elsewhere = await link(alice, {}, new Headers());
    expect(elsewhere.location).toContain("error=expired");
    const asBob = await link(alice, {}, await signedIn("bob@acme.com"));
    expect(asBob.location).toContain("error=expired");
    expect(await links("alice@acme.com")).toEqual(["credential"]);
    expect(await links("bob@acme.com")).toEqual(["credential"]);
  });

  it("without a password, links only within 10 minutes of signing in through a linked provider", async () => {
    await addProvider("linkedin", "linkedin");
    fake.switches.secretPost = false;
    // Dan has no password: created by Google at his first sign-in.
    await t.db
      .updateTable("identity_providers")
      .set({
        any_domain: toDbBoolean(true, t.dialect),
        creates_accounts: toDbBoolean(true, t.dialect),
      })
      .where("id", "=", "google")
      .execute();
    fake.user = { sub: "sub-dan", email: "dan@yahoo.com", emailVerified: true, name: "Dan" };
    const started = await (await import("./sso")).startSsoSignIn(
      new Headers(),
      { provider: "google" },
      app,
      { limiter },
    );
    if (!started.ok) throw new Error("not started");
    const back = await followAuthorize(started.url);
    const signedInDan = await completeSsoSignIn(
      new Request(back.href, {
        headers: { cookie: `${SSO_STATE_COOKIE}=${started.cookie.value}` },
      }),
      "google",
      app,
      { limiter },
    );
    // The browser's jar: the callback's cleared state cookie isn't kept.
    const dan = cookieHeaders(
      signedInDan.headers
        .getSetCookie()
        .filter((c) => !c.startsWith(`${SSO_STATE_COOKIE}=`))
        .join(", "),
    );
    expect((await signInMethods(dan, app))?.fresh).toBe(true);
    // An hour later, the session is no longer fresh.
    await t.db
      .updateTable("session")
      .set({ created_at: toDbDate(new Date(Date.now() - 3600_000), t.dialect) })
      .execute();
    fake.switches.secretPost = true;
    fake.user = { sub: "sub-dan-li", email: "dan@yahoo.com", emailVerified: true };
    expect((await link(dan, { provider: "linkedin", password: "" })).started).toMatchObject({
      error: "not_fresh",
    });
    await t.db
      .updateTable("session")
      .set({ created_at: toDbDate(new Date(), t.dialect) })
      .execute();
    expect((await link(dan, { provider: "linkedin", password: "" })).location).toContain(
      "linked=linkedin",
    );
    expect(await links("dan@yahoo.com")).toEqual(["google", "linkedin"]);
  });
});

describe("unlinking a provider (192)", () => {
  it("unlinks while the password remains, audited", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    const browser = await signedIn("alice@acme.com");
    fake.user = { sub: "sub-alice", email: "alice@acme.com", emailVerified: true };
    await link(browser);
    expect((await signInMethods(browser, app))?.linked[0]?.canUnlink).toBe(true);
    expect(await unlinkFromAccount(browser, "google", app)).toEqual({ ok: true });
    expect(await links("alice@acme.com")).toEqual(["credential"]);
    expect(await audit("auth.provider_unlinked")).toMatchObject([
      { metadata: { via: "account", provider: "google" } },
    ]);
    expect(await unlinkFromAccount(browser, "google", app)).toEqual({
      ok: false,
      error: "not_linked",
    });
    // The password is never a provider to unlink.
    expect(await unlinkFromAccount(browser, "credential", app)).toEqual({
      ok: false,
      error: "not_linked",
    });
  });

  it("keeps a way in when two unlinks run at the same moment", async () => {
    await addProvider("linkedin", "linkedin");
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    const browser = await signedIn("alice@acme.com");
    fake.user = { sub: "sub-alice", email: "alice@acme.com", emailVerified: true };
    await link(browser);
    fake.switches.secretPost = true;
    fake.user = { sub: "sub-alice-li", email: "alice@acme.com", emailVerified: true };
    await link(browser, { provider: "linkedin" });
    await t.db
      .updateTable("account")
      .set({ password: null })
      .where("provider_id", "=", "credential")
      .execute();
    const results = await Promise.all([
      unlinkFromAccount(browser, "google", app),
      unlinkFromAccount(browser, "linkedin", app),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toMatchObject([{ error: "last_way" }]);
    expect((await links("alice@acme.com")).filter((p) => p !== "credential")).toHaveLength(1);
  });

  it("refuses to unlink the last way in", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    const browser = await signedIn("alice@acme.com");
    fake.user = { sub: "sub-alice", email: "alice@acme.com", emailVerified: true };
    await link(browser);
    // No password left: the provider is the only way in.
    await t.db
      .updateTable("account")
      .set({ password: null })
      .where("provider_id", "=", "credential")
      .execute();
    expect((await signInMethods(browser, app))?.linked[0]?.canUnlink).toBe(false);
    expect(await unlinkFromAccount(browser, "google", app)).toEqual({
      ok: false,
      error: "last_way",
    });
    expect(await links("alice@acme.com")).toEqual(["credential", "google"]);
  });

  it("doesn't count a password Root only keeps out, for someone who isn't root", async () => {
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    const browser = await signedIn("alice@acme.com");
    fake.user = { sub: "sub-alice", email: "alice@acme.com", emailVerified: true };
    await link(browser);
    await t.db
      .insertInto("instance_settings")
      .values({
        key: "password_sign_in",
        value: "root_only",
        updated_by: null,
        updated_at: toDbDate(new Date(), t.dialect),
      })
      .execute();
    expect(await unlinkFromAccount(browser, "google", app)).toEqual({
      ok: false,
      error: "last_way",
    });
  });

  it("doesn't count a provider root turned off as a way in", async () => {
    await addProvider("linkedin", "linkedin");
    await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
    const browser = await signedIn("alice@acme.com");
    fake.user = { sub: "sub-alice", email: "alice@acme.com", emailVerified: true };
    await link(browser);
    fake.switches.secretPost = true;
    fake.user = { sub: "sub-alice-li", email: "alice@acme.com", emailVerified: true };
    await link(browser, { provider: "linkedin" });
    await t.db
      .updateTable("account")
      .set({ password: null })
      .where("provider_id", "=", "credential")
      .execute();
    await t.db
      .updateTable("identity_providers")
      .set({ enabled: toDbBoolean(false, t.dialect) })
      .where("id", "=", "linkedin")
      .execute();
    // LinkedIn is off, so Google is the one way in left; LinkedIn itself may go.
    expect(await unlinkFromAccount(browser, "google", app)).toEqual({
      ok: false,
      error: "last_way",
    });
    expect(await unlinkFromAccount(browser, "linkedin", app)).toEqual({ ok: true });
  });
});

describe("the notices (192, 189)", () => {
  it("emails the account when a provider is linked, and when it's unlinked", async () => {
    vi.stubEnv("AUTH_SECRET", AUTH_SECRET);
    try {
      await saveMailSetup(
        { repo: kyselySettingsRepository(t.db, t.dialect) },
        { user: root, ip: null },
        {
          transport: "resend",
          fromAddress: "marketplace@acme.com",
          replyTo: "it-help@acme.com",
          contact: "it-help@acme.com",
          secret: "re_test_key",
        },
        { authSecret: AUTH_SECRET, allowedHosts: new Set() },
      );
      const id = await createTestUser(app, { email: "alice@acme.com", password: PASSWORD });
      const browser = await signedIn("alice@acme.com");
      fake.user = { sub: "sub-alice", email: "alice@acme.com", emailVerified: true };
      await link(browser);
      expect(await unlinkFromAccount(browser, "google", app)).toEqual({ ok: true });
      const rows = await t.db.selectFrom("mail_outbox").selectAll().orderBy("created_at").execute();
      expect(rows.map((r) => [r.template, r.user_id])).toEqual([
        ["provider_linked", id],
        ["provider_unlinked", id],
      ]);
      const body = openBody(AUTH_SECRET, rows[0]?.id ?? "", rows[0]?.body_enc ?? "");
      expect(body).toMatchObject({ to: "alice@acme.com" });
      expect(body?.text).toContain("with Google.");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("a first password for an account a provider made (192)", () => {
  /** Dan, made by Google at his first sign-in: no password; his browser's cookies. */
  const danViaGoogle = async () => {
    await t.db
      .updateTable("identity_providers")
      .set({
        any_domain: toDbBoolean(true, t.dialect),
        creates_accounts: toDbBoolean(true, t.dialect),
      })
      .where("id", "=", "google")
      .execute();
    fake.user = { sub: "sub-dan", email: "dan@yahoo.com", emailVerified: true, name: "Dan" };
    const { startSsoSignIn } = await import("./sso");
    const started = await startSsoSignIn(new Headers(), { provider: "google" }, app, { limiter });
    if (!started.ok) throw new Error("not started");
    const back = await followAuthorize(started.url);
    const response = await completeSsoSignIn(
      new Request(back.href, {
        headers: { cookie: `${SSO_STATE_COOKIE}=${started.cookie.value}` },
      }),
      "google",
      app,
      { limiter },
    );
    return cookieHeaders(
      response.headers
        .getSetCookie()
        .filter((c) => !c.startsWith(`${SSO_STATE_COOKIE}=`))
        .join(", "),
    );
  };
  const NEW = "a new and long passphrase";
  const hasPassword = async (email: string) => {
    const user = await t.db
      .selectFrom("user")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirst();
    const row = await t.db
      .selectFrom("account")
      .select("password as stored")
      .where("user_id", "=", user?.id ?? "")
      .where("provider_id", "=", "credential")
      .executeTakeFirst();
    return Boolean(row?.stored);
  };
  const manage = async (email: string) => {
    const user = await t.db
      .selectFrom("user")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirst();
    await t.db
      .updateTable("identity_providers")
      .set({ scim_enabled_at: toDbDate(new Date(), t.dialect) })
      .where("id", "=", "google")
      .execute();
    await t.db
      .insertInto("scim_users")
      .values({
        id: newId(),
        provider_id: "google",
        user_id: user?.id ?? "",
        external_id: null,
        user_name: email,
        given_name: null,
        family_name: null,
        display_name: null,
        active: toDbBoolean(true, t.dialect),
        created_at: toDbDate(new Date(), t.dialect),
        updated_at: toDbDate(new Date(), t.dialect),
        deleted_at: null,
      } as never)
      .execute();
  };

  it("sets one within 10 minutes of a sign-in, audited, and two-factor can then be turned on", async () => {
    const dan = await danViaGoogle();
    expect(await setPasswordFromAccount(dan, { password: NEW, confirm: NEW }, app)).toEqual({
      ok: true,
    });
    expect(await hasPassword("dan@yahoo.com")).toBe(true);
    expect(await audit("user.password_set")).toMatchObject([{ metadata: { via: "account" } }]);
    // Google still signs him in.
    const again = await danViaGoogle();
    expect((await signInMethods(again, app))?.linked.map((p) => p.providerId)).toEqual(["google"]);
    // And two-factor's setup takes the new password, and turns on.
    const begun = await startTwoFactor(dan, { password: NEW }, app);
    if (!("uri" in begun)) throw new Error("not started");
    const uri = begun.uri as string;
    const on = await confirmTwoFactor(dan, { code: totpCode(uri), uri }, app);
    expect(on.ok).toBe(true);
    const user = await t.db
      .selectFrom("user")
      .select("two_factor_enabled")
      .where("email", "=", "dan@yahoo.com")
      .executeTakeFirst();
    expect(Boolean(user?.two_factor_enabled)).toBe(true);
    // Only once: the account has a password now (in the session turning two-factor on gave back).
    if (!on.ok) throw new Error("not on");
    const later = cookieHeaders(on.headers.get("set-cookie"));
    expect(await setPasswordFromAccount(later, { password: NEW, confirm: NEW }, app)).toEqual({
      ok: false,
      error: "has_password",
    });
  });

  it("refuses an old session, the rules' misses, and a mismatch, writing nothing", async () => {
    const dan = await danViaGoogle();
    expect(await setPasswordFromAccount(dan, { password: "short", confirm: "short" }, app)).toEqual(
      {
        ok: false,
        error: "too_short",
      },
    );
    // The blocklist (196).
    expect(
      await setPasswordFromAccount(dan, { password: "iloveyou1234", confirm: "iloveyou1234" }, app),
    ).toEqual({ ok: false, error: "common" });
    expect(await setPasswordFromAccount(dan, { password: NEW, confirm: "other" }, app)).toEqual({
      ok: false,
      error: "mismatch",
    });
    await t.db
      .updateTable("session")
      .set({ created_at: toDbDate(new Date(Date.now() - 11 * 60_000), t.dialect) })
      .execute();
    expect(await setPasswordFromAccount(dan, { password: NEW, confirm: NEW }, app)).toEqual({
      ok: false,
      error: "not_fresh",
    });
    expect(await hasPassword("dan@yahoo.com")).toBe(false);
    expect(await audit("user.password_set")).toEqual([]);
  });

  it("refuses an account a SCIM-enabled provider manages: no password, no social link", async () => {
    const dan = await danViaGoogle();
    await manage("dan@yahoo.com");
    expect(await setPasswordFromAccount(dan, { password: NEW, confirm: NEW }, app)).toEqual({
      ok: false,
      error: "managed",
    });
    expect(await hasPassword("dan@yahoo.com")).toBe(false);
    const methods = await signInMethods(dan, app);
    expect(methods?.managed).toBe(true);
    // LinkedIn is no option, and a link that got through to the end is refused.
    await addProvider("linkedin", "linkedin");
    expect((await signInMethods(dan, app))?.linkable).toEqual([]);
    const user = await t.db
      .selectFrom("user")
      .select("id")
      .where("email", "=", "dan@yahoo.com")
      .executeTakeFirst();
    expect(
      await linkProvider(
        kyselySignInMethodsRepository(t.db, t.dialect),
        user?.id ?? "",
        { id: "linkedin", name: "LinkedIn", preset: "linkedin" },
        "sub-dan-li",
        { ip: null, now: new Date() },
      ),
    ).toEqual({ ok: false, error: "managed" });
  });

  it("sets one password when two sets run at the same moment", async () => {
    const one = await danViaGoogle();
    const two = await danViaGoogle();
    const results = await Promise.all([
      setPasswordFromAccount(one, { password: NEW, confirm: NEW }, app),
      setPasswordFromAccount(two, { password: `${NEW}!`, confirm: `${NEW}!` }, app),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toMatchObject([{ error: "has_password" }]);
    expect(await audit("user.password_set")).toHaveLength(1);
  });

  it("counts only a live row of a provider with SCIM on as managed", async () => {
    const dan = await danViaGoogle();
    await manage("dan@yahoo.com");
    expect((await signInMethods(dan, app))?.managed).toBe(true);
    // A tombstone (the provider deleted the user at SCIM) manages nothing.
    await t.db.updateTable("scim_users").set({ user_name: null }).execute();
    expect((await signInMethods(dan, app))?.managed).toBe(false);
    // Nor a provider whose SCIM root turned off.
    await t.db.updateTable("scim_users").set({ user_name: "dan@yahoo.com" }).execute();
    await t.db.updateTable("identity_providers").set({ scim_enabled_at: null }).execute();
    expect((await signInMethods(dan, app))?.managed).toBe(false);
  });

  it("lets only an account whose every link is social set a first password (owner, 2026-11-30)", async () => {
    // Carol signs in through her company (no SCIM): a company provider's link, no password.
    await addProvider("acme", "okta");
    await createTestUser(app, { email: "carol@acme.com", password: PASSWORD });
    const carol = await signedIn("carol@acme.com");
    const user = await t.db
      .selectFrom("user")
      .select("id")
      .where("email", "=", "carol@acme.com")
      .executeTakeFirst();
    const repo = kyselySignInMethodsRepository(t.db, t.dialect);
    await repo.linkAccount(user?.id ?? "", "acme", "sub-carol", new Date());
    await t.db
      .updateTable("account")
      .set({ password: null })
      .where("provider_id", "=", "credential")
      .where("user_id", "=", user?.id ?? "")
      .execute();
    expect(await setPasswordFromAccount(carol, { password: NEW, confirm: NEW }, app)).toEqual({
      ok: false,
      error: "company",
    });
    expect((await signInMethods(carol, app))?.socialOnly).toBe(false);
    // With Google linked too, still the company's.
    await repo.linkAccount(user?.id ?? "", "google", "sub-carol-g", new Date());
    expect(await setPasswordFromAccount(carol, { password: NEW, confirm: NEW }, app)).toEqual({
      ok: false,
      error: "company",
    });
    expect(await hasPassword("carol@acme.com")).toBe(false);
    // Root deletes the company provider: its link stays, and still counts (witness, 192).
    await t.db.deleteFrom("identity_providers").where("id", "=", "acme").execute();
    expect((await signInMethods(carol, app))?.socialOnly).toBe(false);
    expect(await setPasswordFromAccount(carol, { password: NEW, confirm: NEW }, app)).toEqual({
      ok: false,
      error: "company",
    });
    expect(await hasPassword("carol@acme.com")).toBe(false);
    // Dan, Google only, may.
    const dan = await danViaGoogle();
    expect((await signInMethods(dan, app))?.socialOnly).toBe(true);
    expect(await setPasswordFromAccount(dan, { password: NEW, confirm: NEW }, app)).toEqual({
      ok: true,
    });
  });

  it("emails the account when a password is set (189)", async () => {
    vi.stubEnv("AUTH_SECRET", AUTH_SECRET);
    try {
      await saveMailSetup(
        { repo: kyselySettingsRepository(t.db, t.dialect) },
        { user: root, ip: null },
        {
          transport: "resend",
          fromAddress: "marketplace@acme.com",
          replyTo: "it-help@acme.com",
          contact: "it-help@acme.com",
          secret: "re_test_key",
        },
        { authSecret: AUTH_SECRET, allowedHosts: new Set() },
      );
      const dan = await danViaGoogle();
      await setPasswordFromAccount(dan, { password: NEW, confirm: NEW }, app);
      const rows = await t.db.selectFrom("mail_outbox").select("template").execute();
      expect(rows.map((r) => r.template)).toContain("password_set");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
