import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toDbBoolean, toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { listAuditEvents } from "../../audit/actions/audit";
import { MAIL_KEYS } from "../../mail/models/mail-settings";
import { openBody } from "../../mail/models/outbox";
import { mailReadiness } from "../../mail/services/mail-admin";
import { saveMailSetup } from "../../mail/services/mail-setup";
import { queueMail } from "../../mail/services/outbox";
import { ACCOUNT_RULES_KEYS } from "../../settings/models/account-rules";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { readAccountRules } from "../../settings/services/account-rules";
import {
  CannotModifySelfError,
  EmailChangeReasonError,
  EmailDomainBlockedError,
  EmailManagedByProviderError,
  EmailTakenError,
  ForbiddenError,
  InvalidEmailError,
  SameEmailError,
  UserErasedError,
} from "../exceptions/errors";
import { EMAIL_CHANGE_PURPOSE } from "../models/email-change";
import { emailHmac } from "../models/email-code";
import { RESET_PURPOSE } from "../models/password-reset";
import type { CurrentUser } from "../models/user";
import { argon2PasswordHasher } from "../repositories/argon2-password-hasher";
import type { AppAuth } from "../repositories/auth-instance";
import { betterAuthSessionStore } from "../repositories/better-auth-session-store";
import { kyselyEmailChangeRepository } from "../repositories/kysely-email-change-repository";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import * as service from "../services/user-admin";
import { seedErasedUser } from "../testing/erased-user";
import { cookieHeaders, createTestUser, TEST_SECRET, testAppAuth } from "../testing/test-auth";
import { signIn } from "./session";
import { adminChangeUserEmail } from "./user-admin";

// Feature 197, task 4: root changes someone's email.
let t: TestDb;
let app: AppAuth;
let root: CurrentUser;
let ivan: string;
const PASSWORD = "correct horse battery";
const REASON = "Ivan left the old domain; ticket 4411";
const settings = () => kyselySettingsRepository(t.db, t.dialect);
const actor = () => ({ user: root, ip: "203.0.113.7" });
/** 189's readiness needs a send that worked; the tests decide it, but one reads the real one. */
let mailWorking: () => Promise<boolean>;
const deps = (emailChanges = kyselyEmailChangeRepository(t.db, t.dialect, TEST_SECRET)) => ({
  repo: kyselyIdentityRepository(t.db, t.dialect),
  hasher: argon2PasswordHasher,
  accountRules: () => readAccountRules(settings()),
  emailChanges,
  mailWorking: () => mailWorking(),
});
const change = (input: { email: string; reason?: string }, userId = ivan, d = deps()) =>
  service.changeUserEmail(d, actor(), userId, {
    email: input.email,
    reason: input.reason ?? REASON,
  });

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
      template: row.template,
      userId: row.user_id,
      to: body?.to ?? "",
      text: body?.text ?? "",
    };
  });
};
const emailOf = async (id: string) =>
  (await t.db.selectFrom("user").select("email").where("id", "=", id).executeTakeFirstOrThrow())
    .email;
const changedEvents = async () =>
  (await listAuditEvents(t.db, t.dialect, { size: 100 })).events.filter(
    (e) => e.action === "user.email_changed",
  );
