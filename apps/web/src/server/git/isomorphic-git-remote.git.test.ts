import nodeFs from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import git from "isomorphic-git";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type GitTarget, gitHttp } from "./git-http";
import { GitRemoteError } from "./git-remote";
import { isomorphicGitRemote } from "./isomorphic-git-remote";

/**
 * Against a real git server (152): the local Gitea of `pnpm test:git:up`, in the `git` project
 * only (`pnpm test:git`), which sets TEST_GIT_SERVER_URL.
 */
const SERVER = process.env.TEST_GIT_SERVER_URL ?? "http://127.0.0.1:53000";
const ADMIN = { username: "ronne", password: "ronne-test-git" };
const AUTHOR = { name: "Ronne", email: "ronne@example.test" };

let token = "";
const dirs: string[] = [];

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
  return response.json();
};

let made = 0;
/** A new repository on the server, private, with a first commit on `main` unless asked empty. */
const repository = async (autoInit = true): Promise<string> => {
  const name = `feed-${Date.now()}-${made++}`;
  await api("/user/repos", {
    method: "POST",
    body: { name, private: true, auto_init: autoInit, default_branch: "main", readme: "Default" },
  });
  return `${SERVER}/${ADMIN.username}/${name}.git`;
};

const target = (
  url: string,
  credential: GitTarget["credential"] = { username: ADMIN.username, token },
) => ({
  url: new URL(url),
  addresses: null,
  credential,
});

const folder = async () => {
  const dir = await mkdtemp(join(tmpdir(), "ronne-git-"));
  dirs.push(dir);
  return dir;
};

const problemOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GitRemoteError) return error.problem;
    throw error;
  }
  return "no error";
};

beforeAll(async () => {
  const made = await api(`/users/${ADMIN.username}/tokens`, {
    method: "POST",
    body: { name: `tests-${Date.now()}`, scopes: ["write:repository", "read:user"] },
  });
  token = made.sha1;
});

afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

describe("isomorphicGitRemote against a git server (152)", () => {
  it("lists the references", async () => {
    const refs = await isomorphicGitRemote(target(await repository())).listRefs();
    expect(refs.map((r) => r.ref)).toEqual(expect.arrayContaining(["HEAD", "refs/heads/main"]));
    expect(refs.every((r) => /^[0-9a-f]{40}$/.test(r.oid))).toBe(true);
  });

  it("clones a branch, commits and pushes, and the next clone has it", async () => {
    const url = await repository();
    const remote = isomorphicGitRemote(target(url));
    const dir = await folder();
    expect(await remote.checkout(dir, "main")).toEqual({ created: false });
    expect(await remote.commitAll(dir, "Nothing yet", AUTHOR)).toBeNull();
    await writeFile(join(dir, "marketplace.json"), '{"plugins":[]}\n');
    await rm(join(dir, "README.md"));
    const oid = await remote.commitAll(dir, "Add the marketplace", AUTHOR);
    expect(oid).toMatch(/^[0-9a-f]{40}$/);
    await remote.push(dir, "main");

    const refs = await remote.listRefs();
    expect(refs.find((r) => r.ref === "refs/heads/main")?.oid).toBe(oid);
    const again = await folder();
    await remote.checkout(again, "main");
    expect(await readFile(join(again, "marketplace.json"), "utf8")).toBe('{"plugins":[]}\n');
    await expect(readFile(join(again, "README.md"))).rejects.toThrow();
  });

  it("creates a branch the host doesn't have yet, in an empty repository too", async () => {
    const remote = isomorphicGitRemote(target(await repository(false)));
    const dir = await folder();
    expect(await remote.checkout(dir, "plugins")).toEqual({ created: true });
    await writeFile(join(dir, "a.txt"), "a\n");
    const oid = await remote.commitAll(dir, "First", AUTHOR);
    await remote.push(dir, "plugins");
    expect((await remote.listRefs()).find((r) => r.ref === "refs/heads/plugins")?.oid).toBe(oid);
  });

  it("refuses a push that isn't a fast-forward, and the branch stays as it was", async () => {
    const remote = isomorphicGitRemote(target(await repository()));
    const first = await folder();
    const second = await folder();
    await remote.checkout(first, "main");
    await remote.checkout(second, "main");
    await writeFile(join(first, "a.txt"), "first\n");
    const kept = await remote.commitAll(first, "First", AUTHOR);
    await remote.push(first, "main");
    await writeFile(join(second, "a.txt"), "second\n");
    await remote.commitAll(second, "Second", AUTHOR);
    expect(await problemOf(remote.push(second, "main"))).toBe("not fast-forward");
    expect((await remote.listRefs()).find((r) => r.ref === "refs/heads/main")?.oid).toBe(kept);
  });

  it("says refused for a wrong token, and for none on a private repository", async () => {
    const url = await repository();
    expect(
      await problemOf(
        isomorphicGitRemote(target(url, { username: ADMIN.username, token: "wrong" })).listRefs(),
      ),
    ).toBe("refused");
    expect(await problemOf(isomorphicGitRemote(target(url, null)).listRefs())).toBe("refused");
  });

  it("says not found for a repository that isn't there", async () => {
    expect(
      await problemOf(
        isomorphicGitRemote(
          target(`${SERVER}/${ADMIN.username}/missing-${Date.now()}.git`),
        ).listRefs(),
      ),
    ).toBe("not found");
  });
});

