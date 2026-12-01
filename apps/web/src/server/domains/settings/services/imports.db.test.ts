import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { listAuditEvents } from "../../audit/actions/audit";
import { createRoot } from "../../identity/actions/root-account";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { CurrentUser } from "../../identity/models/user";
import { InvalidImportSettingError, StaleImportSettingsError } from "../exceptions/errors";
import { DEFAULT_IMPORT_POLICY, IMPORT_KEYS, mayImportInto } from "../models/import-policy";
import { kyselySettingsRepository } from "../repositories/kysely-settings-repository";
import { type ImportSettingsInput, importPolicy, importSettings, setImportPolicy } from "./imports";

let t: TestDb;
let root: CurrentUser;
const NOW = new Date("2026-12-01T12:00:00.000Z");
const repo = () => kyselySettingsRepository(t.db, t.dialect);
const actor = () => ({ user: root, ip: "203.0.113.9" });
const save = (input: ImportSettingsInput, user: CurrentUser = root) =>
  setImportPolicy({ repo: repo(), now: () => NOW }, { user, ip: "203.0.113.9" }, input);
const base: ImportSettingsInput = {
  enabled: true,
  who: "moderators",
  hosts: "github.com, GitLab.com\ngit.acme.internal:8443 github.com gitea 10.0.0.7",
  licences: ["MIT", "apache-2.0", "GPL-3.0", "LicenseRef-acme", "MIT"],
  permissionNotes: false,
};

