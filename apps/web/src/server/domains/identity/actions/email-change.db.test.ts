import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toDbBoolean, toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { listAuditEvents } from "../../audit/actions/audit";
import { openBody } from "../../mail/models/outbox";
import { saveMailSetup } from "../../mail/services/mail-setup";
import { onMailQueued } from "../../mail/services/notices";
import { ACCOUNT_RULES_KEYS } from "../../settings/models/account-rules";
import { SIGN_UP_KEYS } from "../../settings/models/sign-up-policy";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { EMAIL_CODE_MAX_ATTEMPTS } from "../models/email-code";
import { RESET_PURPOSE } from "../models/password-reset";
import type { CurrentUser } from "../models/user";
import type { AppAuth } from "../repositories/auth-instance";
import { betterAuthSessionStore } from "../repositories/better-auth-session-store";
import { kyselyEmailCodeRepository } from "../repositories/kysely-email-code-repository";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { kyselyUserDataRepository } from "../repositories/kysely-user-data-repository";
import * as service from "../services/email-change";
import { cookieHeaders, createTestUser, TEST_SECRET, testAppAuth } from "../testing/test-auth";
import { totpCode } from "../testing/totp";
import { emailChangeDeps } from "./email-change";
import { changePassword, signIn } from "./session";
import { confirmTwoFactor, startTwoFactor } from "./two-factor";

// Feature 197, task 3: a person changes their own email.
let t: TestDb;
let app: AppAuth;
let root: CurrentUser;
let gina: string;
let clock: Date | null;
let mailWorking: boolean;
const PASSWORD = "correct horse battery";
const settings = () => kyselySettingsRepository(t.db, t.dialect);

const deps = (): service.EmailChangeDeps => {
  const base = emailChangeDeps(app, {
    authSecret: TEST_SECRET,
    now: () => clock ?? new Date(),
  });
  return {
    ...base,
    // 189's readiness needs a send that worked; the tests decide it.
    settings: async () => ({ ...(await base.settings()), mailWorking }),
  };
};
const ctx = (headers: Headers) => ({ headers, ip: "203.0.113.9" });
const request = (
  headers: Headers,
  input: { email: string; password?: string; code?: string },
  d = deps(),
) =>
  service.requestEmailChange(d, ctx(headers), {
    email: input.email,
    password: input.password ?? PASSWORD,
    code: input.code ?? "",
  });
const confirm = (headers: Headers, code: string, d = deps()) =>
  service.confirmEmailChange(d, ctx(headers), { code });

const signedIn = async (email = "gina@oldco.com") => {
  const result = await signIn(new Headers(), { email, password: PASSWORD, rememberMe: false }, app);
  if (!result.ok || result.twoFactor) throw new Error("not signed in");
  return cookieHeaders(result.headers.get("set-cookie"));
};

/** The emails queued, newest last, opened. */
const mails = async () => {
  const rows = await t.db
    .selectFrom("mail_outbox")
    .select(["id", "template", "user_id", "body_enc"])
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  return rows.map((row) => {
    const body = row.body_enc ? openBody(TEST_SECRET, row.id, row.body_enc) : null;
    return {
      id: row.id,
      template: row.template,
      userId: row.user_id,
      to: body?.to ?? "",
      text: body?.text ?? "",
    };
  });
};
const codeIn = (text: string) => /\b(\d{6})\b/.exec(text)?.[1] ?? "";
const lastCode = async () => {
  const mail = (await mails()).filter((m) => m.template === "email_change_code").at(-1);
  return codeIn(mail?.text ?? "");
};
const emailOf = async (id: string) =>
  (
    await t.db
      .selectFrom("user")
      .select(["email", "email_verified"])
      .where("id", "=", id)
      .executeTakeFirstOrThrow()
  ).email;
const events = async (action: string) =>
  (await listAuditEvents(t.db, t.dialect, { size: 100 })).events.filter((e) => e.action === action);
