import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { requireToken } from "../../../http/require-token";
import { listAuditEvents } from "../../audit/actions/audit";
import { openSetting, resealSetting, sealSetting } from "../../settings/models/instance-secrets";
import { openScanKey, sealScanKey } from "../../settings/models/scan-key";
import { UserNotFoundError } from "../exceptions/errors";
import type { AppAuth } from "../repositories/auth-instance";
import type { IdentityRepository } from "../repositories/identity-repository";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";
import { kyselyScimTokenRepository } from "../repositories/kysely-scim-token-repository";
import * as service from "../services/instance-access";
import {
  checkScimToken,
  createScimToken,
  enableScim,
  rotateScimToken,
} from "../services/scim-tokens";
import { cookieHeaders, createTestUser, testAppAuth } from "../testing/test-auth";
import { authenticateToken, createMyToken } from "./access-tokens";
import { decideMyDeviceCode, exchangeDeviceLogin, startDeviceLogin } from "./device-grants";
import { accessToRevoke, endSessionsForNewSecret, revokeAccess } from "./instance-access";
import { createRoot } from "./root-account";
import { getCurrentUser, requireUser, signIn } from "./session";
import { adminDisableUser } from "./user-admin";

let t: TestDb;
let app: AppAuth;
const password = "correct horse battery";

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t);
  await createRoot(t.db, t.dialect, { email: "root@example.com", name: "Root", password });
  await createTestUser(app, { email: "ada@example.com", password });
  await createTestUser(app, { email: "bob@example.com", password });
});
afterEach(() => t.cleanup());

/** A fresh limiter per sign-in, so the tests never hit the rate limit. */
const sessionFor = async (email: string) => {
  const result = await signIn(
    new Headers(),
    { email, password, rememberMe: false },
    testAppAuth(t),
  );
  if (!result.ok) throw new Error(`sign-in failed for ${email}`);
  return cookieHeaders(result.headers.get("set-cookie"));
};

let tokenCount = 0;
const tokenFor = async (headers: Headers) =>
  (await createMyToken(headers, { name: `laptop ${++tokenCount}` }, app)).token;

const signedIn = async (headers: Headers) => (await getCurrentUser(headers, app)) !== null;
const tokenWorks = async (token: string) => (await authenticateToken(token, app)).ok;

const events = async () =>
  (await listAuditEvents(t.db, t.dialect, {})).events.filter(
    (e) => e.action === "instance.access_revoked",
  );

const both = { sessions: true, tokens: true };

