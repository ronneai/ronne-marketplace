import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { listAuditEvents } from "../../audit/actions/audit";
import { createRoot, findFirstRoot, resetRootPassword } from "../actions/root-account";
import {
  InvalidEmailError,
  InvalidPasswordError,
  NotARootError,
  RootAlreadyExistsError,
  RootNotFoundError,
  WhichRootError,
} from "../exceptions/errors";
import { createAuth } from "../repositories/better-auth";
import { kyselyIdentityRepository } from "../repositories/kysely-identity-repository";

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

const root = { email: "  Root@Example.com ", name: " Root ", password: "correct horse battery" };
const auth = () =>
  createAuth({
    validateSchema: false, // no background query left when the pool closes
    db: t.db,
    dialect: t.dialect,
    secret: "test-secret-test-secret-test-secret-00",
    baseURL: "http://localhost:3000",
  });
const auditEvents = async () => (await listAuditEvents(t.db, t.dialect, {})).events;

const signIn = (password: string) =>
  auth().api.signInEmail({ body: { email: "root@example.com", password } });

describe("createRoot", () => {
  it("creates root with a normalized email and an argon2id hash, and Better Auth can sign in as it", async () => {
    const created = await createRoot(t.db, t.dialect, root);
    expect(created.email).toBe("root@example.com");

    const user = await t.db
      .selectFrom("user")
      .selectAll()
      .where("id", "=", created.id)
      .executeTakeFirstOrThrow();
    expect(user).toMatchObject({ role: "root", name: "Root", disabled_at: null });
    const account = await t.db
      .selectFrom("account")
      .selectAll()
      .where("user_id", "=", created.id)
      .executeTakeFirstOrThrow();
    expect(account.provider_id).toBe("credential");
    expect(account.password).toMatch(/^\$argon2id\$/);

    expect((await signIn(root.password)).user.id).toBe(created.id);
  });

  it("records that setup made the account (191)", async () => {
    const created = await createRoot(t.db, t.dialect, root);
    const user = await t.db
      .selectFrom("user")
      .select("created_via")
      .where("id", "=", created.id)
      .executeTakeFirstOrThrow();
    expect(user.created_via).toBe("setup");
  });

  it("records instance.root_created, from the command line, without the password", async () => {
    const created = await createRoot(t.db, t.dialect, root);
    const events = await auditEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorId: null,
      action: "instance.root_created",
      targetType: "user",
      targetId: created.id,
      metadata: { via: "cli", email: "root@example.com" },
      ipAddress: null,
    });
    expect(JSON.stringify(events[0])).not.toContain(root.password);
  });

  it("records the web setup as the origin, with the client's address", async () => {
    const created = await createRoot(t.db, t.dialect, root, { via: "web", ipAddress: "10.0.0.7" });
    const events = await auditEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorId: null,
      action: "instance.root_created",
      targetId: created.id,
      metadata: { via: "web", email: "root@example.com" },
      ipAddress: "10.0.0.7",
    });
  });

  it("refuses a second root and writes nothing", async () => {
    await createRoot(t.db, t.dialect, root);
    await expect(
      createRoot(t.db, t.dialect, { ...root, email: "other@example.com" }),
    ).rejects.toThrowError(RootAlreadyExistsError);
    const roots = await t.db.selectFrom("user").select("id").where("role", "=", "root").execute();
    expect(roots).toHaveLength(1);
    // The refused attempt's transaction rolled back, so only the first event exists.
    expect((await auditEvents()).map((e) => e.action)).toEqual(["instance.root_created"]);
  });

  it("validates before writing anything", async () => {
    await expect(createRoot(t.db, t.dialect, { ...root, password: "short" })).rejects.toThrowError(
      InvalidPasswordError,
    );
    // The offline blocklist (196): the list, and the instance's host as a context word.
    await expect(
      createRoot(t.db, t.dialect, { ...root, password: "Password1234" }),
    ).rejects.toMatchObject({ reason: "common" });
    await expect(
      createRoot(
        t.db,
        t.dialect,
        { ...root, password: "acmeronne2026" },
        {
          via: "web",
          host: "acme.ronne.dev",
        },
      ),
    ).rejects.toMatchObject({ reason: "common" });
    await expect(
      createRoot(t.db, t.dialect, { ...root, email: "not-an-email" }),
    ).rejects.toThrowError(InvalidEmailError);
    expect(await t.db.selectFrom("user").select("id").execute()).toEqual([]);
    expect(await findFirstRoot(t.db, t.dialect)).toBeNull();
  });
});

