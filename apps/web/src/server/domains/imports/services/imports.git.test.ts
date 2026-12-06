import nodeFs from "node:fs";
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import git from "isomorphic-git";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { GLOBAL_WORKSPACE_ID } from "../../../db/migrations/0019_workspaces";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { isomorphicGitRemote } from "../../../git/isomorphic-git-remote";
import { parseAllowedHosts } from "../../../net/endpoint";
import { memoryRateLimiter } from "../../../rate-limit/memory-store";
import { listAuditEvents } from "../../audit/actions/audit";
import { GitUrlRefusedError } from "../../git/exceptions/errors";
import { kyselyGitRepositoryRepository } from "../../git/repositories/kysely-git-repository-repository";
import { addGitRepository } from "../../git/services/git-repositories";
import { createRoot } from "../../identity/actions/root-account";
import type { CurrentUser } from "../../identity/models/user";
import { kyselySettingsRepository } from "../../settings/repositories/kysely-settings-repository";
import { setImportPolicy } from "../../settings/services/imports";
import { kyselySubmissionRepository } from "../../submissions/repositories/kysely-submission-repository";
import {
  ImportFetchFailedError,
  ImportHostNotListedError,
  ImportItemRefusedError,
  ImportNotAllowedError,
  ImportPermissionRefusedError,
  ImportRateLimitedError,
  ImportRepositoryNotReadableError,
  ImportSourceChangedError,
  ImportsOffError,
  InvalidImportPermissionError,
} from "../exceptions/errors";
import { cleanImportFolders } from "../models/import-folders";
import { importPushable } from "../models/import-permission";
import {
  allowImportPush,
  type ImportDeps,
  importItems,
  importPermissionProof,
  previewImport,
  withdrawImportPermission,
} from "./imports";

/**
 * Imports against a real git server (154): the local Gitea of `pnpm test:git:up`, in the `git`
 * project only (`pnpm test:git`), with an in-memory SQLite database.
 */
const SERVER = process.env.TEST_GIT_SERVER_URL ?? "http://127.0.0.1:53000";
const HOST = new URL(SERVER).host;
/** The test server is plain http: listed, as an operator would in RONNE_GIT_HTTP_HOSTS (211). */
const HTTP_HOSTS = parseAllowedHosts(new URL(SERVER).hostname);
const ADMIN = { username: "ronne", password: "ronne-test-git" };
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
const SKILL = "---\nname: pdf\ndescription: Reads and fills PDF forms.\n---\n# PDF\n\nUse it.\n";

let token = "";
const scratch: string[] = [];