describe("revoke-access --everyone", () => {
  it("ends every session and revokes every token, root's included, in one audited step", async () => {
    const root = await sessionFor("root@example.com");
    const ada = await sessionFor("ada@example.com");
    const bob = await sessionFor("bob@example.com");
    const tokens = [await tokenFor(root), await tokenFor(ada), await tokenFor(ada)];

    expect(await accessToRevoke(t.db, t.dialect, { kind: "everyone" })).toEqual({
      sessions: 3,
      tokens: 3,
      scimTokens: 0,
    });
    expect(await revokeAccess(t.db, t.dialect, { kind: "everyone" }, both)).toEqual({
      sessions: 3,
      tokens: 3,
      scimTokens: 0,
    });

    // The next request: no session, no token works.
    for (const headers of [root, ada, bob]) expect(await signedIn(headers)).toBe(false);
    for (const token of tokens) expect(await tokenWorks(token)).toBe(false);
    expect(await authenticateToken(tokens[0] ?? "", app)).toEqual({
      ok: false,
      failure: "token_revoked",
    });

    const [event, ...rest] = await events();
    expect(rest).toEqual([]);
    expect(event).toMatchObject({
      actorId: null,
      targetType: "instance",
      targetId: null,
      metadata: { via: "cli", scope: "everyone", sessionsEnded: 3, tokensRevoked: 3 },
    });
  });

  it("leaves accounts and passwords as they were: everyone signs in again", async () => {
    await sessionFor("ada@example.com");
    await revokeAccess(t.db, t.dialect, { kind: "everyone" }, both);
    const ada = await sessionFor("ada@example.com");
    expect(await signedIn(ada)).toBe(true);
    const disabled = await t.db
      .selectFrom("user")
      .select("id")
      .where("disabled_at", "is not", null)
      .execute();
    expect(disabled).toEqual([]);
  });

  it("--sessions-only keeps tokens, and --tokens-only keeps sessions", async () => {
    const ada = await sessionFor("ada@example.com");
    const token = await tokenFor(ada);

    expect(
      await revokeAccess(t.db, t.dialect, { kind: "everyone" }, { sessions: true, tokens: false }),
    ).toEqual({ sessions: 1, tokens: 0, scimTokens: 0 });
    expect(await signedIn(ada)).toBe(false);
    expect(await tokenWorks(token)).toBe(true);

    const again = await sessionFor("ada@example.com");
    expect(
      await revokeAccess(t.db, t.dialect, { kind: "everyone" }, { sessions: false, tokens: true }),
    ).toEqual({ sessions: 0, tokens: 1, scimTokens: 0 });
    expect(await signedIn(again)).toBe(true);
    expect(await tokenWorks(token)).toBe(false);
  });

  it("a second run finds nothing left, and says so with zeros", async () => {
    await tokenFor(await sessionFor("ada@example.com"));
    await revokeAccess(t.db, t.dialect, { kind: "everyone" }, both);
    expect(await accessToRevoke(t.db, t.dialect, { kind: "everyone" })).toEqual({
      sessions: 0,
      tokens: 0,
      scimTokens: 0,
    });
    expect(await revokeAccess(t.db, t.dialect, { kind: "everyone" }, both)).toEqual({
      sessions: 0,
      tokens: 0,
      scimTokens: 0,
    });
  });

  it("two runs at once revoke each session and token once between them", async () => {
    await sessionFor("ada@example.com");
    await sessionFor("bob@example.com");
    await tokenFor(await sessionFor("root@example.com"));
    const [a, b] = await Promise.all([
      revokeAccess(t.db, t.dialect, { kind: "everyone" }, both),
      revokeAccess(t.db, t.dialect, { kind: "everyone" }, both),
    ]);
    expect((a?.sessions ?? 0) + (b?.sessions ?? 0)).toBe(3);
    expect((a?.tokens ?? 0) + (b?.tokens ?? 0)).toBe(1);
    expect(await events()).toHaveLength(2);
  });
});

describe("revoke-access counts what it revokes (162)", () => {
  const expire = (token: string) =>
    t.db
      .updateTable("access_tokens")
      .set({ expires_at: toDbDate(new Date(Date.now() - 86_400_000), t.dialect) })
      .where("token_prefix", "=", token.slice(0, 12))
      .execute();

  it("--email asks about the live tokens only, and revokes as many", async () => {
    const ada = await sessionFor("ada@example.com");
    await tokenFor(ada);
    await expire(await tokenFor(ada));
    const target = { kind: "user", email: "ada@example.com" } as const;
    expect(await accessToRevoke(t.db, t.dialect, target)).toMatchObject({ tokens: 1 });
    expect(await revokeAccess(t.db, t.dialect, target, both)).toMatchObject({ tokens: 1 });
  });

  it("--everyone too, and withdraws sign-ins approved in the browser", async () => {
    const ada = await sessionFor("ada@example.com");
    await tokenFor(ada);
    await expire(await tokenFor(await sessionFor("bob@example.com")));
    const started = await startDeviceLogin({ clientId: "rmk" }, new Headers(), app);
    if (!started.ok) throw new Error(started.error);
    expect(await decideMyDeviceCode(ada, started.grant.userCode, "approve", app)).toMatchObject({
      ok: true,
    });
    expect(await accessToRevoke(t.db, t.dialect, { kind: "everyone" })).toMatchObject({
      tokens: 1,
    });
    expect(await revokeAccess(t.db, t.dialect, { kind: "everyone" }, both)).toMatchObject({
      tokens: 1,
    });
    expect(
      await exchangeDeviceLogin(
        {
          grantType: "urn:ietf:params:oauth:grant-type:device_code",
          deviceCode: started.grant.deviceCode,
          clientId: "rmk",
        },
        new Headers(),
        app,
      ),
    ).toEqual({ ok: false, error: "access_denied" });
  });
});

