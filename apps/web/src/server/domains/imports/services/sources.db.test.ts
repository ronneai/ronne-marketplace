import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { GLOBAL_WORKSPACE_ID } from "../../../db/migrations/0019_workspaces";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { GitRemoteError, type GitSnapshot } from "../../../git/git-remote";
import { kyselyGitRepositoryRepository } from "../../git/repositories/kysely-git-repository-repository";
import { addGitRepository, updateGitRepository } from "../../git/services/git-repositories";
import { createRoot } from "../../identity/actions/root-account";
import type { CurrentUser } from "../../identity/models/user";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { setImportPolicy } from "../../settings/services/imports";
import { kyselySubmissionRepository } from "../../submissions/repositories/kysely-submission-repository";
import {
  ImportNotAllowedError,
  ImportRateLimitedError,
  ImportSourceChangedError,
  ImportSourceNotFoundError,
  ImportsOffError,
} from "../exceptions/errors";
import { kyselySourceListingRepository } from "../repositories/kysely-source-listing-repository";
import { importItems } from "./imports";
import {
  HANDOFF_MAX_ITEMS,
  refreshSource,
  type SourceDeps,
  sourceHandoff,
  sourcePage,
  sourcesPage,
} from "./sources";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
// The repository is a fake git remote: what it holds is `files`, read at `commit`.
const URL_ = "https://github.com/acme/skills.git";
const AUTH_SECRET = "a-test-secret-of-at-least-thirty-two-characters!!";
const MIT = `MIT License

Copyright (c) 2026 Jane Doe

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
const skill = (name: string, licence?: string, body = "Use it.") =>
  `---\nname: ${name}\ndescription: Does ${name}.\n${licence ? `license: ${licence}\n` : ""}---\n# ${name}\n\n${body}\n`;

let t: TestDb;
let root: CurrentUser;
let member: CurrentUser;
let other: CurrentUser;
let files: Record<string, string>;
let commit: number;
let snapshots: number;
let failWith: GitRemoteError | null;
let hold: Promise<void> | null;
let looks: boolean;
let repositoryId: string;
let dataDir: string;

const snapshot = async (): Promise<GitSnapshot> => {
  snapshots += 1;
  if (hold) await hold;
  if (failWith) throw failWith;
  return {
    ref: "refs/heads/main",
    commit: String(commit).padStart(40, "0"),
    entries: Object.entries(files)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([path, content]) => ({
        path,
        kind: "file" as const,
        bytes: new TextEncoder().encode(content),
        executable: false,
      })),
  };
};

const git = () => ({
  repo: kyselyGitRepositoryRepository(t.db, t.dialect),
  authSecret: AUTH_SECRET,
  remote: () => ({
    listRefs: async () => [],
    checkout: async () => ({ created: false }),
    commitAll: async () => null,
    push: async () => {},
    snapshot,
  }),
  now: () => new Date(),
});

const deps = (user: CurrentUser = root): SourceDeps => ({
  settings: kyselySettingsRepository(t.db, t.dialect),
  drafts: {
    repo: kyselySubmissionRepository(t.db, t.dialect, {
      userId: user.id,
      root: user.role === "root",
      workspaceIds: [GLOBAL_WORKSPACE_ID],
      privateWorkspaceIds: [],
    }),
  },
  git: git(),
  dataDir,
  limiter: { consume: async () => ({ allowed: true }) },
  previewLimiter: { consume: async () => ({ allowed: looks }) },
  listings: kyselySourceListingRepository(t.db, t.dialect),
});
const as = (user: CurrentUser) => ({ user, ip: "203.0.113.9" });

const policy = (
  over: { licences?: string; enabled?: boolean; hosts?: string; who?: string } = {},
) =>
  setImportPolicy({ repo: kyselySettingsRepository(t.db, t.dialect) }, as(root), {
    enabled: over.enabled ?? true,
    who: over.who ?? "creators",
    hosts: over.hosts ?? "github.com",
    licences: over.licences ?? "MIT",
    permissionNotes: true,
  });

const person = async (email: string): Promise<CurrentUser> => {
  const id = newId();
  const now = toDbDate(new Date(), t.dialect);
  await t.db
    .insertInto("user")
    .values({
      id,
      name: email,
      email,
      email_verified: 0,
      image: null,
      created_at: now,
      updated_at: now,
      disabled_at: null,
    })
    .execute();
  return { id, email, name: email, role: "user", workspaces: { [GLOBAL_WORKSPACE_ID]: "user" } };
};

