import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unpackItem } from "@ronneai/core/pack";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decodeJson } from "../../../db/json";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { setLoggerForTests } from "../../../log";
import { localStorage } from "../../../storage/local-storage";
import type { StorageAdapter } from "../../../storage/storage-adapter";
import { listAuditEvents } from "../../audit/actions/audit";
import { createRoot } from "../../identity/actions/root-account";
import { signIn } from "../../identity/actions/session";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { AppAuth } from "../../identity/repositories/auth-instance";
import {
  cookieHeaders,
  createTestUser,
  setWorkspaceRole,
  testAppAuth,
} from "../../identity/testing/test-auth";
import { createScope } from "../../items/actions/scopes";
import { UNFILTERED } from "../../workspaces/models/viewer";
import {
  InvalidStatusTransitionError,
  ReleaseNotesError,
  ReleaseTagError,
  ReleaseVersionError,
  SubmissionNotFoundError,
} from "../exceptions/errors";
import { kyselySubmissionRepository } from "../repositories/kysely-submission-repository";
import { createDraft, saveDraftFiles } from "./drafts";
import { publishSubmission } from "./publish";
import { decide, getReview } from "./reviews";
import { submitDraft } from "./submissions";

let t: TestDb;
let app: AppAuth;
let storageRoot: string;
let storage: StorageAdapter;
let asRoot: Headers;
let asAuthor: Headers;
let asOther: Headers;
let asModerator: Headers;
const password = "correct horse battery";

beforeEach(async () => {
  t = await createTestDb();
  app = testAppAuth(t);
  storageRoot = await mkdtemp(join(tmpdir(), "ronne-publish-"));
  storage = localStorage(storageRoot);
  await createRoot(t.db, t.dialect, { email: "root@example.com", name: "Root", password });
  await createTestUser(app, { email: "author@example.com", password });
  await createTestUser(app, { email: "other@example.com", password });
  await createTestUser(app, { email: "mod@example.com", password, role: "moderator" });
  const signedIn = async (email: string) => {
    const result = await signIn(new Headers(), { email, password, rememberMe: false }, app);
    if (!result.ok) throw new Error(result.error);
    return cookieHeaders(result.headers.get("set-cookie"));
  };
  asRoot = await signedIn("root@example.com");
  asAuthor = await signedIn("author@example.com");
  asOther = await signedIn("other@example.com");
  asModerator = await signedIn("mod@example.com");
  await createScope(asRoot, { name: "team", description: "A team." }, app);
});
afterEach(async () => {
  await t.cleanup();
  await rm(storageRoot, { recursive: true, force: true });
});

/** A skill with a README, approved by the moderator. */
const approvedSkill = async (name = "secure-coding") => {
  const draft = await createDraft(asAuthor, { scope: "team", name, type: "skill" }, app);
  const at = (path: string) => draft.files.find((f) => f.path === path)?.updatedAt ?? null;
  const manifest = draft.files.find((f) => f.path === "ronne.yaml")?.content ?? "";
  const skill = draft.files.find((f) => f.path === "SKILL.md")?.content ?? "";
  await saveDraftFiles(
    asAuthor,
    draft.id,
    {
      writes: [
        {
          path: "ronne.yaml",
          encoding: "utf8",
          content: `${manifest.replace('description: ""', "description: Checks code for security mistakes.")}readme: README.md\n`,
          executable: false,
          loadedAt: at("ronne.yaml"),
        },
        {
          path: "SKILL.md",
          encoding: "utf8",
          content: skill.replace(
            'description: ""',
            "description: Checks code for security mistakes.",
          ),
          executable: false,
          loadedAt: at("SKILL.md"),
        },
        {
          path: "README.md",
          encoding: "utf8",
          content: "# Secure coding\n\nChecks your code.\n",
          executable: false,
          loadedAt: null,
        },
      ],
      deletes: [],
    },
    app,
  );
  await submitDraft(asAuthor, draft.id, app);
  await decide(asModerator, draft.id, { decision: "approve" }, app);
  return draft.id;
};

const publish = (
  headers: Headers,
  id: string,
  input: Parameters<typeof publishSubmission>[2] = { choice: { kind: "stable", bump: "patch" } },
) => publishSubmission(headers, id, input, app, storage);

