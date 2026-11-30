import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { GitTarget } from "../../../git/git-http";
import { type GitRef, type GitRemote, GitRemoteError } from "../../../git/git-remote";
import { parseAllowedHosts, type Resolver } from "../../../net/endpoint";
import type { JsonAnswer } from "../../../net/json-get";
import { createRoot } from "../../identity/actions/root-account";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { CurrentUser } from "../../identity/models/user";
import { GitTokenUnreadableError, GitUrlRefusedError } from "../exceptions/errors";
import { kyselyGitRepositoryRepository } from "../repositories/kysely-git-repository-repository";
import {
  addGitRepository,
  type GitDeps,
  type GitRepositoryInput,
  listGitRepositories,
  testGitConnection,
} from "./git-repositories";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: CurrentUser;
let deps: GitDeps;
let targets: GitTarget[];
let refs: GitRef[] | GitRemoteError;
let answers: JsonAnswer[];
const now = new Date("2026-11-30T12:00:00.000Z");
const TOKEN = "github_pat_SECRET_0123456789abcdef";
const dns: Record<string, string[]> = {
  "github.com": ["140.82.112.4"],
  "api.github.com": ["140.82.112.6"],
  "gitlab.com": ["172.65.251.78"],
};
const resolve: Resolver = async (host) => {
  const found = dns[host];
  if (!found) throw new Error("ENOTFOUND");
  return found;
};
const remote = (target: GitTarget): GitRemote => {
  targets.push(target);
  return {
    listRefs: async () => {
      if (refs instanceof GitRemoteError) throw refs;
      return refs;
    },
    checkout: async () => ({ created: false }),
    commitAll: async () => null,
    push: async () => {},
  };
};
const input = (extra: Partial<GitRepositoryInput> = {}): GitRepositoryInput => ({
  name: "plugins",
  url: "https://github.com/acme/plugins.git",
  use: "push",
  token: TOKEN,
  ...extra,
});
const actor = (user: CurrentUser | null = root) => ({ user, ip: null });
const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
};

beforeEach(async () => {
  t = await createTestDb();
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: "correct horse battery",
  });
  root = { id, email: "root@example.com", name: "Root", role: "root", workspaces: {} };
  targets = [];
  refs = [
    { ref: "HEAD", oid: "a".repeat(40) },
    { ref: "refs/heads/main", oid: "a".repeat(40) },
  ];
  answers = [];
  deps = {
    repo: kyselyGitRepositoryRepository(t.db, t.dialect),
    authSecret: "test-secret-test-secret-test-secret-00",
    allowedHosts: parseAllowedHosts(""),
    resolve,
    remote,
    jsonGet: async () => answers.shift() ?? { status: 0, body: null },
    now: () => now,
  };
});
afterEach(() => t.cleanup());

describe("Test connection (152)", () => {
  it("says the branch was found, and what the host says of the visibility", async () => {
    answers = [{ status: 200, body: { visibility: "private" } }];
    expect(await testGitConnection(deps, actor(), input(), null)).toEqual({
      result: "found",
      host: "github.com",
      branch: "main",
      use: "push",
      withToken: true,
      visibility: { visibility: "private", outcome: "read" },
    });
    expect(targets[0]).toMatchObject({
      url: new URL("https://github.com/acme/plugins.git"),
      addresses: ["140.82.112.4"],
      credential: { username: "x-access-token", token: TOKEN },
    });
    // Nothing saved by a test of an unsaved form.
    expect(await listGitRepositories(deps, actor())).toEqual([]);
  });

  it("finds the branch by its exact name, never by a part of another", async () => {
    refs = [{ ref: "refs/heads/main", oid: "a".repeat(40) }];
    for (const branch of ["ain", "mai", "heads/main"])
      expect((await testGitConnection(deps, actor(), input({ branch }), null)).result, branch).toBe(
        "no branch",
      );
  });

  it("says whether a token went with the test", async () => {
    refs = new GitRemoteError("refused", "HTTP 401");
    expect((await testGitConnection(deps, actor(), input({ token: "" }), null)).withToken).toBe(
      false,
    );
    expect((await testGitConnection(deps, actor(), input(), null)).withToken).toBe(true);
  });

  it("says when there's no such branch yet", async () => {
    answers = [{ status: 200, body: { visibility: "private" } }];
    expect(
      (await testGitConnection(deps, actor(), input({ branch: "plugins" }), null)).result,
    ).toBe("no branch");
  });

  it.each([
    [new GitRemoteError("refused", "HTTP 401"), "refused"],
    [new GitRemoteError("not found", "HTTP 404"), "not found"],
    [new GitRemoteError("unreachable", "timed out"), "unreachable"],
    [new GitRemoteError("protocol", "HTML"), "unreachable"],
    [new GitRemoteError("other origin", "redirect"), "unreachable"],
  ] as const)("says %s as %s, without reading the visibility", async (error, result) => {
    refs = error;
    expect(await testGitConnection(deps, actor(), input(), null)).toEqual({
      result,
      host: "github.com",
      branch: "main",
      use: "push",
      withToken: true,
      visibility: null,
    });
  });

  it("uses the kept token when none is typed, and records the visibility read", async () => {
    answers = [{ status: 200, body: { visibility: "public" } }];
    const added = await addGitRepository(deps, actor(), input());
    targets = [];
    answers = [{ status: 200, body: { visibility: "private" } }];
    const tested = await testGitConnection(deps, actor(), input({ token: "" }), added.id);
    expect(tested.visibility?.visibility).toBe("private");
    expect(targets[0]?.credential?.token).toBe(TOKEN);
    expect((await listGitRepositories(deps, actor()))[0]?.visibility).toBe("private");
  });

  it("never sends the kept token to another origin, nor records what it read there", async () => {
    answers = [{ status: 200, body: { visibility: "private" } }];
    const added = await addGitRepository(deps, actor(), input());
    targets = [];
    answers = [{ status: 200, body: { visibility: "public" } }];
    await testGitConnection(
      deps,
      actor(),
      input({ url: "https://gitlab.com/acme/plugins.git", token: "" }),
      added.id,
    );
    expect(targets[0]?.credential).toBeNull();
    expect((await listGitRepositories(deps, actor()))[0]?.visibility).toBe("private");
  });

  it("tests without the kept token when the form asks to remove it", async () => {
    const added = await addGitRepository(deps, actor(), input());
    targets = [];
    await testGitConnection(deps, actor(), input({ token: "", removeToken: true }), added.id);
    expect(targets[0]?.credential).toBeNull();
  });

  it("says the kept token can't be read, rather than test without it", async () => {
    const added = await addGitRepository(deps, actor(), input());
    const other = { ...deps, authSecret: "another-secret-another-secret-another-0" };
    expect(
      await failure(testGitConnection(other, actor(), input({ token: "" }), added.id)),
    ).toBeInstanceOf(GitTokenUnreadableError);
  });

  it("refuses a URL the checks refuse, before connecting", async () => {
    expect(
      await failure(
        testGitConnection(
          deps,
          actor(),
          input({ url: "http://github.com/acme/plugins.git" }),
          null,
        ),
      ),
    ).toBeInstanceOf(GitUrlRefusedError);
    expect(targets).toEqual([]);
  });

  it("is root's alone", async () => {
    for (const who of [
      { id: "m", email: "m@x.com", name: "M", role: "user" as const, workspaces: {} },
      null,
    ])
      expect(await failure(testGitConnection(deps, actor(who), input(), null))).toBeInstanceOf(
        ForbiddenError,
      );
    expect(targets).toEqual([]);
  });
});
