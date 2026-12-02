import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../dates";
import { newId } from "../ids";
import { foreignKeys } from "../testing/foreign-keys";
import { createTestDb, type TestDb } from "../testing/test-db";
import { GLOBAL_WORKSPACE_ID } from "./0019_workspaces";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let userId: string;
let scopeId: string;
beforeEach(async () => {
  t = await createTestDb();
  userId = newId();
  await t.db
    .insertInto("user")
    .values({
      id: userId,
      name: "Root",
      email: `${userId.toLowerCase()}@acme.example`,
      email_verified: 1,
      image: null,
      created_at: now(),
      updated_at: now(),
      disabled_at: null,
    })
    .execute();
  scopeId = newId();
  await t.db
    .insertInto("scopes")
    .values({
      id: scopeId,
      name: "team",
      description: "A team.",
      created_by: null,
      created_at: now(),
      workspace_id: GLOBAL_WORKSPACE_ID,
    })
    .execute();
});
afterEach(() => t.cleanup());

const now = () => toDbDate(new Date("2026-12-01T12:00:00.000Z"), t.dialect);

const insertSubmission = async () => {
  const id = newId();
  await t.db
    .insertInto("submissions")
    .values({
      id,
      author_id: userId,
      scope_id: scopeId,
      name: "pdf",
      type: "skill",
      item_id: null,
      base_version_id: null,
      status: "draft",
      created_at: now(),
      updated_at: now(),
      submitted_at: null,
    })
    .execute();
  return id;
};

const row = (submissionId: string) => ({
  id: newId(),
  submission_id: submissionId,
  version_id: null,
  source_url: "https://github.com/acme/skills.git",
  source_path: "skills/pdf",
  ref: "main",
  source_commit: "3f2a9c1e0b6d4a7f8c9e1d2b3a4f5e6d7c8b9a0f",
  // 0052 (201): the item's own files' sha256.
  source_fingerprint: "b".repeat(64),
  license: "MIT",
  license_sha256: "a".repeat(64),
  license_set_aside: JSON.stringify(["Copyright (c) 2026 Jane Doe"]),
  imported_by: userId,
  imported_at: now(),
  permission_from: null,
  permission_how: null,
  permission_text: null,
  permission_url: null,
  permission_file_key: null,
  permission_by: null,
  permission_at: null,
  permission_withdrawn_at: null,
  push_allowed_at: null,
});

describe("0050_item_imports", () => {
  it("keeps a draft's provenance, every field read back as written", async () => {
    const submission = await insertSubmission();
    const written = row(submission);
    await t.db.insertInto("item_imports").values(written).execute();
    const read = await t.db
      .selectFrom("item_imports")
      .selectAll()
      .where("id", "=", written.id)
      .executeTakeFirstOrThrow();
    expect({ ...read, imported_at: null }).toEqual({ ...written, imported_at: null });
  });

  it("keeps a permission note, with a long text, for an item without a licence", async () => {
    const submission = await insertSubmission();
    const written = {
      ...row(submission),
      license: null,
      license_sha256: null,
      license_set_aside: null,
      permission_from: "Jane Doe",
      permission_how: "email",
      permission_text: "You may use it. ".repeat(2000),
      permission_url: `https://acme.example/${"p".repeat(1500)}`,
      permission_file_key: `imports/${newId()}.pdf`,
      permission_by: userId,
      permission_at: now(),
    };
    await t.db.insertInto("item_imports").values(written).execute();
    const read = await t.db
      .selectFrom("item_imports")
      .select(["permission_text", "permission_url", "license"])
      .where("id", "=", written.id)
      .executeTakeFirstOrThrow();
    expect(read).toEqual({
      permission_text: written.permission_text,
      permission_url: written.permission_url,
      license: null,
    });
  });

  it("allows one import row per draft", async () => {
    const submission = await insertSubmission();
    await t.db.insertInto("item_imports").values(row(submission)).execute();
    await expect(
      t.db.insertInto("item_imports").values(row(submission)).execute(),
    ).rejects.toThrow();
  });

  it("goes with its draft, and outlives the people who made it", async () => {
    const keys = await foreignKeys(t.db, t.dialect, ["item_imports"]);
    expect(
      keys.sort((a, b) =>
        `${a.references}${a.onDelete}`.localeCompare(`${b.references}${b.onDelete}`),
      ),
    ).toEqual([
      { table: "item_imports", references: "item_versions", onDelete: "SET NULL" },
      { table: "item_imports", references: "submissions", onDelete: "CASCADE" },
      { table: "item_imports", references: "user", onDelete: "SET NULL" },
      { table: "item_imports", references: "user", onDelete: "SET NULL" },
    ]);
    const submission = await insertSubmission();
    await t.db.insertInto("item_imports").values(row(submission)).execute();
    await t.db.deleteFrom("submissions").where("id", "=", submission).execute();
    const left = await t.db.selectFrom("item_imports").select("id").execute();
    expect(left).toEqual([]);
  });
});