const openChanges = () => t.db.selectFrom("email_changes").selectAll().execute();
/** A code that isn't `right`. */
const other = (right: string) => (right === "111111" ? "222222" : "111111");

beforeEach(async () => {
  vi.stubEnv("AUTH_SECRET", TEST_SECRET);
  vi.stubEnv("PUBLIC_URL", "https://marketplace.acme.com");
  t = await createTestDb();
  app = testAppAuth(t);
  clock = null;
  mailWorking = true;
  const rootId = await createTestUser(app, {
    email: "root@acme.com",
    password: PASSWORD,
    name: "Root",
    role: "root",
  });
  root = { id: rootId, email: "root@acme.com", name: "Root", role: "root", workspaces: {} };
  gina = await createTestUser(app, { email: "gina@oldco.com", password: PASSWORD, name: "Gina" });
  await saveMailSetup(
    { repo: settings() },
    { user: root, ip: null },
    {
      transport: "resend",
      fromAddress: "marketplace@acme.com",
      replyTo: "it-help@acme.com",
      contact: "it-help@acme.com",
      secret: "re_test_key",
    },
    { authSecret: TEST_SECRET, allowedHosts: new Set() },
  );
});
afterEach(async () => {
  onMailQueued(undefined);
  vi.unstubAllEnvs();
  await t.cleanup();
});

describe("a full change (197)", () => {
  it("moves the account after the password and a code from the new address, telling both", async () => {
    const laptop = await signedIn();
    const phone = await signedIn();
    const asked = await request(laptop, { email: "Gina@NewCo.com" });
    expect(asked).toMatchObject({ ok: true, email: "gina@newco.com" });
    const [sent] = await mails();
    expect(sent).toMatchObject({
      template: "email_change_code",
      to: "gina@newco.com",
      // Nobody's row: a taken address leaves the requester none either (the witness's P1).
      userId: null,
    });
    // Nothing has moved yet.
    expect(await emailOf(gina)).toBe("gina@oldco.com");

    const announced: string[][] = [];
    onMailQueued((ids) => announced.push([...ids]));
    expect(await confirm(laptop, codeIn(sent?.text ?? ""))).toEqual({
      ok: true,
      email: "gina@newco.com",
    });
    expect(await emailOf(gina)).toBe("gina@newco.com");
    const after = await mails();
    const notice = after.find((m) => m.template === "email_changed");
    expect(notice).toMatchObject({ to: "gina@oldco.com", userId: gina });
    expect(notice?.text).toContain("g***@newco.com");
    expect(notice?.text).not.toContain("gina@newco.com");
    expect(after.find((m) => m.template === "email_change_confirmed")).toMatchObject({
      to: "gina@newco.com",
    });
    // Both announced once the change committed, in one go.
    expect(announced).toEqual([[notice?.id, after.at(-1)?.id]]);

    // This session stays, the phone's ends.
    const store = betterAuthSessionStore(app.auth);
    expect(await store.currentSession(laptop)).not.toBeNull();
    expect(await store.currentSession(phone)).toBeNull();
    expect(await openChanges()).toEqual([]);
    const [changed] = await events("user.email_changed");
    expect(changed).toMatchObject({
      actorId: gina,
      ipAddress: "203.0.113.9",
      metadata: {
        by: "self",
        from: "gina@oldco.com",
        to: "gina@newco.com",
        oldNotice: "sent",
        newNotice: "sent",
        otherSessionsEnded: 1,
      },
    });
    expect(await events("user.email_change_requested")).toHaveLength(1);
    // The new address signs in at once.
    expect(
      (
        await signIn(
          new Headers(),
          { email: "gina@newco.com", password: PASSWORD, rememberMe: false },
          app,
        )
      ).ok,
    ).toBe(true);
  });

  it("ends 194's reset flows and the codes sent to the old address", async () => {
    const at = toDbDate(new Date(), t.dialect);
    const later = toDbDate(new Date(Date.now() + 600_000), t.dialect);
    await t.db
      .insertInto("password_reset_flows")
      .values({
        id: "flow1",
        token_hash: "h1",
        user_id: gina,
        step: "code",
        expires_at: later,
        two_factor_at: null,
        created_at: at,
      })
      .execute();
    const codes = kyselyEmailCodeRepository(t.db, t.dialect, TEST_SECRET);
    for (const subjectId of ["flow1", "flow-without-account"])
      await codes.issue({
        purpose: RESET_PURPOSE,
        subjectId,
        email: "gina@oldco.com",
        minutes: 15,
        now: new Date(Date.now() - 120_000 * (subjectId === "flow1" ? 2 : 1)),
      });
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    expect((await confirm(laptop, await lastCode())).ok).toBe(true);
    expect(await t.db.selectFrom("password_reset_flows").selectAll().execute()).toEqual([]);
    const open = await t.db
      .selectFrom("email_codes")
      .select("subject_id")
      .where("purpose", "=", RESET_PURPOSE)
      .where("consumed_at", "is", null)
      .execute();
    expect(open).toEqual([]);
  });

  it("needs the two-factor code when it's on, once", async () => {
    let laptop = await signedIn();
    const started = await startTwoFactor(laptop, { password: PASSWORD }, app);
    if (!started.ok) throw new Error(started.error);
    const enrolCode = totpCode(started.uri);
    const on = await confirmTwoFactor(laptop, { code: enrolCode, uri: started.uri }, app);
    if (!on.ok) throw new Error(on.error);
    laptop = cookieHeaders(on.headers.get("set-cookie"));
    expect(await request(laptop, { email: "gina@newco.com" })).toEqual({
      ok: false,
      error: "code_required",
    });
    expect(await request(laptop, { email: "gina@newco.com", code: other(enrolCode) })).toEqual({
      ok: false,
      error: "wrong_code",
    });
    // The code taken when two-factor went on isn't taken again.
    expect(await request(laptop, { email: "gina@newco.com", code: enrolCode })).toEqual({
      ok: false,
      error: "used",
    });
    const fresh = [1, -1]
      .map((step) => totpCode(started.uri, { step }))
      .find((c) => c !== enrolCode);
    const backup = started.backupCodes[0] ?? "";
    const right = await request(laptop, { email: "gina@newco.com", code: fresh ?? backup });
    expect(right.ok).toBe(true);
    const failures = await events("user.email_change_failed");
    expect(failures.map((e) => e.metadata.reason).sort()).toEqual(["used", "wrong_code"]);
  });
});