const setUpMail = () =>
  saveMailSetup(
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

beforeEach(async () => {
  vi.stubEnv("AUTH_SECRET", TEST_SECRET);
  vi.stubEnv("PUBLIC_URL", "https://marketplace.acme.com");
  t = await createTestDb();
  app = testAppAuth(t);
  const rootId = await createTestUser(app, {
    email: "root@acme.com",
    password: PASSWORD,
    name: "Root",
    role: "root",
  });
  root = { id: rootId, email: "root@acme.com", name: "Root", role: "root", workspaces: {} };
  ivan = await createTestUser(app, { email: "ivan@oldco.com", password: PASSWORD, name: "Ivan" });
  mailWorking = async () => false;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await t.cleanup();
});

describe("root's Change email (197)", () => {
  it("changes it with a reason, tells both addresses that a root did, and keeps the sessions", async () => {
    await setUpMail();
    mailWorking = async () => true;
    const signedIn = await signIn(
      new Headers(),
      { email: "ivan@oldco.com", password: PASSWORD, rememberMe: false },
      app,
    );
    if (!signedIn.ok) throw new Error("not signed in");
    const browser = cookieHeaders(signedIn.headers.get("set-cookie"));
    // An open change of his own, and a reset flow, both end.
    const at = toDbDate(new Date(), t.dialect);
    const later = toDbDate(new Date(Date.now() + 600_000), t.dialect);
    await t.db
      .insertInto("email_changes")
      .values({
        id: newId(),
        user_id: ivan,
        new_email: "ivan@elsewhere.com",
        created_at: at,
        expires_at: later,
      })
      .execute();
    await t.db
      .insertInto("password_reset_flows")
      .values({
        id: "flow1",
        token_hash: "h1",
        user_id: ivan,
        step: "code",
        expires_at: later,
        two_factor_at: null,
        created_at: at,
      })
      .execute();

    expect(await change({ email: " Ivan@NewCo.com " })).toEqual({
      email: "ivan@newco.com",
      previous: "ivan@oldco.com",
      notified: true,
    });
    expect(await emailOf(ivan)).toBe("ivan@newco.com");
    const sent = await mails();
    expect(sent.map((m) => [m.template, m.to, m.userId])).toEqual([
      ["email_changed", "ivan@oldco.com", ivan],
      ["email_change_confirmed", "ivan@newco.com", ivan],
    ]);
    expect(sent[0]?.text).toContain("A root changed the email");
    expect(sent[0]?.text).toContain("i***@newco.com");
    expect(sent[1]?.text).toContain("A root made this address");
    const [event] = await changedEvents();
    expect(event).toMatchObject({
      actorId: root.id,
      ipAddress: "203.0.113.7",
      metadata: {
        by: "root",
        from: "ivan@oldco.com",
        to: "ivan@newco.com",
        reason: REASON,
        oldNotice: "sent",
        newNotice: "sent",
      },
    });
    expect(await betterAuthSessionStore(app.auth).currentSession(browser)).not.toBeNull();
    expect(await t.db.selectFrom("email_changes").selectAll().execute()).toEqual([]);
    expect(await t.db.selectFrom("password_reset_flows").selectAll().execute()).toEqual([]);
  });

  it("works without email, and the audit row says the emails couldn't go", async () => {
    expect((await change({ email: "ivan@newco.com" })).notified).toBe(false);
    expect(await emailOf(ivan)).toBe("ivan@newco.com");
    expect(await mails()).toEqual([]);
    expect((await changedEvents())[0]?.metadata).toMatchObject({
      oldNotice: "not_sent",
      newNotice: "not_sent",
    });
  });

  it("needs a reason, of at most 500 characters", async () => {
    await expect(change({ email: "ivan@newco.com", reason: "  " })).rejects.toThrow(
      EmailChangeReasonError,
    );
    await expect(change({ email: "ivan@newco.com", reason: "x".repeat(501) })).rejects.toThrow(
      EmailChangeReasonError,
    );
    expect((await change({ email: "ivan@newco.com", reason: "x".repeat(500) })).email).toBe(
      "ivan@newco.com",
    );
  });

  it("refuses an address the account can't have, saying taken plainly", async () => {
    await createTestUser(app, { email: "hal@newco.com", password: PASSWORD, name: "Hal" });
    await expect(change({ email: "not an address" })).rejects.toThrow(InvalidEmailError);
    await expect(change({ email: "ívan@newco.com" })).rejects.toThrow(InvalidEmailError);
    await expect(change({ email: "IVAN@oldco.com" })).rejects.toThrow(SameEmailError);
    await expect(change({ email: "hal@newco.com" })).rejects.toThrow(EmailTakenError);
    await settings().set(ACCOUNT_RULES_KEYS.blockedDomains, '["newco.com"]', root.id, new Date());
    await expect(change({ email: "ivan@newco.com" })).rejects.toThrow(EmailDomainBlockedError);
    expect(await emailOf(ivan)).toBe("ivan@oldco.com");
    expect(await changedEvents()).toEqual([]);
  });

  it("refuses root's own row, an erased account, and anyone but root", async () => {
    await expect(change({ email: "root@newco.com" }, root.id)).rejects.toThrow(
      CannotModifySelfError,
    );
    const erased = await seedErasedUser(t);
    await expect(change({ email: "gone@newco.com" }, erased.id)).rejects.toThrow(UserErasedError);
    const user: CurrentUser = {
      id: ivan,
      email: "ivan@oldco.com",
      name: "Ivan",
      role: "user",
      workspaces: {},
    };
    await expect(
      service.changeUserEmail(deps(), { user, ip: null }, root.id, {
        email: "x@newco.com",
        reason: REASON,
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("refuses an account SCIM manages, naming the provider", async () => {
    const at = toDbDate(new Date(), t.dialect);
    await t.db
      .insertInto("identity_providers")
      .values({
        id: "entra",
        type: "oidc",
        preset: "entra",
        name: "Oldco Entra",
        enabled: toDbBoolean(true, t.dialect),
        config: "{}",
        secret_enc: null,
        domains: '["oldco.com"]',
        groups_claim: null,
        created_at: at,
        updated_at: at,
        scim_enabled_at: at,
      } as never)
      .execute();
    await t.db
      .insertInto("scim_users")
      .values({
        id: newId(),
        provider_id: "entra",
        user_id: ivan,
        external_id: null,
        user_name: "ivan@oldco.com",
        given_name: null,
        family_name: null,
        display_name: null,
        active: toDbBoolean(true, t.dialect),
        created_at: at,
        updated_at: at,
        deleted_at: null,
      } as never)
      .execute();
    const refused = change({ email: "ivan@newco.com" });
    await expect(refused).rejects.toThrow(EmailManagedByProviderError);
    await expect(refused).rejects.toMatchObject({ provider: "Oldco Entra" });
  });

  it("says taken when another account takes the address between the check and the write", async () => {
    const base = kyselyEmailChangeRepository(t.db, t.dialect, TEST_SECRET);
    await createTestUser(app, { email: "hal@oldco.com", password: PASSWORD, name: "Hal" });
    await t.db
      .updateTable("user")
      .set({ email: "shared@newco.com" })
      .where("email", "=", "hal@oldco.com")
      .execute();
    const racing = {
      ...base,
      transaction: <T>(work: Parameters<typeof base.transaction<T>>[0]) =>
        base.transaction((repo) => work({ ...repo, findAccount: async () => null })),
    };
    await expect(change({ email: "shared@newco.com" }, ivan, deps(racing))).rejects.toThrow(
      EmailTakenError,
    );
    expect(await emailOf(ivan)).toBe("ivan@oldco.com");
  });

  it("is reachable from the users page's action, root only", async () => {
    const browser = await signIn(
      new Headers(),
      { email: "root@acme.com", password: PASSWORD, rememberMe: false },
      app,
    );
    if (!browser.ok) throw new Error("not signed in");
    const headers = cookieHeaders(browser.headers.get("set-cookie"));
    expect(
      (await adminChangeUserEmail(headers, ivan, { email: "ivan@newco.com", reason: REASON }, app))
        .email,
    ).toBe("ivan@newco.com");
  });

  it("says nobody was told when email's last test failed", async () => {
    await setUpMail();
    await settings().set(
      MAIL_KEYS.lastStatus,
      JSON.stringify({ status: "failing", at: new Date().toISOString(), reason: "auth" }),
      root.id,
      new Date(),
    );
    mailWorking = async () => {
      const mail = await mailReadiness(t.db, t.dialect);
      return mail.sending && mail.working;
    };
    expect((await change({ email: "ivan@newco.com" })).notified).toBe(false);
    expect((await changedEvents())[0]?.metadata).toMatchObject({
      oldNotice: "not_sent",
      newNotice: "not_sent",
    });
  });

  it("records each address's email on its own: the old one told, the new one over its cap", async () => {
    await setUpMail();
    mailWorking = async () => true;
    for (let i = 0; i < 10; i++)
      await queueMail(
        t.db,
        t.dialect,
        TEST_SECRET,
        {
          template: "email_change_confirmed",
          locale: "en",
          to: "ivan@newco.com",
          userId: null,
          subject: "s",
          text: "t",
          html: "h",
        },
        new Date(),
      );
    expect((await change({ email: "ivan@newco.com" })).notified).toBe(false);
    expect((await changedEvents())[0]?.metadata).toMatchObject({
      oldNotice: "sent",
      newNotice: "not_sent",
    });
  });

  it("refuses a root demoted or disabled meanwhile", async () => {
    await t.db.updateTable("user").set({ role: "user" }).where("id", "=", root.id).execute();
    await expect(change({ email: "ivan@newco.com" })).rejects.toThrow(ForbiddenError);
    await t.db.updateTable("user").set({ role: "root" }).where("id", "=", root.id).execute();
    await t.db
      .updateTable("user")
      .set({ disabled_at: toDbDate(new Date(), t.dialect) })
      .where("id", "=", root.id)
      .execute();
    await expect(change({ email: "ivan@newco.com" })).rejects.toThrow(ForbiddenError);
    expect(await emailOf(ivan)).toBe("ivan@oldco.com");
  });

  it("counts the reason in characters, and refuses one that's missing or invisible", async () => {
    await expect(change({ email: "ivan@newco.com", reason: "😀".repeat(501) })).rejects.toThrow(
      EmailChangeReasonError,
    );
    for (const reason of ["\u200b", " \r\n\t", undefined])
      await expect(
        service.changeUserEmail(deps(), actor(), ivan, { email: "ivan@newco.com", reason }),
      ).rejects.toThrow(EmailChangeReasonError);
    await change({ email: "ivan@newco.com", reason: "😀".repeat(500) });
    expect((await changedEvents())[0]?.metadata.reason).toBe("😀".repeat(500));
  });

  it("ends the open change's code and the reset codes sent to the old address", async () => {
    const at = toDbDate(new Date(), t.dialect);
    const later = toDbDate(new Date(Date.now() + 600_000), t.dialect);
    const changeId = newId();
    await t.db
      .insertInto("email_changes")
      .values({
        id: changeId,
        user_id: ivan,
        new_email: "ivan@elsewhere.com",
        created_at: at,
        expires_at: later,
      })
      .execute();
    const code = (purpose: string, subject: string, email: string) => ({
      id: newId(),
      purpose,
      subject_id: subject,
      email_hmac: emailHmac(TEST_SECRET, email),
      code_hmac: "x".repeat(64),
      attempts: 0,
      created_at: at,
      expires_at: later,
      consumed_at: null,
    });
    await t.db
      .insertInto("email_codes")
      .values([
        code(RESET_PURPOSE, newId(), "ivan@oldco.com"),
        code(EMAIL_CHANGE_PURPOSE, changeId, "ivan@elsewhere.com"),
      ])
      .execute();
    await change({ email: "ivan@newco.com" });
    const open = await t.db
      .selectFrom("email_codes")
      .select("purpose")
      .where("consumed_at", "is", null)
      .execute();
    expect(open).toEqual([]);
  });

  it("tells the address the account has when the row is held, not the one read before", async () => {
    // Another connection commits a change between the first read and the lock (the person's own
    // confirm, SCIM). SQLite runs one writer at a time: there is no such moment there.
    if (t.dialect === "sqlite") return;
    await setUpMail();
    mailWorking = async () => true;
    const base = kyselyEmailChangeRepository(t.db, t.dialect, TEST_SECRET);
    const racing = {
      ...base,
      transaction: <T>(work: Parameters<typeof base.transaction<T>>[0]) =>
        base.transaction((repo) =>
          work({
            ...repo,
            lockUser: async (id: string) => {
              await t.db
                .updateTable("user")
                .set({ email: "ivan@middle.com" })
                .where("id", "=", id)
                .execute();
              await repo.lockUser(id);
            },
          }),
        ),
    };
    expect((await change({ email: "ivan@newco.com" }, ivan, deps(racing))).previous).toBe(
      "ivan@middle.com",
    );
    const notice = (await mails()).find((m) => m.template === "email_changed");
    expect(notice?.to).toBe("ivan@middle.com");
    expect((await changedEvents())[0]?.metadata.from).toBe("ivan@middle.com");
  });
});
