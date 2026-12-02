import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { GLOBAL_WORKSPACE_ID } from "../../../db/migrations/0019_workspaces";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { createRoot } from "../../identity/actions/root-account";
import { kyselySubmissionRepository } from "../../submissions/repositories/kysely-submission-repository";
import { UNFILTERED } from "../../workspaces/models/viewer";
import { kyselyItemRepository } from "./kysely-item-repository";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let rootId: string;
let scopeId: string;
beforeEach(async () => {
  t = await createTestDb();
  rootId = (
    await createRoot(t.db, t.dialect, {
      email: "root@acme.com",
      name: "Root",
      password: "correct horse battery",
    })
  ).id;
  scopeId = newId();
  await t.db
    .insertInto("scopes")
    .values({
      id: scopeId,
      name: "team",
      description: "A team.",
      created_by: null,
      created_at: toDbDate(new Date(), t.dialect),
      workspace_id: GLOBAL_WORKSPACE_ID,
    })
    .execute();
});
afterEach(() => t.cleanup());

/** A version released from a submission, imported (with a note or not) or not imported. */
const released = async (imported: "none" | "licensed" | "note" | "relicensed") => {
  const at = toDbDate(new Date(), t.dialect);
  const submissionId = newId();
  await t.db
    .insertInto("submissions")
    .values({
      id: submissionId,
      author_id: rootId,
      scope_id: scopeId,
      name: `pdf-${imported}`,
      type: "skill",
      item_id: null,
      base_version_id: null,
      status: "approved",
      created_at: at,
      updated_at: at,
      submitted_at: at,
    })
    .execute();
  if (imported !== "none") {
    const importedAt = new Date();
    await kyselySubmissionRepository(t.db, t.dialect, UNFILTERED).saveImport({
      id: newId(),
      submissionId,
      sourceUrl: "https://github.com/acme/skills.git",
      sourcePath: "skills/pdf",
      ref: null,
      commit: "a".repeat(40),
      license: imported === "note" ? "NOASSERTION" : "MIT",
      licenseSha256: null,
      licenseSetAside:
        imported === "licensed" ? ["Copyright (c) 2026 Jane Doe", "© Zoë Ñúñez"] : [],
      importedBy: rootId,
      importedAt,
      permission:
        imported === "note" || imported === "relicensed"
          ? {
              from: "Jane",
              how: "email",
              text: "Yes.",
              url: null,
              fileKey: null,
              by: rootId,
              at: importedAt,
            }
          : null,
    });
    // Imported again under a licence the list allows: the old note stays on record, no longer applies.
    if (imported === "relicensed")
      await kyselySubmissionRepository(t.db, t.dialect, UNFILTERED).saveImport({
        id: newId(),
        submissionId,
        sourceUrl: "https://github.com/acme/skills.git",
        sourcePath: "skills/pdf",
        ref: null,
        commit: "b".repeat(40),
        license: "MIT",
        licenseSha256: null,
        licenseSetAside: [],
        importedBy: rootId,
        importedAt: new Date(importedAt.getTime() + 60_000),
        permission: null,
      });
  }
  const items = kyselyItemRepository(t.db, t.dialect, UNFILTERED);
  const itemId = await items.insertItem({
    scopeId,
    name: `pdf-${imported}`,
    type: "skill",
    description: "PDF.",
    ownerId: null,
    createdAt: new Date(),
  });
  return items.insertVersion({
    itemId,
    version: "1.0.0",
    manifest: { name: `@team/pdf-${imported}`, description: "PDF." },
    readme: null,
    files: [],
    notes: null,
    artifactPath: `team/pdf-${imported}.tgz`,
    sha256: "0".repeat(64),
    size: 1,
    publishedBy: rootId,
    publishedAt: new Date(),
    submissionId,
    dependencies: [],
    riskFlags: [],
  });
};

describe("a released version's provenance (154)", () => {
  it("carries the import it was released from, its licence and its note's state", async () => {
    const items = kyselyItemRepository(t.db, t.dialect, UNFILTERED);
    const detail = async (kind: "none" | "licensed" | "note" | "relicensed") =>
      (await items.versionDetail(await released(kind)))?.imported;
    expect(await detail("none")).toBeNull();
    expect(await detail("licensed")).toEqual({
      sourceUrl: "https://github.com/acme/skills.git",
      sourcePath: "skills/pdf",
      commit: "a".repeat(40),
      license: "MIT",
      setAside: ["Copyright (c) 2026 Jane Doe", "© Zoë Ñúñez"],
      permission: "none",
      note: null,
    });
    expect(await detail("note")).toMatchObject({
      permission: "recorded",
      note: { from: "Jane", how: "email", text: "Yes." },
    });
    expect(await detail("relicensed")).toMatchObject({
      commit: "b".repeat(40),
      license: "MIT",
      permission: "none",
      note: null,
    });
  });
});