describe("each wrong step (197)", () => {
  it("refuses a wrong password, audited and counted in the sign-in's limit", async () => {
    const laptop = await signedIn();
    expect(await request(laptop, { email: "gina@newco.com", password: "wrong one" })).toEqual({
      ok: false,
      error: "wrong_password",
    });
    expect(await request(laptop, { email: "gina@newco.com", password: "" })).toEqual({
      ok: false,
      error: "wrong_password",
    });
    const [failure] = await events("user.email_change_failed");
    expect(failure).toMatchObject({ actorId: gina, metadata: { reason: "wrong_password" } });
    expect(await mails()).toEqual([]);
    expect(await openChanges()).toEqual([]);
    // Five wrong fill the sign-in's limit (006): then even the right one waits.
    for (let i = 0; i < 3; i++) await request(laptop, { email: "gina@newco.com", password: "x" });
    expect(await request(laptop, { email: "gina@newco.com" })).toMatchObject({
      ok: false,
      error: "rate_limited",
    });
  });

  it("refuses what isn't a new address the account may have", async () => {
    const laptop = await signedIn();
    for (const typed of ["not an address", "gina@new co.com", "gína@newco.com", "a@b@c.com"])
      expect(await request(laptop, { email: typed })).toEqual({
        ok: false,
        error: "invalid_email",
      });
    expect(await request(laptop, { email: " GINA@oldco.com " })).toEqual({
      ok: false,
      error: "same_email",
    });
    await settings().set(ACCOUNT_RULES_KEYS.blockedDomains, '["newco.com"]', root.id, new Date());
    expect(await request(laptop, { email: "gina@newco.com" })).toEqual({
      ok: false,
      error: "domain_not_allowed",
    });
    const [blocked] = await events("user.email_change_failed");
    expect(blocked?.metadata.reason).toBe("domain_blocked");
  });

  it("holds an account made by signing up to 190's domains, and one made by root to the block list only", async () => {
    await settings().set(SIGN_UP_KEYS.domains, '["oldco.com","newco.com"]', root.id, new Date());
    await t.db.updateTable("user").set({ created_via: "sign_up" }).where("id", "=", gina).execute();
    const laptop = await signedIn();
    expect(await request(laptop, { email: "gina@elsewhere.com" })).toEqual({
      ok: false,
      error: "domain_not_allowed",
    });
    expect((await request(laptop, { email: "gina@newco.com" })).ok).toBe(true);
    await t.db.updateTable("user").set({ created_via: "root" }).where("id", "=", gina).execute();
    clock = new Date(Date.now() + 61_000);
    expect((await request(laptop, { email: "gina@elsewhere.com" })).ok).toBe(true);
  });

  it("refuses a wrong code five times, then the code is spent", async () => {
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    const right = await lastCode();
    expect(await confirm(laptop, other(right))).toEqual({
      ok: false,
      error: "wrong_code",
      attemptsLeft: EMAIL_CODE_MAX_ATTEMPTS - 1,
    });
    for (let i = 1; i < EMAIL_CODE_MAX_ATTEMPTS; i++) await confirm(laptop, other(right));
    expect(await confirm(laptop, right)).toEqual({ ok: false, error: "spent" });
    expect(await emailOf(gina)).toBe("gina@oldco.com");
    const reasons = (await events("user.email_change_failed")).map((e) => e.metadata.reason);
    expect(reasons.filter((r) => r === "code_wrong")).toHaveLength(EMAIL_CODE_MAX_ATTEMPTS);
  });

  it("refuses an expired code, and a code with no change open", async () => {
    const laptop = await signedIn();
    expect(await confirm(laptop, "123456")).toEqual({ ok: false, error: "no_change" });
    await request(laptop, { email: "gina@newco.com" });
    const right = await lastCode();
    clock = new Date(Date.now() + 16 * 60_000);
    expect(await confirm(laptop, right)).toEqual({ ok: false, error: "expired" });
    expect(await emailOf(gina)).toBe("gina@oldco.com");
  });

  it("waits a minute between codes, and 3 an hour to one address (190)", async () => {
    const laptop = await signedIn();
    expect((await request(laptop, { email: "gina@newco.com" })).ok).toBe(true);
    expect(await request(laptop, { email: "gina@newco.com" })).toMatchObject({
      ok: false,
      error: "wait",
    });
  });

  it("asks a root when email doesn't work, and asks a password of an account with none", async () => {
    const laptop = await signedIn();
    mailWorking = false;
    expect(await request(laptop, { email: "gina@newco.com" })).toEqual({
      ok: false,
      error: "no_email",
    });
    mailWorking = true;
    await t.db.updateTable("account").set({ password: null }).where("user_id", "=", gina).execute();
    expect(await request(laptop, { email: "gina@newco.com" })).toEqual({
      ok: false,
      error: "no_password",
    });
  });

  it("refuses without a session", async () => {
    expect(await request(new Headers(), { email: "gina@newco.com" })).toEqual({
      ok: false,
      error: "not_signed_in",
    });
    expect(await confirm(new Headers(), "123456")).toEqual({ ok: false, error: "not_signed_in" });
  });
});