describe("revoke-access and SCIM tokens (108)", () => {
  const scimTokens = async () => {
    const at = toDbDate(new Date(), t.dialect);
    await t.db
      .insertInto("identity_providers")
      .values({
        id: "acme",
        type: "oidc",
        preset: "entra",
        name: "Acme",
        config: "{}",
        secret_enc: null,
        domains: "[]",
        groups_claim: null,
        tested_at: null,
        tested_by: null,
        last_signed_in_at: null,
        last_failure_at: null,
        last_failure_reason: null,
        created_by: null,
        created_at: at,
        updated_at: at,
      })
      .execute();
    const deps = { repo: kyselyScimTokenRepository(t.db, t.dialect) };
    const root = await getCurrentUser(await sessionFor("root@example.com"), app);
    await enableScim(deps, { user: root, ip: null }, "acme");
    const first = await createScimToken(deps, { user: root, ip: null }, "acme");
    const second = await rotateScimToken(deps, { user: root, ip: null }, "acme");
    return { deps, tokens: [first.token, second.token] };
  };

  it("--everyone revokes every provider's SCIM tokens with the access tokens, and audits how many", async () => {
    const { deps, tokens } = await scimTokens();
    expect(await accessToRevoke(t.db, t.dialect, { kind: "everyone" })).toMatchObject({
      scimTokens: 2,
    });
    expect(await revokeAccess(t.db, t.dialect, { kind: "everyone" }, both)).toMatchObject({
      scimTokens: 2,
    });
    for (const token of tokens)
      expect(await checkScimToken(deps, token)).toMatchObject({ ok: false, reason: "revoked" });
    const [event] = await events();
    expect(event?.metadata).toMatchObject({ scimTokensRevoked: 2 });
    // Nothing left to revoke a second time.
    expect(await accessToRevoke(t.db, t.dialect, { kind: "everyone" })).toMatchObject({
      scimTokens: 0,
    });
  });

  it("leaves them when only sessions are revoked, or one person's access", async () => {
    const { deps, tokens } = await scimTokens();
    await revokeAccess(t.db, t.dialect, { kind: "everyone" }, { sessions: true, tokens: false });
    await revokeAccess(t.db, t.dialect, { kind: "user", email: "ada@example.com" }, both);
    for (const token of tokens) expect((await checkScimToken(deps, token)).ok).toBe(true);
  });
});

describe("the next request after revoke-access", () => {
  it("gets 401 from the API with a revoked token, and a sign-in redirect with an ended session", async () => {
    const ada = await sessionFor("ada@example.com");
    const token = await tokenFor(ada);
    const apiCall = () =>
      requireToken(
        new Request("http://localhost:3000/api/v1/me", {
          headers: { authorization: `Bearer ${token}` },
        }),
        { ready: async () => true, authenticate: (value) => authenticateToken(value, app) },
      );
    expect((await apiCall()).ok).toBe(true);
    await expect(requireUser(ada, app)).resolves.toMatchObject({ email: "ada@example.com" });

    await revokeAccess(t.db, t.dialect, { kind: "everyone" }, both);

    const refused = await apiCall();
    if (refused.ok) throw new Error("expected the token to be refused");
    expect(refused.response.status).toBe(401);
    expect(await refused.response.json()).toMatchObject({ error: { code: "token_revoked" } });
    await expect(requireUser(ada, app)).rejects.toThrow("NEXT_REDIRECT");
  });
});