describe("resetRootPassword", () => {
  it("changes the password, ends root's sessions, revokes its tokens and re-enables it", async () => {
    const { id } = await createRoot(t.db, t.dialect, root);
    await signIn(root.password); // creates a session
    const now = toDbDate(new Date(), t.dialect);
    await t.db
      .insertInto("access_tokens")
      .values({
        id: newId(),
        user_id: id,
        name: "laptop",
        token_hash: "c".repeat(64),
        last_used_at: null,
        expires_at: null,
        revoked_at: null,
        created_at: now,
      })
      .execute();
    await t.db.updateTable("user").set({ disabled_at: now }).where("id", "=", id).execute();

    expect(await resetRootPassword(t.db, t.dialect, "a brand new passphrase")).toEqual({
      email: "root@example.com",
      twoFactorReset: false,
    });

    expect(
      await t.db.selectFrom("session").select("id").where("user_id", "=", id).execute(),
    ).toEqual([]);
    const token = await t.db
      .selectFrom("access_tokens")
      .select("revoked_at")
      .where("user_id", "=", id)
      .executeTakeFirstOrThrow();
    expect(token.revoked_at).not.toBeNull();
    const user = await t.db
      .selectFrom("user")
      .select("disabled_at")
      .where("id", "=", id)
      .executeTakeFirstOrThrow();
    expect(user.disabled_at).toBeNull();

    await expect(signIn(root.password)).rejects.toThrow();
    expect((await signIn("a brand new passphrase")).user.id).toBe(id);

    const [reset] = (await auditEvents()).filter((e) => e.action === "user.password_reset");
    expect(reset).toMatchObject({
      actorId: null,
      targetType: "user",
      targetId: id,
      metadata: { via: "cli", email: "root@example.com", sessionsEnded: 1, tokensRevoked: 1 },
    });
  });

  it("with several roots, resets the one named, and needs a name (059)", async () => {
    await createRoot(t.db, t.dialect, root);
    const repo = kyselyIdentityRepository(t.db, t.dialect);
    const at = new Date();
    await repo.createUserWithPassword(
      {
        email: "second@example.com",
        name: "Second",
        role: "root",
        createdVia: "root",
        passwordHash: "x",
      },
      at,
    );
    await repo.createUserWithPassword(
      {
        email: "mod@example.com",
        name: "Mod",
        role: "user",
        createdVia: "root",
        globalRole: "moderator",
        passwordHash: "x",
      },
      at,
    );
    await expect(resetRootPassword(t.db, t.dialect, "a brand new passphrase")).rejects.toThrowError(
      WhichRootError,
    );
    await expect(
      resetRootPassword(t.db, t.dialect, "a brand new passphrase", "mod@example.com"),
    ).rejects.toThrowError(NotARootError);
    expect(
      await resetRootPassword(t.db, t.dialect, "a brand new passphrase", " Second@Example.com "),
    ).toEqual({ email: "second@example.com", twoFactorReset: false });
    // The first root's password didn't change.
    expect((await signIn(root.password)).user.email).toBe("root@example.com");
    const resets = (await auditEvents()).filter((e) => e.action === "user.password_reset");
    expect(resets.map((e) => e.metadata)).toMatchObject([{ email: "second@example.com" }]);
  });

  it("fails when there's no root yet", async () => {
    await expect(resetRootPassword(t.db, t.dialect, "a brand new passphrase")).rejects.toThrowError(
      RootNotFoundError,
    );
    expect(await auditEvents()).toEqual([]);
  });

  it("rejects a too-short password before touching anything", async () => {
    await createRoot(t.db, t.dialect, root);
    await expect(resetRootPassword(t.db, t.dialect, "short")).rejects.toThrowError(
      InvalidPasswordError,
    );
    await expect(
      resetRootPassword(t.db, t.dialect, "1qaz2wsx3edc", "root@example.com"),
    ).rejects.toMatchObject({ reason: "common" });
    // The instance's host, when the terminal knows it.
    await expect(
      resetRootPassword(t.db, t.dialect, "acmeronne2026", "root@example.com", "acme.ronne.dev"),
    ).rejects.toMatchObject({ reason: "common" });
    expect((await signIn(root.password)).user.email).toBe("root@example.com");
  });
});