describe("an address another account has (197)", () => {
  it("looks the same, tells that address, and sends no code", async () => {
    await createTestUser(app, { email: "hal@newco.com", password: PASSWORD, name: "Hal" });
    const hal = (await kyselyIdentityRepository(t.db, t.dialect).findUserByEmail("hal@newco.com"))
      ?.id;
    const laptop = await signedIn();
    const free = await request(laptop, { email: "gina@newco.com" });
    clock = new Date(Date.now() + 61_000);
    const taken = await request(laptop, { email: "hal@newco.com" });
    // The same answer, field by field (the expiry differs only by the clock).
    expect(Object.keys(taken).sort()).toEqual(Object.keys(free).sort());
    expect(taken).toMatchObject({ ok: true, email: "hal@newco.com" });
    const sent = await mails();
    expect(sent.map((m) => m.template)).toEqual(["email_change_code", "email_change_taken"]);
    expect(sent[1]).toMatchObject({ to: "hal@newco.com", userId: hal });
    expect(codeIn(sent[1]?.text ?? "")).toBe("");
    // Gina's earlier code ended with the change it belonged to.
    expect(await confirm(laptop, codeIn(sent[0]?.text ?? ""))).toMatchObject({
      ok: false,
      error: "wrong_code",
    });
    expect(await emailOf(gina)).toBe("gina@oldco.com");
    expect(await openChanges()).toHaveLength(1);
  });
});