describe("revoke-access --user", () => {
  it("ends only that person's sessions and tokens, audited on them", async () => {
    const ada = await sessionFor("ada@example.com");
    const bob = await sessionFor("bob@example.com");
    const adaToken = await tokenFor(ada);
    const bobToken = await tokenFor(bob);

    expect(
      await accessToRevoke(t.db, t.dialect, { kind: "user", email: " Ada@Example.com " }),
    ).toEqual({ email: "ada@example.com", sessions: 1, tokens: 1, scimTokens: 0 });
    expect(
      await revokeAccess(t.db, t.dialect, { kind: "user", email: "ada@example.com" }, both),
    ).toEqual({ email: "ada@example.com", sessions: 1, tokens: 1, scimTokens: 0 });

    expect(await signedIn(ada)).toBe(false);
    expect(await tokenWorks(adaToken)).toBe(false);
    expect(await signedIn(bob)).toBe(true);
    expect(await tokenWorks(bobToken)).toBe(true);

    const [event] = await events();
    expect(event).toMatchObject({
      targetType: "user",
      targetEmail: "ada@example.com",
      metadata: {
        via: "cli",
        scope: "user",
        email: "ada@example.com",
        sessionsEnded: 1,
        tokensRevoked: 1,
      },
    });
  });

  it("refuses an unknown email and changes nothing", async () => {
    const ada = await sessionFor("ada@example.com");
    await expect(
      accessToRevoke(t.db, t.dialect, { kind: "user", email: "nobody@example.com" }),
    ).rejects.toThrow(UserNotFoundError);
    await expect(
      revokeAccess(t.db, t.dialect, { kind: "user", email: "nobody@example.com" }, both),
    ).rejects.toThrow(UserNotFoundError);
    expect(await signedIn(ada)).toBe(true);
    expect(await events()).toEqual([]);
  });

  it("a disabled person has nothing left to revoke", async () => {
    const root = await sessionFor("root@example.com");
    const ada = await sessionFor("ada@example.com");
    await tokenFor(ada);
    const adaId = (
      await t.db
        .selectFrom("user")
        .select("id")
        .where("email", "=", "ada@example.com")
        .executeTakeFirstOrThrow()
    ).id;
    await adminDisableUser(root, adaId, app);
    expect(
      await accessToRevoke(t.db, t.dialect, { kind: "user", email: "ada@example.com" }),
    ).toEqual({ email: "ada@example.com", sessions: 0, tokens: 0, scimTokens: 0 });
  });
});

describe("rotate-secret's sessions (098)", () => {
  it("ends every session and records instance.secret_rotated, with no secret in it", async () => {
    const root = await sessionFor("root@example.com");
    const ada = await sessionFor("ada@example.com");
    const token = await tokenFor(ada);
    let wrote = false;

    expect(
      await endSessionsForNewSecret(t.db, t.dialect, () => {
        wrote = true;
      }),
    ).toEqual({
      sessions: 2,
      twoFactorCleared: 0,
      providerSecrets: 0,
      settingSecrets: 0,
      unreadable: 0,
      settingUnreadable: 0,
      mailResealed: 0,
      mailDropped: 0,
      gitTokens: 0,
      gitUnreadable: 0,
    });

    expect(wrote).toBe(true);
    expect(await signedIn(root)).toBe(false);
    expect(await signedIn(ada)).toBe(false);
    expect(await tokenWorks(token)).toBe(true); // tokens are hashes, not signed with the secret
    const [event, ...rest] = (await listAuditEvents(t.db, t.dialect, {})).events.filter(
      (e) => e.action === "instance.secret_rotated",
    );
    expect(rest).toEqual([]);
    expect(event).toMatchObject({
      actorId: null,
      targetType: "instance",
      metadata: { via: "cli", sessionsEnded: 2 },
    });
    expect(Object.keys(event?.metadata ?? {}).sort()).toEqual(["sessionsEnded", "via"]);
  });

  it("a settings file that can't be written leaves sessions and the audit log as they were", async () => {
    const ada = await sessionFor("ada@example.com");
    await expect(
      endSessionsForNewSecret(t.db, t.dialect, () => {
        throw new Error("EACCES: the settings file can't be written");
      }),
    ).rejects.toThrow("EACCES");
    expect(await signedIn(ada)).toBe(true);
    expect(
      (await listAuditEvents(t.db, t.dialect, {})).events.filter(
        (e) => e.action === "instance.secret_rotated",
      ),
    ).toEqual([]);
  });

  it("after a restart with the new secret, a cookie signed with the old one is refused", async () => {
    // Even with its session row still there: the secret alone ends it.
    const ada = await sessionFor("ada@example.com");
    expect(await signedIn(ada)).toBe(true);
    const restarted = testAppAuth(t, { secret: "a-new-secret-a-new-secret-a-new-secret-01" });
    expect(await getCurrentUser(ada, restarted)).toBeNull();
  });
});

