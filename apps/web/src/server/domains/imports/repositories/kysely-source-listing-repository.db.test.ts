import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { GitRemote } from "../../../git/git-remote";
import { kyselyGitRepositoryRepository } from "../../git/repositories/kysely-git-repository-repository";
import {
  addGitRepository,
  type GitDeps,
  type GitRepositoryInput,
  removeGitRepository,
  updateGitRepository,
} from "../../git/services/git-repositories";
import { createRoot } from "../../identity/actions/root-account";
import type { CurrentUser } from "../../identity/models/user";
import { type ListedItem, type ReadFor, SOURCE_READ_ERRORS } from "../models/source-listing";
import { kyselySourceListingRepository } from "./kysely-source-listing-repository";
import type { SourceListingRepository } from "./source-listing-repository";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: CurrentUser;
let git: GitDeps;
let listings: SourceListingRepository;
const at = new Date("2026-12-02T10:42:00.000Z");
const later = new Date("2026-12-02T11:00:00.000Z");
const fakeRemote = (): GitRemote => ({
  listRefs: async () => [],
  checkout: async () => ({ created: false }),
  commitAll: async () => null,
  push: async () => {},
  snapshot: async () => ({ ref: "", commit: "", entries: [] }),
});
const actor = () => ({ user: root, ip: "203.0.113.9" });
const input = (extra: Partial<GitRepositoryInput> = {}): GitRepositoryInput => ({
  name: "skills",
  url: "https://github.com/acme/skills.git",
  use: "read",
  token: "github_pat_SECRET_0123456789abcdef",
  ...extra,
});
const item = (name: string): ListedItem => ({
  key: `skill:skills/${name}`,
  type: "skill",
  format: "agent-skills",
  path: `skills/${name}`,
  plugin: null,
  name,
  needsDescription: false,
  fingerprint: "f".repeat(64),
  licence: {
    from: "repository",
    expression: { kind: "id", id: "MIT" },
    unknown: [],
    sha256: "a".repeat(64),
    setAside: [{ path: "LICENSE", lines: ["Copyright (c) 2026 Acme"] }],
  },
});
const readFor = (extra: Partial<ReadFor> = {}): ReadFor => ({
  url: "https://github.com/acme/skills.git",
  hostKind: "github",
  branch: "main",
  ...extra,
});

let repositoryId: string;
beforeEach(async () => {
  t = await createTestDb();
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: "correct horse battery",
  });
  root = { id, email: "root@example.com", name: "Root", role: "root", workspaces: {} };
  git = {
    repo: kyselyGitRepositoryRepository(t.db, t.dialect),
    authSecret: "test-secret-test-secret-test-secret-00",
    remote: fakeRemote,
    now: () => at,
  };
  listings = kyselySourceListingRepository(t.db, t.dialect);
  repositoryId = (await addGitRepository(git, actor(), input())).id;
});
afterEach(() => t.cleanup());

const saveOne = async (items = [item("pdf")], commit = "c".repeat(40)) =>
  listings.saveRead(repositoryId, { commit, items, readBy: root.id, at }, readFor());