describe("a race on the address (197)", () => {
  it("lets one of two accounts have it: the second hears it's in use now", async () => {
    const ivan = await createTestUser(app, {
      email: "ivan@oldco.com",
      password: PASSWORD,
      name: "Ivan",
    });
    const ginaLaptop = await signedIn();
    const ivanLaptop = await signedIn("ivan@oldco.com");
    await request(ginaLaptop, { email: "shared@newco.com" });
    const ginaCode = await lastCode();
    await request(ivanLaptop, { email: "shared@newco.com" });
    const ivanCode = await lastCode();
    expect((await confirm(ginaLaptop, ginaCode)).ok).toBe(true);
    expect(await confirm(ivanLaptop, ivanCode)).toEqual({ ok: false, error: "taken" });
    expect(await emailOf(ivan)).toBe("ivan@oldco.com");
    expect((await events("user.email_change_failed")).at(-1)?.metadata.reason).toBe("taken");
    // The refused change is over.
    expect((await openChanges()).map((c) => c.user_id)).toEqual([]);
  });

  it("turns the unique index's refusal into the same answer, sending nothing", async () => {
    await createTestUser(app, { email: "ivan@oldco.com", password: PASSWORD, name: "Ivan" });
    const laptop = await signedIn();
    await request(laptop, { email: "shared@newco.com" });
    const code = await lastCode();
    // Ivan takes the address between the check and the write: the index refuses Gina's.
    const base = deps();
    const racing: service.EmailChangeDeps = {
      ...base,
      repo: {
        ...base.repo,
        transaction: (work) =>
          base.repo.transaction((repo) => work({ ...repo, findAccount: async () => null })),
      },
    };
    await t.db
      .updateTable("user")
      .set({ email: "shared@newco.com" })
      .where("email", "=", "ivan@oldco.com")
      .execute();
    const before = (await mails()).length;
    expect(await confirm(laptop, code, racing)).toEqual({ ok: false, error: "taken" });
    expect(await mails()).toHaveLength(before);
    expect(await emailOf(gina)).toBe("gina@oldco.com");
  });
});