const api = async (path: string, init: { method?: string; body?: unknown } = {}) => {
  const response = await fetch(`${SERVER}/api/v1${path}`, {
    method: init.method ?? "GET",
    headers: {
      authorization: `Basic ${Buffer.from(`${ADMIN.username}:${ADMIN.password}`).toString("base64")}`,
      "content-type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
};

let made = 0;
/** A repository on the server with these files on `main`; private unless asked public. */
const seed = async (files: Record<string, string>, isPrivate = false): Promise<string> => {
  const name = `import-${Date.now()}-${made++}`;
  await api("/user/repos", {
    method: "POST",
    body: { name, private: isPrivate, auto_init: true, default_branch: "main" },
  });
  for (const [path, content] of Object.entries(files))
    await api(`/repos/${ADMIN.username}/${name}/contents/${path}`, {
      method: "POST",
      body: { content: Buffer.from(content).toString("base64"), branch: "main", message: path },
    });
  return `${SERVER}/${ADMIN.username}/${name}.git`;
};

let t: TestDb;
let root: CurrentUser;
let dataDir: string;
let allowed = true;

const deps = (overrides: Partial<ImportDeps> = {}): ImportDeps => ({
  settings: kyselySettingsRepository(t.db, t.dialect),
  drafts: {
    repo: kyselySubmissionRepository(t.db, t.dialect, {
      userId: root.id,
      root: true,
      workspaceIds: [GLOBAL_WORKSPACE_ID],
      privateWorkspaceIds: [],
    }),
  },
  git: {
    repo: kyselyGitRepositoryRepository(t.db, t.dialect),
    authSecret: AUTH_SECRET,
    remote: (target) => isomorphicGitRemote(target),
    httpHosts: HTTP_HOSTS,
  },
  dataDir,
  limiter: { consume: async () => ({ allowed }) },
  previewLimiter: { consume: async () => ({ allowed: true }) },
  ...overrides,
});
const actor = () => ({ user: root, ip: "203.0.113.9" });

const policy = (hosts: string, licences = "MIT", enabled = true) =>
  setImportPolicy({ repo: kyselySettingsRepository(t.db, t.dialect) }, actor(), {
    enabled,
    who: "creators",
    hosts,
    licences,
    permissionNotes: true,
  });

beforeAll(async () => {
  const made = await api(`/users/${ADMIN.username}/tokens`, {
    method: "POST",
    body: { name: `imports-${Date.now()}`, scopes: ["read:repository", "read:user"] },
  });
  token = made.sha1;
});

beforeEach(async () => {
  t = await createTestDb();
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@acme.com",
    name: "Root",
    password: "correct horse battery",
  });
  root = { id, email: "root@acme.com", name: "Root", role: "root", workspaces: {} };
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
  dataDir = await mkdtemp(join(tmpdir(), "ronne-imports-"));
  scratch.push(dataDir);
  allowed = true;
  await policy(HOST);
});
afterEach(() => t.cleanup());
afterAll(async () => {
  for (const dir of scratch) await rm(dir, { recursive: true, force: true });
});

const runFolders = async () => {
  try {
    return await readdir(join(dataDir, "imports-tmp"));
  } catch {
    return [];
  }
};

describe("importing from a git repository (154)", () => {
  it("lists a public repository's skill with its licence, and imports it as a draft with provenance", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    const preview = await previewImport(deps(), actor(), { source: url });
    expect(preview.url).toBe(url);
    expect(preview.items).toEqual([
      expect.objectContaining({
        key: "skill:skills/pdf",
        type: "skill",
        path: "skills/pdf",
        name: "pdf",
        licence: expect.objectContaining({ importable: true, license: "MIT" }),
      }),
    ]);
    const [imported] = await importItems(deps(), actor(), {
      source: url,
      commit: preview.commit,
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    });
    expect(imported?.updated).toBe(false);
    const files = imported?.draft.draft.files.map((file) => file.path).sort();
    expect(files).toEqual(["LICENSE", "SKILL.md", "ronne.yaml"]);
    const manifest = imported?.draft.draft.files.find((f) => f.path === "ronne.yaml")?.content;
    expect(manifest).toContain("license: MIT");
    const row = await t.db.selectFrom("item_imports").selectAll().executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      submission_id: imported?.draft.draft.id,
      source_url: url,
      source_path: "skills/pdf",
      source_commit: preview.commit,
      license: "MIT",
      imported_by: root.id,
    });
    expect(JSON.parse(row.license_set_aside ?? "[]")).toEqual(["Copyright (c) 2026 Jane Doe"]);
    const events = (await listAuditEvents(t.db, t.dialect, { size: 50 })).events;
    expect(events.find((e) => e.action === "item.imported")?.metadata).toMatchObject({
      host: HOST,
      path: "skills/pdf",
      commit: preview.commit,
      license: "MIT",
      updated: false,
    });
    expect(await runFolders()).toEqual([]);
  });

  it("updates the same draft when the same item is imported again from the same source", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    const preview = await previewImport(deps(), actor(), { source: url });
    const input = {
      source: url,
      commit: preview.commit,
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    };
    const [first] = await importItems(deps(), actor(), input);
    const [second] = await importItems(deps(), actor(), input);
    expect(second?.updated).toBe(true);
    expect(second?.draft.draft.id).toBe(first?.draft.draft.id);
    expect(await t.db.selectFrom("item_imports").select("id").execute()).toHaveLength(1);
  });

  it("reads a private repository only through root's read repository, and stores no token", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, true);
    const refused = await previewImport(deps(), actor(), { source: url }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ImportFetchFailedError);
    const { id } = await addGitRepository(
      {
        repo: kyselyGitRepositoryRepository(t.db, t.dialect),
        authSecret: AUTH_SECRET,
        remote: (target) => isomorphicGitRemote(target),
        httpHosts: HTTP_HOSTS,
      },
      actor(),
      {
        name: "private-skills",
        url,
        hostKind: "other",
        branch: "main",
        use: "read",
        username: ADMIN.username,
        token,
      },
    );
    const preview = await previewImport(deps(), actor(), { repository: id });
    expect(preview.items.map((item) => item.key)).toEqual(["skill:skills/pdf"]);
    await importItems(deps(), actor(), {
      repository: id,
      commit: preview.commit,
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    });
    // The token is nowhere but its sealed column: not in provenance, files, audit or settings.
    const dump = JSON.stringify([
      await t.db.selectFrom("item_imports").selectAll().execute(),
      await t.db.selectFrom("submission_files").selectAll().execute(),
      await t.db.selectFrom("audit_log").selectAll().execute(),
      await t.db.selectFrom("instance_settings").selectAll().execute(),
    ]);
    expect(dump).not.toContain(token);
  });

  it("asks for a description the source doesn't give, and makes nothing without it", async () => {
    const bare = "---\nname: bare\n---\n";
    const url = await seed({
      "skills/pdf/SKILL.md": SKILL,
      "skills/bare/SKILL.md": bare,
      LICENSE: MIT,
    });
    const preview = await previewImport(deps(), actor(), { source: url });
    const needs = Object.fromEntries(preview.items.map((i) => [i.key, i.needsDescription]));
    expect(needs).toEqual({ "skill:skills/bare": true, "skill:skills/pdf": false });
    const take = (description?: string) =>
      importItems(deps(), actor(), {
        source: url,
        commit: preview.commit,
        scope: "team",
        items: [
          { key: "skill:skills/pdf", name: "pdf" },
          { key: "skill:skills/bare", name: "bare", ...(description ? { description } : {}) },
        ],
      });
    const refused = await take().catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ImportItemRefusedError);
    expect((refused as ImportItemRefusedError).reason).toBe("description");
    // Refused before any draft: the described one wasn't made either.
    expect(await t.db.selectFrom("submissions").select("id").execute()).toEqual([]);
    const done = await take("Strips bare text.");
    expect(done).toHaveLength(2);
    const manifest = await t.db
      .selectFrom("submission_files")
      .select("content")
      .where("path", "=", "ronne.yaml")
      .execute();
    expect(manifest.map((m) => String(m.content)).join("\n")).toContain("Strips bare text.");
  });

  it("reads root's repository on its own branch unless a ref is asked for", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, true);
    const name = url.slice(url.lastIndexOf("/") + 1, -".git".length);
    await api(`/repos/${ADMIN.username}/${name}/branches`, {
      method: "POST",
      body: { new_branch_name: "plugins", old_branch_name: "main" },
    });
    await api(`/repos/${ADMIN.username}/${name}/contents/skills/docx/SKILL.md`, {
      method: "POST",
      body: {
        content: Buffer.from(SKILL.replace("name: pdf", "name: docx")).toString("base64"),
        branch: "plugins",
        message: "docx",
      },
    });
    const { id } = await addGitRepository(
      {
        repo: kyselyGitRepositoryRepository(t.db, t.dialect),
        authSecret: AUTH_SECRET,
        remote: (target) => isomorphicGitRemote(target),
        httpHosts: HTTP_HOSTS,
      },
      actor(),
      {
        name: "plugins",
        url,
        hostKind: "other",
        branch: "plugins",
        use: "read",
        username: ADMIN.username,
        token,
      },
    );
    const onBranch = await previewImport(deps(), actor(), { repository: id });
    expect(onBranch.ref).toBe("refs/heads/plugins");
    expect(onBranch.items.map((item) => item.key).sort()).toEqual([
      "skill:skills/docx",
      "skill:skills/pdf",
    ]);
    const asked = await previewImport(deps(), actor(), { repository: id, ref: "main" });
    expect(asked.items.map((item) => item.key)).toEqual(["skill:skills/pdf"]);
  });

  it("never fetches from a host off root's list, and fetches an internal one once it's listed", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    await policy("github.com gitlab.com");
    const error = await previewImport(deps(), actor(), { source: url }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ImportHostNotListedError);
    expect((error as ImportHostNotListedError).host).toBe(HOST);
    expect(await runFolders()).toEqual([]);
    await policy(`github.com ${HOST}`);
    expect((await previewImport(deps(), actor(), { source: url })).items).toHaveLength(1);
  });

  it("never fetches over http:// from a host the operator doesn't list (211)", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    await policy(`github.com ${HOST}`);
    const strict = deps();
    strict.git = { ...strict.git, httpHosts: new Set<string>() };
    const error = await previewImport(strict, actor(), { source: url }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitUrlRefusedError);
    expect(error).toMatchObject({ problem: "not https" });
    expect(await runFolders()).toEqual([]);
  });

  it("stops at each limit, and leaves no folder behind", async () => {
    const url = await seed(
      {
        "skills/pdf/SKILL.md": SKILL,
        LICENSE: MIT,
        "skills/pdf/a.md": "a",
        "skills/pdf/b.md": "b",
      },
      false,
    );
    for (const limits of [
      { maxFiles: 2, maxBytes: 10_000_000 },
      { maxFiles: 5000, maxBytes: 200 },
    ]) {
      const error = await previewImport(deps({ limits }), actor(), { source: url }).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(ImportFetchFailedError);
      expect((error as ImportFetchFailedError).reason).toBe("tooLarge");
      expect(await runFolders()).toEqual([]);
    }
  });

  it("refuses an item without a licence on root's list, at preview and at import", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL }, false);
    const preview = await previewImport(deps(), actor(), { source: url });
    expect(preview.items[0]?.licence).toEqual({ importable: false, reason: "none" });
    const error = await importItems(deps(), actor(), {
      source: url,
      commit: preview.commit,
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ImportItemRefusedError);
    expect((error as ImportItemRefusedError).reason).toBe("licence");
    expect(await t.db.selectFrom("submissions").select("id").execute()).toEqual([]);
  });

  it("refuses while imports are off, someone who may not import, and past the hourly limit", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    await policy(HOST, "MIT", false);
    await expect(previewImport(deps(), actor(), { source: url })).rejects.toBeInstanceOf(
      ImportsOffError,
    );
    await policy(HOST);
    const stranger: CurrentUser = { ...root, id: newId(), role: "user", workspaces: {} };
    await expect(
      previewImport(deps(), { user: stranger, ip: null }, { source: url }),
    ).rejects.toBeInstanceOf(ImportNotAllowedError);
    const preview = await previewImport(deps(), actor(), { source: url });
    allowed = false;
    await expect(
      importItems(deps(), actor(), {
        source: url,
        commit: preview.commit,
        scope: "team",
        items: [{ key: "skill:skills/pdf", name: "pdf" }],
      }),
    ).rejects.toBeInstanceOf(ImportRateLimitedError);
  });

  it("removes a run's folder after a failure, and what a crash left at the next start", async () => {
    await expect(
      previewImport(deps(), actor(), { source: `${SERVER}/${ADMIN.username}/missing.git` }),
    ).rejects.toBeInstanceOf(ImportFetchFailedError);
    expect(await runFolders()).toEqual([]);
    // A crash mid-fetch: a run's folder is still there when the server starts again.
    await mkdir(join(dataDir, "imports-tmp", "run-crashed", "objects"), { recursive: true });
    await writeFile(join(dataDir, "imports-tmp", "run-crashed", "HEAD"), "ref: refs/heads/main\n");
    // An hour on, it's a crash's: a younger one could be another replica's run, still going.
    expect(await cleanImportFolders(dataDir)).toBe(0);
    expect(await cleanImportFolders(dataDir, Date.now() + 2 * 60 * 60_000)).toBe(1);
    expect(await runFolders()).toEqual([]);
  });

  it("removes a crash's folder before a fetch, in any runtime, and keeps a run still going", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    const old = join(dataDir, "imports-tmp", "run-old");
    const fresh = join(dataDir, "imports-tmp", "run-fresh");
    await mkdir(old, { recursive: true });
    await mkdir(fresh, { recursive: true });
    const hoursAgo = new Date(Date.now() - 2 * 60 * 60_000);
    await utimes(old, hoursAgo, hoursAgo);
    await previewImport(deps(), actor(), { source: url });
    expect(await runFolders()).toEqual(["run-fresh"]);
  });

  it("imports from a tag behind the branch, and refuses when what was looked at moved", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    const repo = url.slice(`${SERVER}/`.length).replace(/\.git$/, "");
    await api(`/repos/${repo}/tags`, { method: "POST", body: { tag_name: "v1", target: "main" } });
    await api(`/repos/${repo}/contents/LATER.md`, {
      method: "POST",
      body: { content: Buffer.from("later").toString("base64"), branch: "main", message: "Later" },
    });
    const tagged = await previewImport(deps(), actor(), { source: url, ref: "v1" });
    const [imported] = await importItems(deps(), actor(), {
      source: url,
      ref: "v1",
      commit: tagged.commit,
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    });
    expect(imported?.draft.draft.id).toBeTruthy();
    // The branch moves between the look and the import: refused, as changed, not as missing.
    const looked = await previewImport(deps(), actor(), { source: url });
    await api(`/repos/${repo}/contents/NOTES.md`, {
      method: "POST",
      body: { content: Buffer.from("more").toString("base64"), branch: "main", message: "More" },
    });
    await expect(
      importItems(deps(), actor(), {
        source: url,
        commit: looked.commit,
        scope: "team",
        items: [{ key: "skill:skills/pdf", name: "pdf-latest" }],
      }),
    ).rejects.toBeInstanceOf(ImportSourceChangedError);
  });

  it("makes a new draft when the same item is imported under another name", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    const preview = await previewImport(deps(), actor(), { source: url });
    const take = (name: string) =>
      importItems(deps(), actor(), {
        source: url,
        commit: preview.commit,
        scope: "team",
        items: [{ key: "skill:skills/pdf", name }],
      });
    const [first] = await take("pdf");
    const [second] = await take("pdf-two");
    expect(second?.updated).toBe(false);
    expect(second?.draft.draft.id).not.toBe(first?.draft.draft.id);
    expect(await t.db.selectFrom("item_imports").select("id").execute()).toHaveLength(2);
  });

  it("refuses a repository linked for pushing only, and a read one whose host is off the list", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, true);
    const git = {
      repo: kyselyGitRepositoryRepository(t.db, t.dialect),
      authSecret: AUTH_SECRET,
      remote: (target: Parameters<typeof isomorphicGitRemote>[0]) => isomorphicGitRemote(target),
      httpHosts: HTTP_HOSTS,
    };
    const link = (name: string, use: "push" | "read") =>
      addGitRepository(git, actor(), {
        name,
        url,
        hostKind: "other",
        branch: "main",
        use,
        username: ADMIN.username,
        token,
      });
    const pushOnly = await link("push-only", "push");
    await expect(
      previewImport(deps(), actor(), { repository: pushOnly.id }),
    ).rejects.toBeInstanceOf(ImportRepositoryNotReadableError);
    const readable = await link("readable", "read");
    await policy("github.com");
    await expect(
      previewImport(deps(), actor(), { repository: readable.id }),
    ).rejects.toBeInstanceOf(ImportHostNotListedError);
  });

  it("counts previews and imports with the real limiter, each apart", async () => {
    const url = await seed({ "skills/pdf/SKILL.md": SKILL, LICENSE: MIT }, false);
    const one = (name: string) => {
      const limiter = memoryRateLimiter({ name, max: 1, windowMs: 60 * 60_000 });
      return { consume: (userId: string) => limiter.consume([`user:${userId}`]) };
    };
    const limited = deps({ limiter: one("imports"), previewLimiter: one("import-previews") });
    const preview = await previewImport(limited, actor(), { source: url });
    const tooMany = await previewImport(limited, actor(), { source: url }).catch((e: unknown) => e);
    expect(tooMany).toBeInstanceOf(ImportRateLimitedError);
    expect((tooMany as ImportRateLimitedError).limit).toBe("previews");
    const input = {
      source: url,
      commit: preview.commit,
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    };
    await importItems(limited, actor(), input);
    await expect(importItems(limited, actor(), input)).rejects.toBeInstanceOf(
      ImportRateLimitedError,
    );
  });

  it("leaves out a submodule and a Git LFS pointer, with the reason, and imports the rest", async () => {
    const url = await seed(
      {
        "skills/pdf/SKILL.md": SKILL,
        "skills/pdf/form.pdf":
          "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 9\n",
        LICENSE: MIT,
      },
      false,
    );
    // A submodule: a tree entry pointing at another repository's commit (mode 160000).
    const dir = await mkdtemp(join(tmpdir(), "ronne-sub-"));
    scratch.push(dir);
    // The read-only token can't push: the server's own admin account seeds the repository.
    const credential = { username: ADMIN.username, token: ADMIN.password };
    const remote = isomorphicGitRemote({ url: new URL(url), addresses: null, credential });
    await remote.checkout(dir, "main");
    const head = await git.resolveRef({ fs: nodeFs, dir, ref: "HEAD" });
    const { tree } = await git.readTree({ fs: nodeFs, dir, oid: head });
    const withSub = await git.writeTree({
      fs: nodeFs,
      dir,
      tree: [...tree, { mode: "160000", path: "vendor", oid: head, type: "commit" }],
    });
    const commit = await git.commit({
      fs: nodeFs,
      dir,
      message: "Add a submodule",
      tree: withSub,
      parent: [head],
      author: { name: "Ronne", email: "ronne@example.test" },
    });
    await git.writeRef({ fs: nodeFs, dir, ref: "refs/heads/main", value: commit, force: true });
    await remote.push(dir, "main");
    const preview = await previewImport(deps(), actor(), { source: url });
    expect(preview.leftOut).toEqual([
      { path: "skills/pdf/form.pdf", reason: "lfs" },
      { path: "vendor", reason: "submodule" },
    ]);
    const [imported] = await importItems(deps(), actor(), {
      source: url,
      commit: preview.commit,
      scope: "team",
      items: [{ key: "skill:skills/pdf", name: "pdf" }],
    });
    expect(imported?.draft.draft.files.map((f) => f.path).sort()).toEqual([
      "LICENSE",
      "SKILL.md",
      "ronne.yaml",
    ]);
  });

  describe("permission notes (154, decision 3)", () => {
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
    const note = {
      from: "Jane Doe",
      how: "email",
      text: "You may use pdf in Acme's marketplace.",
      url: "",
      confirmed: true,
      proof: { name: "mail.pdf", bytes: new TextEncoder().encode("%PDF-1.7\n...") },
    };
    const member = (role: "user" | "moderator"): CurrentUser => ({
      ...root,
      id: newId(),
      role: "user",
      workspaces: { [GLOBAL_WORKSPACE_ID]: role },
    });
    const unlicensed = async () => {
      const url = await seed({ "skills/pdf/SKILL.md": SKILL }, false);
      const preview = await previewImport(deps(), actor(), { source: url });
      return {
        url,
        input: (permission: unknown = note) => ({
          source: url,
          commit: preview.commit,
          scope: "team",
          items: [{ key: "skill:skills/pdf", name: "pdf", permission: permission as never }],
        }),
      };
    };

    it("lets root import an item without a licence with a note and proof, flagged and audited", async () => {
      const { input } = await unlicensed();
      const [imported] = await importItems(deps({ storage }), actor(), input());
      const id = imported?.draft.draft.id ?? "";
      const manifest = imported?.draft.draft.files.find((f) => f.path === "ronne.yaml")?.content;
      expect(manifest).toContain("license: NOASSERTION");
      const record = await deps().drafts.repo.importOf(id);
      expect(record?.permission).toMatchObject({ from: "Jane Doe", how: "email", by: root.id });
      expect(record?.permission?.fileKey).toMatch(new RegExp(`^imports/${id}/proof-\\d+\\.pdf$`));
      expect(stored.get(record?.permission?.fileKey ?? "")).toBeTruthy();
      const events = (await listAuditEvents(t.db, t.dialect, { size: 50 })).events;
      expect(events.find((e) => e.action === "item.import_permission")?.metadata).toMatchObject({
        from: "Jane Doe",
        how: "email",
        proof: true,
      });
    });

    it("refuses a note from anyone but root, on the server, and while notes are off", async () => {
      const { input } = await unlicensed();
      for (const role of ["user", "moderator"] as const) {
        const error = await importItems(
          deps({ storage }),
          { user: member(role), ip: null },
          input(),
        ).catch((e: unknown) => e);
        expect(error, role).toBeInstanceOf(ImportPermissionRefusedError);
        expect((error as ImportPermissionRefusedError).reason).toBe("notRoot");
      }
      await setImportPolicy({ repo: kyselySettingsRepository(t.db, t.dialect) }, actor(), {
        enabled: true,
        who: "creators",
        hosts: HOST,
        licences: "MIT",
        permissionNotes: false,
      });
      const off = await importItems(deps({ storage }), actor(), input()).catch((e: unknown) => e);
      expect((off as ImportPermissionRefusedError).reason).toBe("notesOff");
      expect(await t.db.selectFrom("submissions").select("id").execute()).toEqual([]);
    });

    it("refuses proof that isn't a PDF, an image or text, or is over 5 MiB", async () => {
      const { input } = await unlicensed();
      for (const proof of [
        { name: "a.pdf", bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) },
        { name: "big.txt", bytes: new Uint8Array(5 * 1024 * 1024 + 1).fill(0x61) },
      ]) {
        const error = await importItems(
          deps({ storage }),
          actor(),
          input({ ...note, proof }),
        ).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(InvalidImportPermissionError);
        expect((error as InvalidImportPermissionError).field).toBe("proof");
      }
    });

    it("keeps the proof to root and the item's moderators, the push until root allows it, and a withdrawal", async () => {
      const { input } = await unlicensed();
      const [imported] = await importItems(deps({ storage }), actor(), input());
      const id = imported?.draft.draft.id ?? "";
      const pushable = async () => {
        const record = await deps().drafts.repo.importOf(id);
        return importPushable({
          hasPermission: record?.permission !== null,
          withdrawnAt: record?.withdrawnAt ?? null,
          pushAllowedAt: record?.pushAllowedAt ?? null,
        });
      };
      expect((await importPermissionProof(deps({ storage }), actor(), id))?.extension).toBe("pdf");
      const moderator = { user: member("moderator"), ip: null };
      expect((await importPermissionProof(deps({ storage }), moderator, id))?.extension).toBe(
        "pdf",
      );
      await expect(
        importPermissionProof(deps({ storage }), { user: member("user"), ip: null }, id),
      ).rejects.toBeInstanceOf(ImportNotAllowedError);
      // Left out of a push until root allows it; a moderator can't.
      expect(await pushable()).toBe(false);
      await expect(allowImportPush(deps(), moderator, id)).rejects.toBeInstanceOf(
        ImportPermissionRefusedError,
      );
      await allowImportPush(deps(), actor(), id);
      expect(await pushable()).toBe(true);
      // Withdrawn: flagged so, and never pushed again.
      await withdrawImportPermission(deps(), actor(), id);
      const record = await deps().drafts.repo.importOf(id);
      expect(record?.withdrawnAt).toBeInstanceOf(Date);
      expect(await pushable()).toBe(false);
      const actions = (await listAuditEvents(t.db, t.dialect, { size: 50 })).events.map(
        (e) => e.action,
      );
      expect(actions).toEqual(
        expect.arrayContaining(["item.import_push_allowed", "item.import_permission_withdrawn"]),
      );
    });
  });
});
