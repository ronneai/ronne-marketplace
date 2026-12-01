import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { GLOBAL_WORKSPACE_ID } from "../../../db/migrations/0019_workspaces";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { listAuditEvents } from "../../audit/actions/audit";
import { createRoot } from "../../identity/actions/root-account";
import type { CurrentUser } from "../../identity/models/user";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { kyselySubmissionRepository } from "../../submissions/repositories/kysely-submission-repository";
import { noteApplies } from "../../submissions/repositories/submission-repository";
import { getReview } from "../../submissions/services/review-page";
import { ImportNotAllowedError, ImportPermissionRefusedError } from "../exceptions/errors";
import { importFlags, importPushable } from "../models/import-permission";
import {
  allowImportPush,
  type ImportDeps,
  importPermissionProof,
  withdrawImportPermission,
} from "./imports";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: CurrentUser;
let submissionId: string;
const stored = new Map<string, Uint8Array>();
const storage = {
  put: async (key: string, value: Uint8Array) => {
    stored.set(key, value);
  },
  get: async (key: string) => stored.get(key) ?? null,
  exists: async (key: string) => stored.has(key),
  size: async (key: string) => stored.get(key)?.byteLength ?? null,
  check: async () => {},
};

const deps = (): ImportDeps => ({
  settings: kyselySettingsRepository(t.db, t.dialect),
  drafts: {
    repo: kyselySubmissionRepository(t.db, t.dialect, {
      userId: root.id,
      root: true,
      workspaceIds: [GLOBAL_WORKSPACE_ID],
      privateWorkspaceIds: [],
    }),
  },
  git: { repo: {} as never, authSecret: null, remote: () => ({}) as never },
  dataDir: "/nonexistent",
  limiter: { consume: async () => ({ allowed: true }) },
  previewLimiter: { consume: async () => ({ allowed: true }) },
  storage,
});
const as = (user: CurrentUser) => ({ user, ip: "203.0.113.9" });
const member = (role: "user" | "moderator" | "admin"): CurrentUser => ({
  ...root,
  id: newId(),
  role: "user",
  workspaces: { [GLOBAL_WORKSPACE_ID]: role },
});

/** The provenance of an import of the same draft again: with a note, or under a licence. */
const reimport = async (withNote: boolean) => {
  const at = new Date(Date.now() + 60_000);
  await deps().drafts.repo.saveImport({
    id: newId(),
    submissionId,
    sourceUrl: "https://github.com/acme/skills.git",
    sourcePath: "skills/pdf",
    ref: null,
    commit: "d".repeat(40),
    license: withNote ? "NOASSERTION" : "MIT",
    licenseSha256: null,
    licenseSetAside: [],
    importedBy: root.id,
    importedAt: at,
    permission: withNote
      ? {
          from: "Jane Doe",
          how: "agreement",
          text: "Again.",
          url: null,
          fileKey: null,
          by: root.id,
          at,
        }
      : null,
  });
};

/** A draft imported with root's permission note, its proof stored. */
const importedWithNote = async (fileKey: string | null = "imports/x/proof-1.pdf") => {
  const at = toDbDate(new Date("2026-12-01T12:00:00.000Z"), t.dialect);
  const scopeId = newId();
  await t.db
    .insertInto("scopes")
    .values({
      id: scopeId,
      name: "team",
      description: "A team.",
      created_by: null,
      created_at: at,
      workspace_id: GLOBAL_WORKSPACE_ID,
    })
    .execute();
  submissionId = newId();
  await t.db
    .insertInto("submissions")
    .values({
      id: submissionId,
      author_id: root.id,
      scope_id: scopeId,
      name: "pdf",
      type: "skill",
      item_id: null,
      base_version_id: null,
      status: "draft",
      created_at: at,
      updated_at: at,
      submitted_at: null,
    })
    .execute();
  const importedAt = new Date();
  await deps().drafts.repo.saveImport({
    id: newId(),
    submissionId,
    sourceUrl: "https://github.com/acme/skills.git",
    sourcePath: "skills/pdf",
    ref: null,
    commit: "c".repeat(40),
    license: "NOASSERTION",
    licenseSha256: null,
    licenseSetAside: [],
    importedBy: root.id,
    importedAt,
    permission: {
      from: "Jane Doe",
      how: "email",
      text: "You may use it.",
      url: null,
      fileKey,
      by: root.id,
      at: importedAt,
    },
  });
  if (fileKey) stored.set(fileKey, new TextEncoder().encode("%PDF-1.7\n"));
};

const state = async () => {
  const record = await deps().drafts.repo.importOf(submissionId);
  const s = {
    hasPermission: record ? noteApplies(record) : false,
    withdrawnAt: record?.withdrawnAt ?? null,
    pushAllowedAt: record?.pushAllowedAt ?? null,
  };
  return { flags: importFlags(s), pushable: importPushable(s) };
};

beforeEach(async () => {
  t = await createTestDb();
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@acme.com",
    name: "Root",
    password: "correct horse battery",
  });
  root = { id, email: "root@acme.com", name: "Root", role: "root", workspaces: {} };
  stored.clear();
});
afterEach(() => t.cleanup());