describe("rotate-secret's instance setting secrets (136)", () => {
  const OLD_SECRET = "old-secret-old-secret-old-secret-0001";
  const NEW_SECRET = "new-secret-new-secret-new-secret-0002";
  const setting = (key: string, value: string) =>
    t.db
      .insertInto("instance_settings")
      .values({ key, value, updated_by: null, updated_at: toDbDate(new Date(), t.dialect) })
      .execute();
  const stored = async (key: string) =>
    (
      await t.db
        .selectFrom("instance_settings")
        .select("value")
        .where("key", "=", key)
        .executeTakeFirstOrThrow()
    ).value;

  it("re-seals the scan key under the new AUTH_SECRET, audited by count, never the key", async () => {
    await setting("skill_scan_key_enc", sealSetting(OLD_SECRET, "skill_scan_key_enc", "sk-1"));
    await setting("skill_scan_model", "gpt-x");
    // Not sealed by this instance: left as it was, and counted unreadable.
    const foreign = sealSetting("someone-else-someone-else-000000", "other_key_enc", "x");
    await setting("other_key_enc", foreign);
    await setting("empty_enc", "");

    const counts = await endSessionsForNewSecret(t.db, t.dialect, () => {}, {
      from: OLD_SECRET,
      to: NEW_SECRET,
    });

    expect(counts).toMatchObject({ settingSecrets: 1, settingUnreadable: 1, unreadable: 0 });
    expect(openSetting(NEW_SECRET, "skill_scan_key_enc", await stored("skill_scan_key_enc"))).toBe(
      "sk-1",
    );
    expect(await stored("skill_scan_model")).toBe("gpt-x");
    expect(await stored("other_key_enc")).toBe(foreign);
    expect(await stored("empty_enc")).toBe("");
    const [event] = (await listAuditEvents(t.db, t.dialect, {})).events.filter(
      (e) => e.action === "instance.secret_rotated",
    );
    expect(event?.metadata).toMatchObject({ settingSecretsReencrypted: 1 });
    expect(JSON.stringify(event)).not.toContain("sk-1");
  });

  it("changes no setting when writing the new secret fails", async () => {
    const sealed = sealSetting(OLD_SECRET, "skill_scan_key_enc", "sk-1");
    await setting("skill_scan_key_enc", sealed);
    await expect(
      endSessionsForNewSecret(
        t.db,
        t.dialect,
        () => {
          throw new Error("disk full");
        },
        { from: OLD_SECRET, to: NEW_SECRET },
      ),
    ).rejects.toThrow("disk full");
    expect(await stored("skill_scan_key_enc")).toBe(sealed);
  });

  it("never writes the old key back over one that changed between its read and its write", async () => {
    const key = "skill_scan_key_enc";
    const sealed = sealSetting(OLD_SECRET, key, "sk-1");
    await setting(key, sealed);
    // The value changes, by case only, after rotate read it: MySQL's collation would call them equal.
    // Its first letter, `v` of `v1.`, upper-cased: the same value but for case, always.
    const flipped = `V${sealed.slice(1)}`;
    const real = kyselyIdentityRepository(t.db, t.dialect);
    const repo: IdentityRepository = {
      ...real,
      transaction: (work) =>
        real.transaction((tx) =>
          work({
            ...tx,
            instanceSecrets: async () => {
              const rows = await tx.instanceSecrets();
              await tx.setInstanceSecret(key, sealed, flipped);
              return rows;
            },
          }),
        ),
    };
    const counts = await service.endSessionsForNewSecret(
      { repo },
      () => {},
      undefined,
      (k, v) => resealSetting(OLD_SECRET, NEW_SECRET, k, v),
    );
    expect(await stored(key)).toBe(flipped);
    expect(counts).toMatchObject({ settingSecrets: 0, settingUnreadable: 1 });
  });

  it("re-seals the scan key with what it was typed for: it still opens for that provider", async () => {
    const typedFor = { provider: "anthropic", endpoint: null };
    await setting("skill_scan_key_enc", sealScanKey(OLD_SECRET, "sk-ant-1", typedFor));
    await endSessionsForNewSecret(t.db, t.dialect, () => {}, { from: OLD_SECRET, to: NEW_SECRET });
    expect(openScanKey(NEW_SECRET, await stored("skill_scan_key_enc"), typedFor)).toBe("sk-ant-1");
  });
});