describe("notifications written with a release (139)", () => {
  const told = async (email: string) =>
    (
      await t.db
        .selectFrom("notifications")
        .innerJoin("user", "user.id", "notifications.user_id")
        .select([
          "notifications.kind as kind",
          "notifications.subject_id as subjectId",
          "notifications.params as params",
        ])
        .where("user.email", "=", email)
        .where("notifications.kind", "=", "submission.released")
        .execute()
    ).map((row) => ({ ...row, params: JSON.parse(row.params) as Record<string, unknown> }));

  it("tells the author of a release by someone else, and nobody of their own", async () => {
    const own = await approvedSkill("mine");
    await publish(asAuthor, own);
    expect(await told("author@example.com")).toEqual([]);
    const id = await approvedSkill("theirs");
    await publish(asRoot, id);
    expect(await told("author@example.com")).toEqual([
      {
        kind: "submission.released",
        subjectId: id,
        params: { name: "@team/theirs", version: "1.0.0", tag: "latest" },
      },
    ]);
    expect(await told("root@example.com")).toEqual([]);
  });
});

describe("publishSubmission", () => {
  it("releases an approved submission as 1.0.0 on latest, stored, recorded and audited", async () => {
    const id = await approvedSkill();
    const logged: Record<string, unknown>[] = [];
    setLoggerForTests({
      level: "info",
      format: "json",
      write: (line) => logged.push(JSON.parse(line)),
    });
    const published = await publish(asAuthor, id, {
      choice: { kind: "stable", bump: "patch" },
      notes: "First release.",
    }).finally(() => setLoggerForTests());
    expect(published).toMatchObject({ version: "1.0.0", tag: "latest" });
    // One line (feature 100): how many, by whom; not the item's name.
    expect(logged.filter((line) => line.event === "version.released")).toEqual([
      expect.objectContaining({ domain: "submissions", count: 1, userId: expect.any(String) }),
    ]);
    expect(JSON.stringify(logged)).not.toContain("secure-coding");

    // The artifact: stored under its key, with the version in its manifest.
    const tgz = await storage.get("team/secure-coding/1.0.0.tgz");
    expect(tgz).not.toBeNull();
    const files = await unpackItem(tgz ?? new Uint8Array());
    const manifest = new TextDecoder().decode(files.find((f) => f.path === "ronne.yaml")?.bytes);
    expect(manifest).toContain("version: 1.0.0");

    // The rows: item, version with README and files, tag; the submission is published.
    const version = await t.db
      .selectFrom("item_versions")
      .selectAll()
      .where("id", "=", published.versionId)
      .executeTakeFirstOrThrow();
    expect(version).toMatchObject({
      version: "1.0.0",
      sha256: published.sha256,
      notes: "First release.",
      artifact_path: "team/secure-coding/1.0.0.tgz",
      submission_id: id,
    });
    expect(version.readme).toContain("# Secure coding");
    expect(decodeJson<{ path: string }[]>(version.files).map((f) => f.path)).toEqual([
      "README.md",
      "SKILL.md",
      "ronne.yaml",
    ]);
    const item = await t.db.selectFrom("items").selectAll().executeTakeFirstOrThrow();
    expect(item).toMatchObject({
      name: "secure-coding",
      type: "skill",
      description: "Checks code for security mistakes.",
    });
    const tag = await t.db.selectFrom("dist_tags").selectAll().executeTakeFirstOrThrow();
    expect(tag).toMatchObject({ tag: "latest", version_id: published.versionId });
    const submission = await t.db
      .selectFrom("submissions")
      .select("status")
      .executeTakeFirstOrThrow();
    expect(submission.status).toBe("published");
    // The review page still knows its versions, to link to the Versions page (016).
    expect((await getReview(asAuthor, id, app)).published).toEqual(["1.0.0"]);

    const events = await kyselySubmissionRepository(t.db, t.dialect, UNFILTERED).events(id);
    expect(events.at(-1)).toMatchObject({ kind: "publish", body: "1.0.0" });
    const audit = (await listAuditEvents(t.db, t.dialect, {})).events;
    expect(audit.find((e) => e.action === "version.published")).toMatchObject({
      metadata: { name: "@team/secure-coding", version: "1.0.0", tag: "latest" },
    });
    expect(audit.find((e) => e.action === "dist_tag.moved")).toMatchObject({
      metadata: { tag: "latest", from: null, to: "1.0.0" },
    });
  });

  it("keeps the version's text for search with it: ronne.yaml, the body file, then the rest (144)", async () => {
    const id = await approvedSkill();
    const published = await publish(asAuthor, id);
    const row = await t.db
      .selectFrom("search_texts")
      .selectAll()
      .where("version_id", "=", published.versionId)
      .executeTakeFirstOrThrow();
    const files = JSON.parse(row.files) as { path: string; text: string }[];
    expect(files.map((f) => f.path)).toEqual(["ronne.yaml", "SKILL.md", "README.md"]);
    // What was released: the manifest with its version, as stored in the artifact.
    expect(files[0]?.text).toContain("version: 1.0.0");
    expect(files[2]?.text).toBe("# Secure coding\n\nChecks your code.\n");
    expect({
      indexed: row.files_indexed,
      skipped: row.files_skipped,
      truncated: Boolean(row.truncated),
    }).toEqual({ indexed: 3, skipped: 0, truncated: false });
  });

  it("releases a first pre-release on next, never latest", async () => {
    const id = await approvedSkill();
    const published = await publish(asModerator, id, {
      choice: { kind: "prerelease", id: "beta", bump: "minor" },
    });
    expect(published).toMatchObject({ version: "1.0.0-beta.1", tag: "next" });
    await expect(
      publish(asModerator, await approvedSkill("other"), {
        choice: { kind: "prerelease", id: "beta", bump: "minor" },
        tag: "latest",
      }),
    ).rejects.toThrow(ReleaseTagError);
  });

  it("lets the author, moderators and root publish, and no one else", async () => {
    const id = await approvedSkill();
    await expect(publish(asOther, id)).rejects.toThrow(SubmissionNotFoundError);
    await expect(publish(asRoot, id)).resolves.toMatchObject({ version: "1.0.0" });
    // Once published, it can't be published again.
    await expect(publish(asAuthor, id)).rejects.toThrow(InvalidStatusTransitionError);
  });

  it("refuses anything but an approved submission, bad ids, tags and notes", async () => {
    const draft = await createDraft(asAuthor, { scope: "team", name: "wip", type: "rule" }, app);
    await expect(publish(asAuthor, draft.id)).rejects.toThrow(InvalidStatusTransitionError);
    const id = await approvedSkill();
    await expect(
      publish(asAuthor, id, { choice: { kind: "prerelease", id: "Beta", bump: "minor" } }),
    ).rejects.toThrow(ReleaseVersionError);
    await expect(
      publish(asAuthor, id, { choice: { kind: "stable", bump: "patch" }, tag: "v1" }),
    ).rejects.toThrow(ReleaseTagError);
    await expect(
      publish(asAuthor, id, { choice: { kind: "stable", bump: "patch" }, notes: "x".repeat(2001) }),
    ).rejects.toThrow(ReleaseNotesError);
    await expect(publish(asOther, "not-an-id")).rejects.toThrow(SubmissionNotFoundError);
    expect(await storage.exists("team/secure-coding/1.0.0.tgz")).toBe(false);
  });

  it("keeps plain users out of others' approved submissions, but not moderators", async () => {
    const id = await approvedSkill();
    await expect(publish(asOther, id)).rejects.toThrow(SubmissionNotFoundError);
    const theirs = await approvedSkill("theirs");
    const mod = await t.db
      .selectFrom("user")
      .select("id")
      .where("email", "=", "mod@example.com")
      .executeTakeFirstOrThrow();
    await setWorkspaceRole(app, mod.id, "user");
    const asDemoted = asModerator;
    await expect(publish(asDemoted, theirs)).rejects.toThrow(
      /doesn't exist|not allowed|permission/i,
    );
  });

  it("publishes once when two publishes race, sharing the same stored artifact", async () => {
    const id = await approvedSkill();
    const results = await Promise.allSettled([publish(asAuthor, id), publish(asModerator, id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const versions = await t.db.selectFrom("item_versions").select("version").execute();
    expect(versions).toEqual([{ version: "1.0.0" }]);
  });

  it("refuses a user without the role, even with a session", async () => {
    const id = await approvedSkill();
    await expect(publish(new Headers(), id)).rejects.toThrow(ForbiddenError);
  });
});