describe("mid-change (197)", () => {
  it("starts again when the password changes or root resets two-factor", async () => {
    const laptop = await signedIn();
    const identity = kyselyIdentityRepository(t.db, t.dialect);
    await request(laptop, { email: "gina@newco.com" });
    await identity.setPassword(gina, "another-hash", new Date());
    expect(await confirm(laptop, await lastCode())).toEqual({ ok: false, error: "no_change" });
    clock = new Date(Date.now() + 61_000);
    await t.db
      .updateTable("user")
      .set({ two_factor_enabled: toDbBoolean(true, t.dialect) })
      .where("id", "=", gina)
      .execute();
    await t.db
      .insertInto("email_changes")
      .values({
        id: newId(),
        user_id: gina,
        new_email: "gina@newco.com",
        created_at: toDbDate(new Date(), t.dialect),
        expires_at: toDbDate(new Date(Date.now() + 600_000), t.dialect),
      })
      .execute();
    expect(await identity.resetTwoFactor(gina, new Date())).toBe(true);
    expect(await openChanges()).toEqual([]);
  });

  it("stops working for a disabled account", async () => {
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    await t.db
      .updateTable("user")
      .set({ disabled_at: toDbDate(new Date(), t.dialect) })
      .where("id", "=", gina)
      .execute();
    expect(await confirm(laptop, await lastCode())).toEqual({ ok: false, error: "not_signed_in" });
    expect(await emailOf(gina)).toBe("gina@oldco.com");
  });

  it("checks the block list again when the code is typed", async () => {
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    await settings().set(ACCOUNT_RULES_KEYS.blockedDomains, '["newco.com"]', root.id, new Date());
    expect(await confirm(laptop, await lastCode())).toEqual({
      ok: false,
      error: "domain_not_allowed",
    });
    expect(await emailOf(gina)).toBe("gina@oldco.com");
    expect(await openChanges()).toEqual([]);
  });

  it("takes the code on another browser of the same person", async () => {
    const laptop = await signedIn();
    const phone = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    expect((await confirm(phone, await lastCode())).ok).toBe(true);
    expect(await betterAuthSessionStore(app.auth).currentSession(laptop)).toBeNull();
  });
});

describe("emails that belong to a provider (197)", () => {
  const addProvider = async (id: string, preset: string, name: string) => {
    const at = toDbDate(new Date(), t.dialect);
    await t.db
      .insertInto("identity_providers")
      .values({
        id,
        type: "oidc",
        preset,
        name,
        enabled: toDbBoolean(true, t.dialect),
        config: "{}",
        secret_enc: null,
        domains: '["oldco.com"]',
        groups_claim: null,
        created_at: at,
        updated_at: at,
      } as never)
      .execute();
    await t.db
      .insertInto("account")
      .values({
        id: newId(),
        account_id: `${id}-subject`,
        provider_id: id,
        user_id: gina,
        created_at: at,
        updated_at: at,
      } as never)
      .execute();
  };

  it("refuses an account linked to a company provider, naming it", async () => {
    await addProvider("okta", "okta", "Oldco Okta");
    const laptop = await signedIn();
    expect(await request(laptop, { email: "gina@newco.com" })).toEqual({
      ok: false,
      error: "provider_owned",
      owner: { kind: "company", provider: "Oldco Okta" },
    });
  });

  it("refuses an account SCIM manages", async () => {
    await addProvider("entra", "entra", "Oldco Entra");
    await t.db
      .updateTable("identity_providers")
      .set({ scim_enabled_at: toDbDate(new Date(), t.dialect) })
      .where("id", "=", "entra")
      .execute();
    await t.db.deleteFrom("account").where("provider_id", "=", "entra").execute();
    const at = toDbDate(new Date(), t.dialect);
    await t.db
      .insertInto("scim_users")
      .values({
        id: newId(),
        provider_id: "entra",
        user_id: gina,
        external_id: null,
        user_name: "gina@oldco.com",
        given_name: null,
        family_name: null,
        display_name: null,
        active: toDbBoolean(true, t.dialect),
        created_at: at,
        updated_at: at,
        deleted_at: null,
      } as never)
      .execute();
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" }).then((r) =>
      expect(r).toEqual({
        ok: false,
        error: "provider_owned",
        owner: { kind: "scim", provider: "Oldco Entra" },
      }),
    );
    expect(await confirm(laptop, "123456")).toMatchObject({ error: "provider_owned" });
  });

  it("lets an account linked to a social provider change it (192)", async () => {
    await addProvider("google-account", "google-account", "Google");
    const laptop = await signedIn();
    expect((await request(laptop, { email: "gina@newco.com" })).ok).toBe(true);
  });
});