describe("reading a commit without writing it (154)", () => {
  /** A repository with a file, an executable, a link and nested files, tagged `v1` (annotated). */
  const seeded = async () => {
    const url = await repository();
    const remote = isomorphicGitRemote(target(url));
    const dir = await folder();
    await remote.checkout(dir, "main");
    await mkdir(join(dir, "skills", "pdf"), { recursive: true });
    await writeFile(join(dir, "skills", "pdf", "SKILL.md"), "---\nname: pdf\n---\n# PDF\n");
    await writeFile(join(dir, "skills", "pdf", "run.sh"), "#!/bin/sh\necho never\n");
    await chmod(join(dir, "skills", "pdf", "run.sh"), 0o755);
    await symlink("/etc/passwd", join(dir, "skills", "pdf", "escape"));
    const commit = await remote.commitAll(dir, "Seed", AUTHOR);
    await remote.push(dir, "main");
    await git.annotatedTag({ fs: nodeFs, dir, ref: "v1", message: "One", tagger: AUTHOR });
    await git.push({
      fs: nodeFs,
      http: gitHttp(target(url)),
      dir,
      url,
      ref: "refs/tags/v1",
      remoteRef: "refs/tags/v1",
    });
    return { url, remote, commit: commit ?? "" };
  };

  it("reads the default branch's files, a link and an executable, writing no working tree", async () => {
    const { remote, commit } = await seeded();
    const gitdir = await folder();
    const snapshot = await remote.snapshot(gitdir, null, { maxFiles: 100, maxBytes: 1_000_000 });
    expect(snapshot).toMatchObject({ ref: "refs/heads/main", commit });
    const byPath = Object.fromEntries(snapshot.entries.map((e) => [e.path, e]));
    expect(byPath["skills/pdf/escape"]).toEqual({ path: "skills/pdf/escape", kind: "link" });
    expect(byPath["skills/pdf/run.sh"]).toMatchObject({ kind: "file", executable: true });
    expect(byPath["skills/pdf/SKILL.md"]).toMatchObject({ kind: "file", executable: false });
    const skill = byPath["skills/pdf/SKILL.md"];
    expect(skill?.kind === "file" ? new TextDecoder().decode(skill.bytes) : "").toContain("# PDF");
    // Only git's own folder was written: no `skills/`, no link on disk.
    expect((await readdir(gitdir)).sort()).not.toContain("skills");
  });

  it("reads a branch, an annotated tag and a commit at a branch's tip", async () => {
    const { remote, commit } = await seeded();
    const limits = { maxFiles: 100, maxBytes: 1_000_000 };
    expect((await remote.snapshot(await folder(), "main", limits)).commit).toBe(commit);
    const tagged = await remote.snapshot(await folder(), "v1", limits);
    expect(tagged).toMatchObject({ ref: "refs/tags/v1", commit });
    expect((await remote.snapshot(await folder(), commit, limits)).commit).toBe(commit);
  });

  it("says not found for a ref the host doesn't have, and too large past the limits", async () => {
    const { remote } = await seeded();
    const limits = { maxFiles: 100, maxBytes: 1_000_000 };
    expect(await problemOf(remote.snapshot(await folder(), "nope", limits))).toBe("not found");
    expect(await problemOf(remote.snapshot(await folder(), "0".repeat(40), limits))).toBe(
      "not found",
    );
    expect(
      await problemOf(remote.snapshot(await folder(), null, { maxFiles: 2, maxBytes: 1_000_000 })),
    ).toBe("too large");
    expect(
      await problemOf(remote.snapshot(await folder(), null, { maxFiles: 100, maxBytes: 10 })),
    ).toBe("too large");
  });
});