beforeEach(async () => {
  t = await createTestDb();
  dataDir = await mkdtemp(join(tmpdir(), "ronne-sources-"));
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@acme.com",
    name: "Root",
    password: "correct horse battery",
  });
  root = { id, email: "root@acme.com", name: "Root", role: "root", workspaces: {} };
  member = await person("member@acme.com");
  other = await person("other@acme.com");
  await t.db
    .insertInto("scopes")
    .values({
      id: newId(),
      name: "team",
      description: "A team.",
      created_by: null,
      created_at: toDbDate(new Date(), t.dialect),
      workspace_id: GLOBAL_WORKSPACE_ID,
    })
    .execute();
  files = {
    LICENSE: MIT,
    "skills/pdf/SKILL.md": skill("pdf"),
    "skills/docx/SKILL.md": skill("docx"),
    "skills/xlsx/SKILL.md": skill("xlsx", "Apache-2.0"),
  };
  commit = 1;
  snapshots = 0;
  failWith = null;
  hold = null;
  looks = true;
  await policy();
  repositoryId = (
    await addGitRepository(git(), as(root), { name: "skills", url: URL_, use: "read" })
  ).id;
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await t.cleanup();
});

const rowOf = async (key: string, user = member) =>
  (await sourcePage(deps(user), as(user), repositoryId)).rows.find((row) => row.key === key);

const importAs = async (user: CurrentUser, keys: string[], name?: string) => {
  const page = await sourcePage(deps(user), as(user), repositoryId);
  return importItems(deps(user), as(user), {
    repository: repositoryId,
    commit: page.source.commit ?? "",
    scope: "team",
    items: keys.map((key) => ({
      key,
      name: name ?? key.split("/").pop() ?? "x",
      description: "Imported for a test.",
    })),
  });
};