describe("import source listings (201)", () => {
  it("saves a read and reads it back as written", async () => {
    expect(await listings.byRepository(repositoryId)).toBeNull();
    expect(await saveOne([item("pdf"), item("docx")])).toBe(true);
    expect(await listings.byRepository(repositoryId)).toEqual({
      repositoryId,
      commit: "c".repeat(40),
      readAt: at,
      readBy: root.id,
      items: [item("pdf"), item("docx")],
      lastError: null,
      lastErrorAt: null,
    });
    expect(await listings.all()).toHaveLength(1);
  });

  it("replaces the last read with the next", async () => {
    await saveOne([item("pdf")]);
    await listings.saveRead(
      repositoryId,
      { commit: "d".repeat(40), items: [item("xlsx")], readBy: root.id, at: later },
      readFor(),
    );
    const listing = await listings.byRepository(repositoryId);
    expect(listing).toMatchObject({ commit: "d".repeat(40), readAt: later, items: [item("xlsx")] });
    expect(await listings.all()).toHaveLength(1);
  });

  it("keeps a failed read beside the last listing, and clears it on the next that works", async () => {
    await saveOne();
    expect(await listings.saveError(repositoryId, "refused", later, readFor())).toBe(true);
    expect(await listings.byRepository(repositoryId)).toMatchObject({
      commit: "c".repeat(40),
      readAt: at,
      items: [item("pdf")],
      lastError: "refused",
      lastErrorAt: later,
    });
    await saveOne();
    expect(await listings.byRepository(repositoryId)).toMatchObject({
      lastError: null,
      lastErrorAt: null,
    });
  });

  it("keeps a failed first read with no listing", async () => {
    await listings.saveError(repositoryId, "unreachable", at, readFor());
    expect(await listings.byRepository(repositoryId)).toEqual({
      repositoryId,
      commit: null,
      readAt: null,
      readBy: null,
      items: null,
      lastError: "unreachable",
      lastErrorAt: at,
    });
  });

  it.each([
    ["URL", readFor({ url: "https://github.com/acme/other.git" })],
    ["URL in another case", readFor({ url: "https://github.com/ACME/skills.git" })],
    ["host kind", readFor({ hostKind: "other" })],
    ["branch", readFor({ branch: "next" })],
    ["branch in another case", readFor({ branch: "Main" })],
  ])("keeps nothing read for another %s", async (_what, other) => {
    const read = { commit: "c".repeat(40), items: [item("pdf")], readBy: root.id, at };
    expect(await listings.saveRead(repositoryId, read, other)).toBe(false);
    expect(await listings.saveError(repositoryId, "refused", at, other)).toBe(false);
    expect(await listings.byRepository(repositoryId)).toBeNull();
  });

  it("keeps nothing for a repository that's gone", async () => {
    const read = { commit: "c".repeat(40), items: [], readBy: root.id, at };
    expect(await listings.saveRead("01NOPE00000000000000000000", read, readFor())).toBe(false);
    expect(await listings.all()).toEqual([]);
  });

  it.each([
    ["URL", { url: "https://github.com/acme/other.git" }],
    ["host kind", { hostKind: "other" }],
    ["branch", { branch: "next" }],
  ])("forgets the listing when the repository's %s changes", async (_what, change) => {
    await saveOne();
    await updateGitRepository(git, actor(), repositoryId, input({ token: "", ...change }));
    expect(await listings.byRepository(repositoryId)).toBeNull();
  });

  it("forgets the listing when the repository loses the Read use", async () => {
    await saveOne();
    await updateGitRepository(git, actor(), repositoryId, input({ token: "", use: "push" }));
    expect(await listings.byRepository(repositoryId)).toBeNull();
  });

  it("keeps nothing read before the repository lost the Read use", async () => {
    await updateGitRepository(git, actor(), repositoryId, input({ token: "", use: "push" }));
    expect(await saveOne()).toBe(false);
    expect(await listings.saveError(repositoryId, "refused", at, readFor())).toBe(false);
    expect(await listings.byRepository(repositoryId)).toBeNull();
  });

  it("reads a failed read's code it doesn't know as none", async () => {
    await saveOne();
    await t.db
      .updateTable("import_source_listings")
      .set({ last_error: "Imports can't fetch" })
      .execute();
    expect(await listings.byRepository(repositoryId)).toMatchObject({ lastError: null });
  });

  it("keeps every failed read's code, the longest included, on every database", async () => {
    for (const code of SOURCE_READ_ERRORS) {
      expect(await listings.saveError(repositoryId, code, at, readFor())).toBe(true);
      expect((await listings.byRepository(repositoryId))?.lastError).toBe(code);
    }
  });

  it.each([
    ["name", { name: "renamed" }],
    ["token", { token: "github_pat_OTHER_0123456789abcdef" }],
    ["use", { use: "both" }],
  ])("keeps the listing when only the repository's %s changes", async (_what, change) => {
    await saveOne();
    await updateGitRepository(git, actor(), repositoryId, input({ token: "", ...change }));
    expect(await listings.byRepository(repositoryId)).toMatchObject({ commit: "c".repeat(40) });
  });

  it("deletes the listing with the repository", async () => {
    await saveOne();
    await removeGitRepository(git, actor(), repositoryId);
    expect(await listings.byRepository(repositoryId)).toBeNull();
    expect(await t.db.selectFrom("import_source_listings").selectAll().execute()).toEqual([]);
  });
});