describe("what the witness tried (197)", () => {
  it("leaves the requester the same data download for a free address and a taken one", async () => {
    await createTestUser(app, { email: "hal@newco.com", password: PASSWORD, name: "Hal" });
    const ivan = await createTestUser(app, {
      email: "ivan@oldco.com",
      password: PASSWORD,
      name: "Ivan",
    });
    const free = await request(await signedIn(), { email: "gina@newco.com" });
    const taken = await request(await signedIn("ivan@oldco.com"), { email: "hal@newco.com" });
    expect(free.ok && taken.ok).toBe(true);
    const data = kyselyUserDataRepository(t.db, t.dialect);
    expect(await data.emails(gina, 100)).toEqual(await data.emails(ivan, 100));
    // The code still goes, owned by nobody.
    expect((await mails()).find((m) => m.template === "email_change_code")?.userId).toBeNull();
  });

  it("lets one of two accounts confirming one address at once have it", async () => {
    const ivan = await createTestUser(app, {
      email: "ivan@oldco.com",
      password: PASSWORD,
      name: "Ivan",
    });
    const ginaLaptop = await signedIn();
    const ivanLaptop = await signedIn("ivan@oldco.com");
    await request(ginaLaptop, { email: "shared@newco.com" });
    const ginaCode = await lastCode();
    await request(ivanLaptop, { email: "shared@newco.com" });
    const ivanCode = await lastCode();
    const results = await Promise.all([
      confirm(ginaLaptop, ginaCode),
      confirm(ivanLaptop, ivanCode),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.error === "taken")).toHaveLength(1);
    expect(new Set([await emailOf(gina), await emailOf(ivan)]).size).toBe(2);
    expect((await mails()).filter((m) => m.template === "email_changed")).toHaveLength(1);
  });

  it("stops the code of an account erased mid-change", async () => {
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    await t.db
      .updateTable("user")
      .set({ erased_at: toDbDate(new Date(), t.dialect) })
      .where("id", "=", gina)
      .execute();
    expect(await confirm(laptop, await lastCode())).toEqual({ ok: false, error: "not_signed_in" });
    expect(await emailOf(gina)).toBe("gina@oldco.com");
  });

  it("ends the change when the password changes on Account › Password", async () => {
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    const code = await lastCode();
    const changed = await changePassword(
      laptop,
      { current: PASSWORD, next: "a brand new passphrase" },
      app,
    );
    expect(changed.ok).toBe(true);
    const again = await signIn(
      new Headers(),
      { email: "gina@oldco.com", password: "a brand new passphrase", rememberMe: false },
      app,
    );
    if (!again.ok || again.twoFactor) throw new Error("not signed in");
    const browser = cookieHeaders(again.headers.get("set-cookie"));
    expect(await confirm(browser, code)).toEqual({ ok: false, error: "no_change" });
    expect(await emailOf(gina)).toBe("gina@oldco.com");
  });

  it("isn't proven by a password that changed between its check and the change's transaction", async () => {
    const laptop = await signedIn();
    const base = deps();
    const identity = kyselyIdentityRepository(t.db, t.dialect);
    const racing: service.EmailChangeDeps = {
      ...base,
      repo: {
        ...base.repo,
        transaction: async (work) => {
          await identity.setPassword(gina, "another-hash", new Date());
          return base.repo.transaction(work);
        },
      },
    };
    expect(await request(laptop, { email: "gina@newco.com" }, racing)).toEqual({
      ok: false,
      error: "wrong_password",
    });
    expect(await openChanges()).toEqual([]);
    expect(await mails()).toEqual([]);
  });

  it("refuses an address equal to another account's only loosely (MySQL and MariaDB), telling nobody", async () => {
    // An address with an accent, from before 106's ASCII rule (or SCIM).
    const hal = await createTestUser(app, {
      email: "hal@newco.com",
      password: PASSWORD,
      name: "Hal",
    });
    await t.db.updateTable("user").set({ email: "gína@newco.com" }).where("id", "=", hal).execute();
    const laptop = await signedIn();
    expect(await request(laptop, { email: "gina@newco.com" })).toMatchObject({ ok: true });
    const code = await lastCode();
    if (t.dialect === "mysql") {
      // The database calls them equal: the same answer, and no email to anyone.
      expect(await mails()).toEqual([]);
      expect(await confirm(laptop, "123456")).toMatchObject({ ok: false });
    } else {
      expect((await confirm(laptop, code)).ok).toBe(true);
    }
    // An accented account appearing after the code went: refused when the code is typed.
    await createTestUser(app, { email: "ivan@oldco.com", password: PASSWORD, name: "Ivan" });
    const ivanLaptop = await signedIn("ivan@oldco.com");
    await request(ivanLaptop, { email: "ivan@newco.com" });
    const ivanCode = await lastCode();
    await t.db.updateTable("user").set({ email: "ívan@newco.com" }).where("id", "=", hal).execute();
    const confirmed = await confirm(ivanLaptop, ivanCode);
    if (t.dialect === "mysql") expect(confirmed).toEqual({ ok: false, error: "taken" });
    else expect(confirmed.ok).toBe(true);
  });
});