describe("import sources (201)", () => {
  it("lists the read repositories by name, not the push-only ones, with no counts before a read", async () => {
    await addGitRepository(git(), as(root), {
      name: "archive",
      url: "https://github.com/acme/archive.git",
      use: "both",
    });
    await addGitRepository(git(), as(root), {
      name: "mirror",
      url: "https://github.com/acme/mirror.git",
      use: "push",
    });
    const view = await sourcesPage(deps(member), as(member));
    expect(view.root).toBe(false);
    expect(view.sources.map((source) => source.name)).toEqual(["archive", "skills"]);
    expect(view.sources[1]).toMatchObject({
      id: repositoryId,
      host: "github.com",
      path: "/acme/skills.git",
      webUrl: "https://github.com/acme/skills",
      branch: "main",
      readAt: null,
      commit: null,
      counts: null,
    });
    expect(snapshots).toBe(0);
  });

  it("reads a source when first opened, then shows the stored listing without fetching", async () => {
    const first = await sourcePage(deps(member), as(member), repositoryId);
    expect(snapshots).toBe(1);
    expect(first.source.commit).toBe("1".padStart(40, "0"));
    expect(first.rows.map((row) => row.path)).toEqual(["skills/docx", "skills/pdf", "skills/xlsx"]);
    // Each item links to itself on GitHub, at the source's branch (201).
    expect(first.rows[1]?.webUrl).toBe("https://github.com/acme/skills/tree/main/skills/pdf");
    files["skills/csv/SKILL.md"] = skill("csv");
    commit = 2;
    const again = await sourcePage(deps(member), as(member), repositoryId);
    expect(snapshots).toBe(1);
    expect(again.rows).toHaveLength(3);
    const counts = (await sourcesPage(deps(member), as(member))).sources[0]?.counts;
    expect(counts).toEqual({ total: 3, byType: { skill: 3 }, importable: 2, imported: 0 });
  });

  it("gives each item its licence and state, and root sees what a permission note would let in", async () => {
    files["skills/raw/SKILL.md"] = skill("raw");
    delete files.LICENSE;
    files["skills/pdf/LICENSE"] = MIT;
    const pdf = await rowOf("skill:skills/pdf");
    expect(pdf).toMatchObject({
      state: "can",
      selectable: true,
      verdict: { importable: true, license: "MIT" },
    });
    expect(pdf?.verdict).toMatchObject({
      setAside: [{ path: "LICENSE", lines: ["Copyright (c) 2026 Jane Doe"] }],
    });
    const raw = await rowOf("skill:skills/raw");
    expect(raw).toMatchObject({
      state: "cant",
      selectable: false,
      noteWouldAdmit: false,
      verdict: { importable: false, reason: "none" },
    });
    expect(await rowOf("skill:skills/xlsx")).toMatchObject({
      state: "cant",
      verdict: { importable: false, reason: "not-listed", license: "Apache-2.0" },
    });
    expect(await rowOf("skill:skills/raw", root)).toMatchObject({
      state: "cant",
      noteWouldAdmit: true,
      selectable: true,
    });
  });

  it("follows the licence list as it is at each view, without fetching", async () => {
    expect((await rowOf("skill:skills/xlsx"))?.state).toBe("cant");
    await policy({ licences: "MIT, Apache-2.0" });
    expect((await rowOf("skill:skills/xlsx"))?.state).toBe("can");
    await policy({ licences: "Apache-2.0" });
    expect((await rowOf("skill:skills/pdf"))?.state).toBe("cant");
    expect(snapshots).toBe(1);
  });

  it("shows an import with its draft, and Changed at the source only when the item's own files change", async () => {
    await importAs(member, ["skill:skills/pdf"]);
    const imported = await rowOf("skill:skills/pdf");
    expect(imported).toMatchObject({
      state: "imported",
      changed: false,
      imports: [{ workspace: "global", scope: "team", name: "pdf", status: "draft", item: null }],
    });
    // Another item moves: the repository's commit changes, this item's files don't.
    files["skills/docx/SKILL.md"] = skill("docx", undefined, "Changed.");
    commit = 2;
    await refreshSource(deps(member), as(member), repositoryId);
    expect((await rowOf("skill:skills/pdf"))?.changed).toBe(false);
    // Now its own file.
    files["skills/pdf/SKILL.md"] = skill("pdf", undefined, "Changed.");
    commit = 3;
    await refreshSource(deps(member), as(member), repositoryId);
    const changed = await rowOf("skill:skills/pdf");
    expect(changed).toMatchObject({ state: "imported", changed: true });
    const view = await sourcePage(deps(member), as(member), repositoryId, { state: "changed" });
    expect(view.rows.map((row) => row.key)).toEqual(["skill:skills/pdf"]);
    expect(view.facets.states).toEqual({ can: 1, cant: 1, imported: 1, changed: 1 });
  });

  it("shows another person's draft to no one else, and their submitted one to whoever may review it", async () => {
    const [made] = await importAs(other, ["skill:skills/pdf"]);
    expect((await rowOf("skill:skills/pdf", member))?.state).toBe("can");
    expect((await rowOf("skill:skills/pdf", root))?.state).toBe("can");
    expect((await rowOf("skill:skills/pdf", other))?.state).toBe("imported");
    await t.db
      .updateTable("submissions")
      .set({ status: "submitted" })
      .where("id", "=", made?.draft.draft.id ?? "")
      .execute();
    expect((await rowOf("skill:skills/pdf", member))?.state).toBe("can");
    expect((await rowOf("skill:skills/pdf", root))?.state).toBe("imported");
  });

  it("puts imports of paths the source no longer has under No longer in the repository", async () => {
    await importAs(member, ["skill:skills/pdf"]);
    delete files["skills/pdf/SKILL.md"];
    commit = 2;
    await refreshSource(deps(member), as(member), repositoryId);
    const view = await sourcePage(deps(member), as(member), repositoryId);
    expect(view.rows.map((row) => row.key)).toEqual(["skill:skills/docx", "skill:skills/xlsx"]);
    expect(view.gone).toEqual([
      expect.objectContaining({ sourcePath: "skills/pdf", name: "pdf", changed: false }),
    ]);
    expect(
      (await sourcePage(deps(member), as(member), repositoryId, { state: "can" })).gone,
    ).toEqual([]);
  });

  it("matches an MCP server's import by its name in the config", async () => {
    files[".claude-plugin/marketplace.json"] = JSON.stringify({
      name: "acme",
      owner: { name: "Acme" },
      plugins: [{ name: "gh", source: "./plugins/gh" }],
    });
    files["plugins/gh/.claude-plugin/plugin.json"] = JSON.stringify({ name: "gh" });
    files["plugins/gh/.mcp.json"] = JSON.stringify({ mcpServers: { github: { command: "npx" } } });
    const view = await sourcePage(deps(member), as(member), repositoryId, { type: "mcp-server" });
    expect(view.rows.map((row) => row.key)).toEqual(["mcp-server:plugins/gh/.mcp.json#github"]);
    await importAs(member, ["mcp-server:plugins/gh/.mcp.json#github"], "github");
    expect(await t.db.selectFrom("item_imports").select("source_path").execute()).toEqual([
      { source_path: "plugins/gh/.mcp.json#github" },
    ]);
    expect((await rowOf("mcp-server:plugins/gh/.mcp.json#github"))?.state).toBe("imported");
  });

  it("marks an MCP server changed only when its own entry changes, not a sibling's", async () => {
    files[".claude-plugin/marketplace.json"] = JSON.stringify({
      name: "acme",
      owner: { name: "Acme" },
      plugins: [{ name: "gh", source: "./plugins/gh" }],
    });
    files["plugins/gh/.claude-plugin/plugin.json"] = JSON.stringify({ name: "gh" });
    const config = (github: unknown, jira: unknown) =>
      JSON.stringify({ mcpServers: { github, jira } });
    files["plugins/gh/.mcp.json"] = config({ command: "npx", args: ["a"] }, { command: "jira" });
    await importAs(member, ["mcp-server:plugins/gh/.mcp.json#github"], "github");
    // The sibling changes, and the keys come in another order: not this server.
    files["plugins/gh/.mcp.json"] = JSON.stringify({
      mcpServers: {
        jira: { command: "jira", args: ["x"] },
        github: { args: ["a"], command: "npx" },
      },
    });
    commit = 2;
    await refreshSource(deps(member), as(member), repositoryId);
    expect((await rowOf("mcp-server:plugins/gh/.mcp.json#github"))?.changed).toBe(false);
    files["plugins/gh/.mcp.json"] = config({ command: "npx", args: ["b"] }, { command: "jira" });
    commit = 3;
    await refreshSource(deps(member), as(member), repositoryId);
    expect((await rowOf("mcp-server:plugins/gh/.mcp.json#github"))?.changed).toBe(true);
  });

  it("imports an MCP server written in a plugin manifest's mcpServers list, and marks it changed", async () => {
    files[".claude-plugin/marketplace.json"] = JSON.stringify({
      name: "acme",
      owner: { name: "Acme" },
      plugins: [{ name: "gh", source: "./plugins/gh" }],
    });
    const manifest = (args: string[]) =>
      JSON.stringify({ name: "gh", mcpServers: [{ github: { command: "npx", args } }] });
    files["plugins/gh/.claude-plugin/plugin.json"] = manifest(["a"]);
    const key = "mcp-server:plugins/gh/.claude-plugin/plugin.json#github";
    expect((await rowOf(key))?.state).toBe("can");
    await importAs(member, [key], "github");
    files["plugins/gh/.claude-plugin/plugin.json"] = manifest(["b"]);
    commit = 2;
    await refreshSource(deps(member), as(member), repositoryId);
    expect((await rowOf(key))?.changed).toBe(true);
  });

  it("marks an MCP server changed when its config falls back to servers", async () => {
    files[".claude-plugin/marketplace.json"] = JSON.stringify({
      name: "acme",
      owner: { name: "Acme" },
      plugins: [{ name: "gh", source: "./plugins/gh" }],
    });
    files["plugins/gh/.claude-plugin/plugin.json"] = JSON.stringify({ name: "gh" });
    const config = (args: string[]) =>
      JSON.stringify({ mcpServers: "elsewhere", servers: { github: { command: "npx", args } } });
    files["plugins/gh/.mcp.json"] = config(["a"]);
    const key = "mcp-server:plugins/gh/.mcp.json#github";
    expect((await rowOf(key))?.state).toBe("can");
    await importAs(member, [key], "github");
    files["plugins/gh/.mcp.json"] = config(["b"]);
    commit = 2;
    await refreshSource(deps(member), as(member), repositoryId);
    expect((await rowOf(key))?.changed).toBe(true);
  });

  it("keeps two registrations of one URL apart: an import shows on its own branch's source only", async () => {
    const dev = (
      await addGitRepository(git(), as(root), {
        name: "skills-dev",
        url: URL_,
        branch: "dev",
        use: "read",
      })
    ).id;
    await importAs(member, ["skill:skills/pdf"]);
    expect(await t.db.selectFrom("item_imports").select("ref").execute()).toEqual([
      { ref: "main" },
    ]);
    expect((await rowOf("skill:skills/pdf"))?.state).toBe("imported");
    const onDev = await sourcePage(deps(member), as(member), dev);
    expect(onDev.rows.find((row) => row.key === "skill:skills/pdf")?.state).toBe("can");
  });

  it("shows an import from the source's branch named as a full ref", async () => {
    const page = await sourcePage(deps(member), as(member), repositoryId);
    await importItems(deps(member), as(member), {
      repository: repositoryId,
      ref: "refs/heads/main",
      commit: page.source.commit ?? "",
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    });
    expect((await rowOf("skill:skills/pdf"))?.state).toBe("imported");
  });

  it.each(["refs/tags/main", "refs/heads/dev", "heads/main"])(
    "doesn't take an import read at %s for one from the main branch",
    async (ref) => {
      const page = await sourcePage(deps(member), as(member), repositoryId);
      await importItems(deps(member), as(member), {
        repository: repositoryId,
        ref,
        commit: page.source.commit ?? "",
        scope: "team",
        items: [{ key: "skill:skills/pdf", name: "pdf" }],
      });
      expect((await rowOf("skill:skills/pdf"))?.state).toBe("can");
    },
  );

  it("keeps the last listing and says why when a refresh fails", async () => {
    await sourcePage(deps(member), as(member), repositoryId);
    failWith = new GitRemoteError("refused", "401");
    expect(await refreshSource(deps(member), as(member), repositoryId)).toEqual({
      kept: true,
      error: "refused",
    });
    const view = await sourcePage(deps(member), as(member), repositoryId);
    expect(view.rows).toHaveLength(3);
    expect(view.source.lastError).toBe("refused");
    expect(view.source.lastErrorAt).toBeInstanceOf(Date);
    failWith = null;
    await refreshSource(deps(member), as(member), repositoryId);
    expect((await sourcePage(deps(member), as(member), repositoryId)).source.lastError).toBeNull();
  });

  it("says a host taken off root's list can't be read, and keeps the listing", async () => {
    await sourcePage(deps(member), as(member), repositoryId);
    await policy({ hosts: "gitlab.com" });
    expect(await refreshSource(deps(member), as(member), repositoryId)).toEqual({
      kept: true,
      error: "hostNotListed",
    });
    expect((await sourcePage(deps(member), as(member), repositoryId)).rows).toHaveLength(3);
    expect(snapshots).toBe(1);
  });

  it("says why when a source's stored address is refused now, instead of failing the page", async () => {
    await t.db
      .updateTable("git_repositories")
      .set({ url: "https://github.com/acme/skills.git?ref=main" })
      .where("id", "=", repositoryId)
      .execute();
    const view = await sourcePage(deps(member), as(member), repositoryId);
    expect(view.source.lastError).toBe("address");
    expect(view.rows).toEqual([]);
    expect(snapshots).toBe(0);
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      "skill:skills/pdf",
    ]);
    expect(handoff.left).toEqual([{ key: "skill:skills/pdf", reason: "unread" }]);
  });

  it("refuses a refresh past the 60 looks an hour, and still shows the stored listing", async () => {
    await sourcePage(deps(member), as(member), repositoryId);
    looks = false;
    await expect(refreshSource(deps(member), as(member), repositoryId)).rejects.toBeInstanceOf(
      ImportRateLimitedError,
    );
    expect((await sourcePage(deps(member), as(member), repositoryId)).rows).toHaveLength(3);
    expect(snapshots).toBe(1);
  });

  it("counts a first open as a look", async () => {
    looks = false;
    await expect(sourcePage(deps(member), as(member), repositoryId)).rejects.toBeInstanceOf(
      ImportRateLimitedError,
    );
    expect(snapshots).toBe(0);
  });

  it("reads once when two refreshes come at once", async () => {
    await sourcePage(deps(member), as(member), repositoryId);
    let release = () => {};
    hold = new Promise((resolve) => {
      release = resolve;
    });
    files["skills/csv/SKILL.md"] = skill("csv");
    commit = 2;
    const first = refreshSource(deps(member), as(member), repositoryId);
    const second = refreshSource(deps(other), as(other), repositoryId);
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    expect(await Promise.all([first, second])).toEqual([
      { kept: true, error: null },
      { kept: true, error: null },
    ]);
    expect(snapshots).toBe(2);
    expect((await sourcePage(deps(other), as(other), repositoryId)).rows).toHaveLength(4);
  });

  it("keeps nothing from a read that finishes after root moved the repository", async () => {
    let release = () => {};
    hold = new Promise((resolve) => {
      release = resolve;
    });
    const read = refreshSource(deps(member), as(member), repositoryId);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await updateGitRepository(git(), as(root), repositoryId, {
      name: "skills",
      url: "https://github.com/acme/other.git",
      use: "read",
    });
    release();
    expect(await read).toEqual({ kept: false, error: null });
    expect(await deps().listings.byRepository(repositoryId)).toBeNull();
  });

  it.each([
    ["URL", { url: "https://github.com/acme/other.git" }],
    ["branch", { branch: "dev" }],
    ["host kind", { hostKind: "other" }],
  ])(
    "reads again when a refresh comes after root changed the %s mid-read",
    async (_what, change) => {
      await sourcePage(deps(member), as(member), repositoryId);
      let release = () => {};
      hold = new Promise((resolve) => {
        release = resolve;
      });
      const before = refreshSource(deps(member), as(member), repositoryId);
      await new Promise((resolve) => setTimeout(resolve, 20));
      await updateGitRepository(git(), as(root), repositoryId, {
        name: "skills",
        url: URL_,
        use: "read",
        ...change,
      });
      const after = refreshSource(deps(other), as(other), repositoryId);
      await new Promise((resolve) => setTimeout(resolve, 20));
      release();
      expect(await before).toEqual({ kept: false, error: null });
      expect(await after).toEqual({ kept: true, error: null });
      expect(snapshots).toBe(3);
      expect((await deps().listings.byRepository(repositoryId))?.commit).toBe(
        "1".padStart(40, "0"),
      );
    },
  );

  it("filters by type and state, searches by name or path, and pages at 50", async () => {
    for (let i = 0; i < 117; i++)
      files[`skills/s${String(i).padStart(3, "0")}/SKILL.md`] = skill(`s${i}`);
    const first = await sourcePage(deps(member), as(member), repositoryId);
    expect(first).toMatchObject({ page: 1, pages: 3, matching: 120 });
    expect(first.rows).toHaveLength(50);
    const last = await sourcePage(deps(member), as(member), repositoryId, { page: 3 });
    expect(last.rows).toHaveLength(20);
    expect((await sourcePage(deps(member), as(member), repositoryId, { page: 99 })).page).toBe(3);
    expect((await sourcePage(deps(member), as(member), repositoryId, { page: -1 })).page).toBe(1);
    const found = await sourcePage(deps(member), as(member), repositoryId, { q: "  S00 " });
    expect(found.rows.map((row) => row.path)).toEqual(
      Array.from({ length: 10 }, (_, i) => `skills/s00${i}`),
    );
    expect(found.filters.q).toBe("S00");
    const cant = await sourcePage(deps(member), as(member), repositoryId, { state: "cant" });
    expect(cant.rows.map((row) => row.key)).toEqual(["skill:skills/xlsx"]);
    const unknown = await sourcePage(deps(member), as(member), repositoryId, {
      type: "agent",
      state: "everything",
    });
    expect(unknown.filters).toEqual({ type: null, state: null, q: "" });
    for (const type of ["constructor", "toString", "__proto__"])
      expect(
        (await sourcePage(deps(member), as(member), repositoryId, { type })).filters.type,
      ).toBeNull();
    expect(unknown.facets.types).toEqual({ skill: 120 });
  });

  it("answers Not a source the same for a push-only, a missing and a malformed repository", async () => {
    const push = (
      await addGitRepository(git(), as(root), {
        name: "mirror",
        url: "https://github.com/acme/mirror.git",
        use: "push",
      })
    ).id;
    for (const id of [push, "01NOPE00000000000000000000", "../etc", ""]) {
      await expect(sourcePage(deps(member), as(member), id)).rejects.toBeInstanceOf(
        ImportSourceNotFoundError,
      );
      await expect(refreshSource(deps(member), as(member), id)).rejects.toBeInstanceOf(
        ImportSourceNotFoundError,
      );
    }
    expect(snapshots).toBe(0);
  });

  it("refuses a person Who may import leaves out, and everyone while imports are off, naming no repository", async () => {
    await policy({ who: "moderators" });
    for (const id of [repositoryId, "01NOPE00000000000000000000"]) {
      await expect(sourcePage(deps(member), as(member), id)).rejects.toBeInstanceOf(
        ImportNotAllowedError,
      );
      await expect(refreshSource(deps(member), as(member), id)).rejects.toBeInstanceOf(
        ImportNotAllowedError,
      );
    }
    await expect(sourcesPage(deps(member), as(member))).rejects.toBeInstanceOf(
      ImportNotAllowedError,
    );
    await expect(sourcesPage(deps(member), { user: null, ip: null })).rejects.toBeInstanceOf(
      ImportNotAllowedError,
    );
    expect((await sourcesPage(deps(root), as(root))).sources).toHaveLength(1);
    await policy({ enabled: false });
    await expect(sourcesPage(deps(root), as(root))).rejects.toBeInstanceOf(ImportsOffError);
    await expect(sourcePage(deps(root), as(root), repositoryId)).rejects.toBeInstanceOf(
      ImportsOffError,
    );
    expect(snapshots).toBe(0);
  });
});

