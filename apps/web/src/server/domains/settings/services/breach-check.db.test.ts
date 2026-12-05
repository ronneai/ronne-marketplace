import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { listAuditEvents } from "../../audit/actions/audit";
import { createRoot } from "../../identity/actions/root-account";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { CurrentUser } from "../../identity/models/user";
import { BREACH_CHECK_KEYS } from "../models/breach-check-policy";
import { kyselySettingsRepository } from "../repositories/kysely-settings-repository";
import {
  breachCheckPolicy,
  breachCheckSettings,
  recordBreachCheckFailure,
  setBreachCheckPolicy,
} from "./breach-check";

let t: TestDb;
let root: CurrentUser;
const NOW = new Date("2026-12-04T12:00:00.000Z");
const repo = () => kyselySettingsRepository(t.db, t.dialect);
const save = (enabled: unknown, user: CurrentUser = root) =>
  setBreachCheckPolicy({ repo: repo(), now: () => NOW }, { user, ip: "203.0.113.9" }, { enabled });
const events = async () =>
  (await listAuditEvents(t.db, t.dialect, { size: 50 })).events.filter(
    (e) => e.action === "settings.breach_check_changed",
  );

beforeEach(async () => {
  t = await createTestDb();
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@acme.com",
    name: "Root",
    password: "correct horse battery",
  });
  root = { id, email: "root@acme.com", name: "Root", role: "root", workspaces: {} };
});
afterEach(() => t.cleanup());

describe("the breached passwords setting (196)", () => {
  it("is off on a new instance, and never failed", async () => {
    expect(await breachCheckPolicy(repo())).toEqual({ enabled: false, lastFailedAt: null });
  });

  it("turns on and off, audited once per change with the old and new value", async () => {
    expect(await save(true)).toEqual({ changed: true });
    expect(await save("on")).toEqual({ changed: false });
    expect((await breachCheckPolicy(repo())).enabled).toBe(true);
    expect(await save(false)).toEqual({ changed: true });
    expect((await breachCheckPolicy(repo())).enabled).toBe(false);
    const audited = await events();
    expect(audited).toHaveLength(2);
    expect(audited.map((e) => e.metadata)).toEqual(
      expect.arrayContaining([
        { from: false, to: true },
        { from: true, to: false },
      ]),
    );
    expect(audited[0]).toMatchObject({ actorId: root.id, ipAddress: "203.0.113.9" });
  });

  it("only takes true or on as on", async () => {
    for (const value of ["true", 1, "yes", null, undefined, {}]) {
      await save(value);
      expect((await breachCheckPolicy(repo())).enabled, String(value)).toBe(false);
    }
    expect(await events()).toEqual([]);
  });

  it("is root's alone", async () => {
    const user: CurrentUser = { ...root, id: "u1", role: "user" };
    await expect(save(true, user)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(breachCheckSettings({ repo: repo() }, { user, ip: null })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect((await breachCheckPolicy(repo())).enabled).toBe(false);
  });

  it("keeps the last failure's time through a change, for the status line", async () => {
    await recordBreachCheckFailure(repo(), NOW);
    await save(true);
    await save(false);
    expect(await breachCheckSettings({ repo: repo() }, { user: root, ip: null })).toEqual({
      enabled: false,
      lastFailedAt: NOW,
    });
  });

  it("reads a damaged time as none", async () => {
    await repo().set(BREACH_CHECK_KEYS.lastFailedAt, "not a time", null, NOW);
    expect((await breachCheckPolicy(repo())).lastFailedAt).toBeNull();
  });
});