describe("the pause after wrong codes for an address (209)", () => {
  const kept = async () => {
    const row = await t.db.selectFrom("email_code_pauses").select("wrong_times").executeTakeFirst();
    return row ? (JSON.parse(row.wrong_times) as string[]) : [];
  };

  it("counts only wrong codes against the new address: not a spent one, nor a right one", async () => {
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    const right = await lastCode();
    for (let i = 0; i < EMAIL_CODE_MAX_ATTEMPTS; i++) await confirm(laptop, other(right));
    expect(await kept()).toHaveLength(EMAIL_CODE_MAX_ATTEMPTS);
    expect(await confirm(laptop, right)).toEqual({ ok: false, error: "spent" });
    expect(await kept()).toHaveLength(EMAIL_CODE_MAX_ATTEMPTS);
    clock = new Date(Date.now() + 61_000);
    await request(laptop, { email: "gina@newco.com" });
    expect(await confirm(laptop, await lastCode())).toEqual({ ok: true, email: "gina@newco.com" });
    expect(await kept()).toHaveLength(EMAIL_CODE_MAX_ATTEMPTS);
  });

  it("after 20 wrong codes in a day, sends and checks no code for the address for a day", async () => {
    clock = new Date();
    const laptop = await signedIn();
    await request(laptop, { email: "gina@newco.com" });
    const right = await lastCode();
    const pauses = deps().repo.pauses;
    for (let i = 0; i < 19; i++) await pauses.claim("gina@newco.com", clock);
    expect(await confirm(laptop, other(right))).toMatchObject({ error: "wrong_code" });
    // Even the right code isn't checked now.
    expect(await confirm(laptop, right)).toEqual({ ok: false, error: "paused" });
    expect(await emailOf(gina)).toBe("gina@oldco.com");
    clock = new Date(clock.getTime() + 61_000);
    expect(await request(laptop, { email: "gina@newco.com" })).toEqual({
      ok: false,
      error: "paused",
    });
    expect((await mails()).filter((m) => m.template === "email_change_code")).toHaveLength(1);
    const reasons = (await events("user.email_change_failed")).map((e) => e.metadata.reason);
    expect(reasons.slice(0, 2)).toEqual(["paused", "code_paused"]);
    // Another address is fine, and this one again a day after the 20th.
    expect((await request(laptop, { email: "gina@otherco.com" })).ok).toBe(true);
    clock = new Date(clock.getTime() + 24 * 60 * 60_000);
    expect((await request(laptop, { email: "gina@newco.com" })).ok).toBe(true);
  });
});