describe("Import… from a source (201)", () => {
  it("hands over the items ticked, at the listing's commit, from the stored listing", async () => {
    await sourcePage(deps(member), as(member), repositoryId);
    files["skills/pdf/SKILL.md"] = skill("pdf", undefined, "Moved on.");
    commit = 2;
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      "skill:skills/pdf",
      "skill:skills/docx",
      "skill:skills/pdf",
    ]);
    expect(snapshots).toBe(1);
    expect(handoff.repository).toEqual({ id: repositoryId, name: "skills" });
    expect(handoff.left).toEqual([]);
    expect(handoff.preview).toMatchObject({
      url: URL_,
      ref: "refs/heads/main",
      commit: "1".padStart(40, "0"),
      path: "",
      skipped: [],
      leftOut: [],
    });
    expect(handoff.preview?.items.map((item) => item.key)).toEqual([
      "skill:skills/pdf",
      "skill:skills/docx",
    ]);
    expect(handoff.preview?.items[0]).toMatchObject({
      name: "pdf",
      foundBy: expect.any(String),
      licence: { importable: true, license: "MIT", files: [] },
    });
  });

  it("leaves out a key not in the listing, and one this person can't import, each with why", async () => {
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      "skill:skills/pdf",
      "skill:skills/nowhere",
      "skill:skills/xlsx",
      "",
    ]);
    expect(handoff.preview?.items.map((item) => item.key)).toEqual(["skill:skills/pdf"]);
    expect(handoff.left).toEqual([
      { key: "skill:skills/nowhere", reason: "missing" },
      { key: "skill:skills/xlsx", reason: "refused" },
    ]);
  });

  it("cuts a refused key short, as every other key left out", async () => {
    const path = `skills/${"x".repeat(100)}`;
    files[`${path}/SKILL.md`] = skill("long", "Apache-2.0");
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [`skill:${path}`]);
    expect(handoff.left).toEqual([{ key: `skill:${path}`.slice(0, 80) + "…", reason: "refused" }]);
  });

  it("hands root an item off the list for a permission note, while notes are on", async () => {
    const handoff = await sourceHandoff(deps(root), as(root), repositoryId, ["skill:skills/xlsx"]);
    expect(handoff.left).toEqual([]);
    expect(handoff.preview?.items[0]).toMatchObject({
      key: "skill:skills/xlsx",
      licence: { importable: false, reason: "not-listed", license: "Apache-2.0" },
    });
    await setImportPolicy({ repo: kyselySettingsRepository(t.db, t.dialect) }, as(root), {
      enabled: true,
      who: "creators",
      hosts: "github.com",
      licences: "MIT",
      permissionNotes: false,
    });
    const off = await sourceHandoff(deps(root), as(root), repositoryId, ["skill:skills/xlsx"]);
    expect(off.left).toEqual([{ key: "skill:skills/xlsx", reason: "refused" }]);
  });

  it("follows the licence list as it is when handing over", async () => {
    await sourcePage(deps(member), as(member), repositoryId);
    await policy({ licences: "MIT, Apache-2.0" });
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      "skill:skills/xlsx",
    ]);
    expect(handoff.left).toEqual([]);
    expect(snapshots).toBe(1);
  });

  it("reads a source never read first, as one look", async () => {
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      "skill:skills/pdf",
    ]);
    expect(snapshots).toBe(1);
    expect(handoff.preview?.items).toHaveLength(1);
    looks = false;
    await addGitRepository(git(), as(root), {
      name: "other",
      url: "https://github.com/acme/other.git",
      use: "read",
    });
    const other = (await sourcesPage(deps(member), as(member))).sources.find(
      (source) => source.name === "other",
    );
    await expect(
      sourceHandoff(deps(member), as(member), other?.id ?? "", ["skill:skills/pdf"]),
    ).rejects.toBeInstanceOf(ImportRateLimitedError);
  });

  it("hands over nothing from a source whose reads all failed, saying why for each", async () => {
    failWith = new GitRemoteError("refused", "401");
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      "skill:skills/pdf",
    ]);
    expect(handoff.preview).toBeNull();
    expect(handoff.repository.name).toBe("skills");
    expect(handoff.left).toEqual([{ key: "skill:skills/pdf", reason: "unread" }]);
  });

  it(`takes at most ${HANDOFF_MAX_ITEMS} items, saying so of the rest`, async () => {
    const keys = Array.from({ length: HANDOFF_MAX_ITEMS }, (_, i) => `skill:skills/x${i}`);
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      ...keys,
      "skill:skills/pdf",
    ]);
    expect(handoff.preview?.items).toEqual([]);
    expect(handoff.left.filter((entry) => entry.reason === "missing")).toHaveLength(
      HANDOFF_MAX_ITEMS,
    );
    expect(handoff.left.filter((entry) => entry.key === "skill:skills/pdf")).toEqual([
      { key: "skill:skills/pdf", reason: "tooMany" },
    ]);
  });

  it("checks a key of up to 1,024 characters, and leaves out a longer one, shown cut short", async () => {
    const at = (length: number) => `skills/${"x".repeat(length - "skill:skills/".length)}`;
    files[`${at(1024)}/SKILL.md`] = skill("long");
    files[`${at(1025)}/SKILL.md`] = skill("longer");
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      `skill:${at(1024)}`,
      `skill:${at(1025)}`,
    ]);
    expect(handoff.preview?.items.map((item) => item.key)).toEqual([`skill:${at(1024)}`]);
    expect(handoff.left).toEqual([
      { key: `${`skill:${at(1025)}`.slice(0, 80)}…`, reason: "tooLong" },
    ]);
  });

  it("counts a key's length in characters, and cuts it short by characters", async () => {
    // 1,024 characters, over 2,000 UTF-16 units: an item, handed over.
    const emoji = `skills/${"😀".repeat(1024 - "skill:skills/".length)}`;
    files[`${emoji}/SKILL.md`] = skill("emoji");
    const longer = `skill:skills/${"😀".repeat(1100)}`;
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      `skill:${emoji}`,
      longer,
    ]);
    expect(handoff.preview?.items.map((item) => item.key)).toEqual([`skill:${emoji}`]);
    expect(handoff.left).toEqual([
      { key: `${[...longer].slice(0, 80).join("")}…`, reason: "tooLong" },
    ]);
    expect(handoff.left[0]?.key).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("says why for every key from a source with no listing, size and count included", async () => {
    failWith = new GitRemoteError("refused", "401");
    const long = `skill:skills/${"y".repeat(2000)}`;
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      ...Array.from({ length: HANDOFF_MAX_ITEMS + 1 }, (_, i) => `skill:skills/x${i}`),
      long,
    ]);
    expect(handoff.preview).toBeNull();
    const reasons = handoff.left.map((entry) => entry.reason);
    expect(reasons.filter((reason) => reason === "unread")).toHaveLength(HANDOFF_MAX_ITEMS);
    expect(reasons.filter((reason) => reason === "tooMany")).toHaveLength(1);
    expect(reasons.filter((reason) => reason === "tooLong")).toHaveLength(1);
    expect(reasons).not.toContain("missing");
  });

  it("answers Not a source for a push-only or missing repository, and refuses who may not import", async () => {
    const push = (
      await addGitRepository(git(), as(root), {
        name: "mirror",
        url: "https://github.com/acme/mirror.git",
        use: "push",
      })
    ).id;
    for (const id of [push, "01NOPE00000000000000000000"])
      await expect(
        sourceHandoff(deps(member), as(member), id, ["skill:skills/pdf"]),
      ).rejects.toBeInstanceOf(ImportSourceNotFoundError);
    await policy({ who: "moderators" });
    for (const id of [repositoryId, "01NOPE00000000000000000000"])
      await expect(
        sourceHandoff(deps(member), as(member), id, ["skill:skills/pdf"]),
      ).rejects.toBeInstanceOf(ImportNotAllowedError);
    expect(snapshots).toBe(0);
  });

  it("imports what it handed over, and refuses when the source moved since its listing", async () => {
    const handoff = await sourceHandoff(deps(member), as(member), repositoryId, [
      "skill:skills/pdf",
    ]);
    const take = () =>
      importItems(deps(member), as(member), {
        repository: handoff.repository.id,
        commit: handoff.preview?.commit ?? "",
        scope: "team",
        items: [{ key: "skill:skills/pdf", name: "pdf" }],
      });
    expect((await take())[0]?.draft.draft.name).toBe("pdf");
    commit = 2;
    await expect(take()).rejects.toBeInstanceOf(ImportSourceChangedError);
  });
});