const importEvents = async () =>
  (await listAuditEvents(t.db, t.dialect, { size: 50 })).events.filter(
    (e) => e.action === "settings.imports_changed",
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

describe("the Imports settings (154)", () => {
  it("reads as off, with the defaults, on an instance that never saved them", async () => {
    expect(await importPolicy(repo())).toEqual(DEFAULT_IMPORT_POLICY);
    expect(DEFAULT_IMPORT_POLICY).toEqual({
      enabled: false,
      who: "creators",
      hosts: ["github.com", "gitlab.com"],
      licences: [
        "MIT",
        "Apache-2.0",
        "BSD-2-Clause",
        "BSD-3-Clause",
        "ISC",
        "0BSD",
        "Unlicense",
        "CC0-1.0",
        "CC-BY-4.0",
      ],
      permissionNotes: true,
    });
  });

  it("saves every setting, hosts and licences checked and once each, and audits before and after", async () => {
    expect(await save(base)).toEqual({ changed: true });
    expect(await importSettings({ repo: repo() }, actor())).toEqual({
      enabled: true,
      who: "moderators",
      hosts: ["github.com", "gitlab.com", "git.acme.internal:8443", "gitea", "10.0.0.7"],
      licences: ["MIT", "Apache-2.0", "GPL-3.0", "LicenseRef-acme"],
      permissionNotes: false,
    });
    const [event, ...rest] = await importEvents();
    expect(rest).toEqual([]);
    expect(event).toMatchObject({
      actorId: root.id,
      metadata: {
        from: { enabled: false, who: "creators", hosts: ["github.com", "gitlab.com"] },
        to: {
          enabled: true,
          who: "moderators",
          hosts: ["github.com", "gitlab.com", "git.acme.internal:8443", "gitea", "10.0.0.7"],
          licences: ["MIT", "Apache-2.0", "GPL-3.0", "LicenseRef-acme"],
          permissionNotes: false,
        },
      },
    });
    // The same again changes nothing and records nothing.
    expect(await save(base)).toEqual({ changed: false });
    expect(await importEvents()).toHaveLength(1);
  });

  it("saves each setting on its own", async () => {
    await save(base);
    await save({ ...base, enabled: false });
    expect((await importPolicy(repo())).enabled).toBe(false);
    await save({ ...base, who: "root" });
    expect((await importPolicy(repo())).who).toBe("root");
    await save({ ...base, hosts: "" });
    expect((await importPolicy(repo())).hosts).toEqual([]);
    await save({ ...base, licences: "MIT CC0-1.0" });
    expect((await importPolicy(repo())).licences).toEqual(["MIT", "CC0-1.0"]);
    await save({ ...base, permissionNotes: "on" });
    expect((await importPolicy(repo())).permissionNotes).toBe(true);
    expect(await importEvents()).toHaveLength(6);
  });

  it("refuses who, a host or a licence it can't read, naming the entry, and saves nothing", async () => {
    for (const [input, field, value] of [
      [{ ...base, who: "everyone" }, "who", null],
      [{ ...base, who: undefined }, "who", null],
      [{ ...base, hosts: "https://github.com" }, "hosts", "https://github.com"],
      [{ ...base, hosts: "github.com/acme" }, "hosts", "github.com/acme"],
      [{ ...base, hosts: "*.github.com" }, "hosts", "*.github.com"],
      [{ ...base, hosts: "user@github.com" }, "hosts", "user@github.com"],
      [{ ...base, hosts: "github.com:0" }, "hosts", "github.com:0"],
      [{ ...base, hosts: "github.com:70000" }, "hosts", "github.com:70000"],
      [{ ...base, hosts: "1.2.3" }, "hosts", "1.2.3"],
      [{ ...base, hosts: "300.1.1.1" }, "hosts", "300.1.1.1"],
      [{ ...base, hosts: "-bad.example" }, "hosts", "-bad.example"],
      [{ ...base, hosts: "[::1]" }, "hosts", "[::1]"],
      [
        { ...base, hosts: Array.from({ length: 101 }, (_, i) => `h${i}.example`).join(" ") },
        "hosts",
        null,
      ],
      [{ ...base, licences: ["MIT", "MIT OR Apache-2.0"] }, "licences", "MIT OR Apache-2.0"],
      [{ ...base, licences: "MIT OR GPL-3.0" }, "licences", "MIT OR GPL-3.0"],
      [{ ...base, licences: "(MIT and ISC)" }, "licences", "(MIT and ISC)"],
      [{ ...base, licences: ["OR"] }, "licences", "OR"],
      [{ ...base, licences: ["with"] }, "licences", "with"],
      [{ ...base, licences: ["0"] }, "licences", "0"],
      [{ ...base, licences: ["LLVM-exception"] }, "licences", "LLVM-exception"],
      [{ ...base, licences: ["Classpath-exception-2.0"] }, "licences", "Classpath-exception-2.0"],
      [{ ...base, licences: ["gcc-EXCEPTION-3.1"] }, "licences", "gcc-EXCEPTION-3.1"],
      [{ ...base, licences: ["NONE"] }, "licences", "NONE"],
      [{ ...base, licences: ["noassertion"] }, "licences", "noassertion"],
      [{ ...base, licences: ["Linux-syscall-note"] }, "licences", "Linux-syscall-note"],
      [{ ...base, licences: ["SHL-2.1"] }, "licences", "SHL-2.1"],
      [{ ...base, licences: ["DocumentRef-a"] }, "licences", "DocumentRef-a"],
      [{ ...base, licences: ["NONE+"] }, "licences", "NONE+"],
      [{ ...base, licences: ["LLVM-exception+"] }, "licences", "LLVM-exception+"],
      [{ ...base, licences: ["NONE++"] }, "licences", "NONE++"],
      [{ ...base, licences: ["MIT+x"] }, "licences", "MIT+x"],
      [{ ...base, licences: 5 }, "licences", null],
      [{ ...base, licences: ["MIT", 5] }, "licences", null],
      [{ ...base, hosts: ["github.com"] }, "hosts", null],
      [{ ...base, hosts: "github.com:0443" }, "hosts", "github.com:0443"],
      [{ ...base, hosts: "010.0.0.1" }, "hosts", "010.0.0.1"],
      [
        {
          ...base,
          hosts: Array.from({ length: 70 }, (_, i) => `${"h".repeat(60)}${i}.example`).join(" "),
        },
        "hosts",
        null,
      ],
      [
        {
          ...base,
          licences: Array.from({ length: 40 }, (_, i) => `LicenseRef-${"x".repeat(80)}${i}`),
        },
        "licences",
        null,
      ],
      [{ ...base, licences: ["-MIT"] }, "licences", "-MIT"],
      [{ ...base, licences: ["MIT;drop"] }, "licences", "MIT;drop"],
      [
        { ...base, licences: Array.from({ length: 101 }, (_, i) => `LicenseRef-${i}`) },
        "licences",
        null,
      ],
    ] as const) {
      const error = await save(input).catch((e: unknown) => e);
      expect(error, JSON.stringify(input)).toBeInstanceOf(InvalidImportSettingError);
      expect((error as InvalidImportSettingError).field).toBe(field);
      expect((error as InvalidImportSettingError).value).toBe(value);
    }
    expect(await importPolicy(repo())).toEqual(DEFAULT_IMPORT_POLICY);
    expect(await importEvents()).toEqual([]);
  });

  it("keeps the form of a licence root chose, and a zero in an address", async () => {
    await save({ ...base, licences: "gpl-3.0-or-later GPL-2.0+ mit", hosts: "10.0.0.1 git:8443" });
    expect(await importPolicy(repo())).toMatchObject({
      licences: ["GPL-3.0-or-later", "GPL-2.0+", "MIT"],
      hosts: ["10.0.0.1", "git:8443"],
    });
  });

  it("keeps the audit true when saves come at once: each one's before is the last one's after", async () => {
    const outcomes = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => save({ ...base, hosts: `h${i}.example` })),
    );
    for (const outcome of outcomes)
      if (outcome.status === "rejected")
        expect(outcome.reason).toBeInstanceOf(StaleImportSettingsError);
    const landed = outcomes.filter((o) => o.status === "fulfilled").length;
    expect(landed).toBeGreaterThan(0);
    // Oldest first: the events come newest first.
    const events = (await importEvents()).reverse();
    expect(events).toHaveLength(landed);
    let before: unknown = DEFAULT_IMPORT_POLICY.hosts;
    for (const event of events) {
      const { from, to } = event.metadata as { from: { hosts: unknown }; to: { hosts: unknown } };
      expect(from.hosts).toEqual(before);
      before = to.hosts;
    }
    expect((await importPolicy(repo())).hosts).toEqual(before);
  });

  it("is root's alone to read and change", async () => {
    const user: CurrentUser = { ...root, id: "01NOTROOT00000000000000000", role: "user" };
    await expect(importSettings({ repo: repo() }, { user, ip: null })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(save(base, user)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await importPolicy(repo())).toEqual(DEFAULT_IMPORT_POLICY);
  });

  it("reads damaged stored settings closed: no hosts, no licences, root only, no notes", async () => {
    const at = toDbDate(NOW, t.dialect);
    for (const [key, value] of [
      [IMPORT_KEYS.enabled, "on"],
      [IMPORT_KEYS.who, "everyone"],
      [IMPORT_KEYS.hosts, "{not json"],
      [IMPORT_KEYS.licences, JSON.stringify({ MIT: true })],
      [IMPORT_KEYS.permissionNotes, "maybe"],
    ] as const)
      await t.db
        .insertInto("instance_settings")
        .values({ key, value, updated_by: root.id, updated_at: at })
        .execute();
    expect(await importPolicy(repo())).toEqual({
      enabled: true,
      who: "root",
      hosts: [],
      licences: [],
      permissionNotes: false,
    });
  });
});