describe("a permission note's life (154)", () => {
  it("flags the draft, keeps it out of a push until root allows it, and audits the choice", async () => {
    await importedWithNote();
    expect(await state()).toEqual({ flags: ["imported", "permission"], pushable: false });
    for (const role of ["user", "moderator", "admin"] as const)
      await expect(allowImportPush(deps(), as(member(role)), submissionId)).rejects.toBeInstanceOf(
        ImportPermissionRefusedError,
      );
    await allowImportPush(deps(), as(root), submissionId);
    expect(await state()).toEqual({ flags: ["imported", "permission"], pushable: true });
    const events = (await listAuditEvents(t.db, t.dialect, { size: 50 })).events;
    expect(events.filter((e) => e.action === "item.import_push_allowed")).toHaveLength(1);
  });

  it("is withdrawn by root alone, flagged so, never pushed again, and audited", async () => {
    await importedWithNote();
    await allowImportPush(deps(), as(root), submissionId);
    await expect(
      withdrawImportPermission(deps(), as(member("admin")), submissionId),
    ).rejects.toBeInstanceOf(ImportPermissionRefusedError);
    await withdrawImportPermission(deps(), as(root), submissionId);
    expect(await state()).toEqual({
      flags: ["imported", "permission_withdrawn"],
      pushable: false,
    });
    // Withdrawn stays withdrawn: allowing a push again is refused, withdrawing again changes nothing.
    await expect(allowImportPush(deps(), as(root), submissionId)).rejects.toBeInstanceOf(
      ImportPermissionRefusedError,
    );
    await withdrawImportPermission(deps(), as(root), submissionId);
    const events = (await listAuditEvents(t.db, t.dialect, { size: 50 })).events;
    expect(events.filter((e) => e.action === "item.import_permission_withdrawn")).toHaveLength(1);
  });

  it("shows the proof to root and the workspace's moderators and admins, to nobody else", async () => {
    await importedWithNote();
    expect((await importPermissionProof(deps(), as(root), submissionId))?.extension).toBe("pdf");
    for (const role of ["moderator", "admin"] as const)
      expect(
        (await importPermissionProof(deps(), as(member(role)), submissionId))?.extension,
        role,
      ).toBe("pdf");
    await expect(
      importPermissionProof(deps(), as(member("user")), submissionId),
    ).rejects.toBeInstanceOf(ImportNotAllowedError);
    await expect(
      importPermissionProof(deps(), { user: null, ip: null }, submissionId),
    ).rejects.toBeInstanceOf(ImportNotAllowedError);
  });

  it("puts the flags on the review page's data, through getReview", async () => {
    await importedWithNote();
    const review = (who = as(root), scanGate?: Parameters<typeof getReview>[0]["scanGate"]) =>
      getReview({ repo: deps().drafts.repo, ...(scanGate ? { scanGate } : {}) }, who, submissionId);
    expect((await review()).importFlags).toEqual(["imported", "permission"]);
    // Root alone is offered Withdraw, while a note applies; the moderators read the proof.
    // (Moderators review it once it's submitted: a draft is its author's.)
    await t.db
      .updateTable("submissions")
      .set({ status: "submitted" })
      .where("id", "=", submissionId)
      .execute();
    expect((await review()).imported).toMatchObject({ canWithdraw: true, canReadProof: true });
    expect((await review(as(member("moderator")))).imported).toMatchObject({
      canWithdraw: false,
      canReadProof: true,
    });
    // The scan off, or not looking at skills: the flag says it wasn't scanned.
    expect(
      (await review(as(root), { enabled: false, types: ["skill"], blockScore: null })).imported,
    ).toMatchObject({ notScanned: "off" });
    expect(
      (await review(as(root), { enabled: false, types: [], blockScore: null })).imported,
    ).toMatchObject({ notScanned: "off" });
    expect(
      (await review(as(root), { enabled: true, types: ["skill"], blockScore: null })).imported,
    ).toMatchObject({ notScanned: null });
    expect(
      (await review(as(root), { enabled: true, types: ["agent"], blockScore: null })).imported,
    ).toMatchObject({ notScanned: "type" });
    await withdrawImportPermission(deps(), as(root), submissionId);
    expect((await review()).importFlags).toEqual(["imported", "permission_withdrawn"]);
    expect((await review()).imported).toMatchObject({ canWithdraw: false });
  });

  it("keeps the note and its withdrawal on record when the source gains a licence", async () => {
    await importedWithNote();
    await withdrawImportPermission(deps(), as(root), submissionId);
    await reimport(false);
    const record = await deps().drafts.repo.importOf(submissionId);
    expect(record?.permission?.from).toBe("Jane Doe");
    expect(record?.withdrawnAt).toBeInstanceOf(Date);
    expect(record?.license).toBe("MIT");
    // Licensed now: *Imported* only, and followed like any other (the note is history).
    expect(await state()).toEqual({ flags: ["imported"], pushable: true });
    await expect(allowImportPush(deps(), as(root), submissionId)).rejects.toBeInstanceOf(
      ImportPermissionRefusedError,
    );
  });

  it("starts afresh with a new note, which covers only the commit it was given for", async () => {
    await importedWithNote();
    await allowImportPush(deps(), as(root), submissionId);
    await withdrawImportPermission(deps(), as(root), submissionId);
    await reimport(true);
    const record = await deps().drafts.repo.importOf(submissionId);
    expect(record?.permission?.how).toBe("agreement");
    expect(record?.withdrawnAt).toBeNull();
    expect(record?.pushAllowedAt).toBeNull();
    expect(await state()).toEqual({ flags: ["imported", "permission"], pushable: false });
  });

  it("refuses to withdraw or allow a push on a note that no longer applies", async () => {
    await importedWithNote();
    await reimport(false);
    await expect(withdrawImportPermission(deps(), as(root), submissionId)).rejects.toBeInstanceOf(
      ImportPermissionRefusedError,
    );
    await expect(allowImportPush(deps(), as(root), submissionId)).rejects.toBeInstanceOf(
      ImportPermissionRefusedError,
    );
    const record = await deps().drafts.repo.importOf(submissionId);
    expect(record?.withdrawnAt).toBeNull();
    expect(record?.pushAllowedAt).toBeNull();
  });
});