describe("who may import (154)", () => {
  const ws = "01WORKSPACE000000000000000";
  const other = "01OTHER0000000000000000000";
  const person = (role: "user" | "moderator" | "admin") => ({
    role: "user" as const,
    workspaces: { [ws]: role },
  });
  const policy = (who: "creators" | "moderators" | "root", enabled = true) => ({
    ...DEFAULT_IMPORT_POLICY,
    enabled,
    who,
  });

  it("follows who: creators, moderators and admins, or root only, in the scope's workspace", () => {
    const cases = [
      ["creators", "user", true],
      ["creators", "moderator", true],
      ["creators", "admin", true],
      ["moderators", "user", false],
      ["moderators", "moderator", true],
      ["moderators", "admin", true],
      ["root", "admin", false],
    ] as const;
    for (const [who, role, allowed] of cases)
      expect(mayImportInto(policy(who), person(role), ws), `${who} ${role}`).toBe(allowed);
  });

  it("never in a workspace the person isn't in, never while off, and always for root while on", () => {
    expect(mayImportInto(policy("creators"), person("admin"), other)).toBe(false);
    expect(mayImportInto(policy("creators", false), person("admin"), ws)).toBe(false);
    expect(mayImportInto(policy("creators"), null, ws)).toBe(false);
    expect(mayImportInto(policy("root"), { role: "root" }, other)).toBe(true);
    expect(mayImportInto(policy("root", false), { role: "root" }, ws)).toBe(false);
  });
});
