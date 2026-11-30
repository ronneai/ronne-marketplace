import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { parseAllowedHosts, type Resolver } from "../../../net/endpoint";
import type { JsonAnswer, JsonGetTarget } from "../../../net/json-get";
import { createRoot } from "../../identity/actions/root-account";
import type { CurrentUser } from "../../identity/models/user";
import { kyselyGitRepositoryRepository } from "../repositories/kysely-git-repository-repository";
import {
  addGitRepository,
  type GitDeps,
  type GitRepositoryInput,
  listGitRepositories,
  readGitVisibility,
  updateGitRepository,
} from "./git-repositories";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: CurrentUser;
let deps: GitDeps;
let asked: JsonGetTarget[];
let answers: JsonAnswer[];
let now: Date;
const AUTH_SECRET = "test-secret-test-secret-test-secret-00";
const TOKEN = "github_pat_SECRET_0123456789abcdef";
const dns: Record<string, string[]> = {
  "github.com": ["140.82.112.4"],
  "api.github.com": ["140.82.112.6"],
  "gitlab.com": ["172.65.251.78"],
  "dev.azure.com": ["13.107.42.20"],
  "git.corp": ["93.184.215.14"],
};
const resolve: Resolver = async (host) => {
  const found = dns[host];
  if (!found) throw new Error("ENOTFOUND");
  return found;
};
const actor = () => ({ user: root, ip: "203.0.113.9" });
const input = (extra: Partial<GitRepositoryInput> = {}): GitRepositoryInput => ({
  name: "plugins",
  url: "https://github.com/acme/plugins.git",
  use: "push",
  token: TOKEN,
  ...extra,
});
const ok = (body: unknown): JsonAnswer => ({ status: 200, body });

beforeEach(async () => {
  t = await createTestDb();
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: "correct horse battery",
  });
  root = { id, email: "root@example.com", name: "Root", role: "root", workspaces: {} };
  asked = [];
  answers = [];
  now = new Date("2026-11-30T12:00:00.000Z");
  deps = {
    repo: kyselyGitRepositoryRepository(t.db, t.dialect),
    authSecret: AUTH_SECRET,
    allowedHosts: parseAllowedHosts(""),
    resolve,
    jsonGet: async (target) => {
      asked.push(target);
      return answers.shift() ?? { status: 0, body: null };
    },
    now: () => now,
  };
});
afterEach(() => t.cleanup());

describe("the visibility read from the host (152, 4b)", () => {
  it("reads it on save, with the repository's token, and records it with its time", async () => {
    answers = [ok({ private: true, visibility: "private" })];
    const added = await addGitRepository(deps, actor(), input());
    expect(added).toMatchObject({ visibility: "private", visibilityReadAt: now });
    expect(asked).toEqual([
      {
        url: new URL("https://api.github.com/repos/acme/plugins"),
        headers: expect.objectContaining({ authorization: `Bearer ${TOKEN}` }),
        addresses: ["140.82.112.6"],
      },
    ]);
  });

  it("reads it again on request, and records public, internal or private as the host says", async () => {
    answers = [ok({ visibility: "private" })];
    const added = await addGitRepository(deps, actor(), input());
    for (const visibility of ["public", "internal", "private"] as const) {
      now = new Date(now.getTime() + 60_000);
      answers = [ok({ visibility })];
      expect(await readGitVisibility(deps, added.id)).toEqual({ visibility, outcome: "read" });
      expect((await listGitRepositories(deps, actor()))[0]).toMatchObject({
        visibility,
        visibilityReadAt: now,
      });
    }
  });

  it.each([
    [401, "refused"],
    [403, "refused"],
    [404, "refused"],
    [203, "refused"],
    [302, "unreadable"],
  ] as const)("records unknown when the API answers %i (%s)", async (status, outcome) => {
    answers = [ok({ visibility: "private" })];
    const added = await addGitRepository(deps, actor(), input());
    answers = [{ status, body: null }];
    expect(await readGitVisibility(deps, added.id)).toEqual({ visibility: "unknown", outcome });
    expect((await listGitRepositories(deps, actor()))[0]?.visibility).toBe("unknown");
  });

  it("records unknown for an answer it can't read", async () => {
    answers = [ok({ visibility: "private" })];
    const added = await addGitRepository(deps, actor(), input());
    answers = [ok("<html>sign in</html>")];
    expect(await readGitVisibility(deps, added.id)).toEqual({
      visibility: "unknown",
      outcome: "unreadable",
    });
  });

  it("keeps the last value read, with its time, when the API doesn't answer", async () => {
    answers = [ok({ visibility: "private" })];
    const added = await addGitRepository(deps, actor(), input());
    const readAt = now;
    now = new Date(now.getTime() + 60_000);
    answers = [{ status: 0, body: null }];
    expect(await readGitVisibility(deps, added.id)).toEqual({
      visibility: "unknown",
      outcome: "unreachable",
    });
    expect((await listGitRepositories(deps, actor()))[0]).toMatchObject({
      visibility: "private",
      visibilityReadAt: readAt,
    });
  });

  it.each([500, 502, 503])(
    "keeps the last value read when the API is down (%i)",
    async (status) => {
      answers = [ok({ visibility: "private" })];
      const added = await addGitRepository(deps, actor(), input());
      const readAt = now;
      now = new Date(now.getTime() + 60_000);
      answers = [{ status, body: null }];
      expect(await readGitVisibility(deps, added.id)).toEqual({
        visibility: "unknown",
        outcome: "unreachable",
      });
      expect((await listGitRepositories(deps, actor()))[0]).toMatchObject({
        visibility: "private",
        visibilityReadAt: readAt,
      });
    },
  );

  it("forgets what was read when the URL or the host changes, even when the new read fails", async () => {
    answers = [ok({ visibility: "private" })];
    const added = await addGitRepository(deps, actor(), input());
    // Another repository, and its host's API doesn't answer.
    answers = [{ status: 0, body: null }];
    const moved = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://github.com/acme/public-mirror.git", token: "" }),
    );
    expect(moved).toMatchObject({ visibility: "unknown", visibilityReadAt: null });
    // Back to private, then the host kind changes.
    answers = [ok({ visibility: "private" })];
    await readGitVisibility(deps, added.id);
    const rekinded = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://github.com/acme/public-mirror.git", hostKind: "other", token: "" }),
    );
    expect(rekinded).toMatchObject({ visibility: "unknown" });
    // The same URL and host, only another branch: what was read still holds.
    answers = [ok({ visibility: "private" })];
    await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://github.com/acme/public-mirror.git", token: "" }),
    );
    answers = [{ status: 0, body: null }];
    const kept = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://github.com/acme/public-mirror.git", branch: "feed", token: "" }),
    );
    expect(kept).toMatchObject({ visibility: "private" });
  });

  it("forgets what was read when only the host kind changes", async () => {
    answers = [ok({ visibility: "private" })];
    const added = await addGitRepository(
      deps,
      actor(),
      input({ url: "https://git.corp/acme/plugins.git", hostKind: "gitlab" }),
    );
    expect(added.visibility).toBe("private");
    answers = [{ status: 0, body: null }];
    const rekinded = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://git.corp/acme/plugins.git", hostKind: "github", token: "" }),
    );
    expect(rekinded).toMatchObject({
      hostKind: "github",
      visibility: "unknown",
      visibilityReadAt: null,
    });
  });

  it("a read still running when an edit moves the repository writes nothing", async () => {
    answers = [ok({ visibility: "private" })];
    const added = await addGitRepository(deps, actor(), input());
    // A read of the old URL, held until after the edit.
    let release: (answer: JsonAnswer) => void = () => {};
    const held = new Promise<JsonAnswer>((resolve) => {
      release = resolve;
    });
    const holding = {
      ...deps,
      jsonGet: async (target: JsonGetTarget) => {
        asked.push(target);
        return held;
      },
    };
    const oldRead = readGitVisibility(holding, added.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    answers = [ok({ visibility: "public" })];
    const moved = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://github.com/acme/public-mirror.git", token: "" }),
    );
    expect(moved.visibility).toBe("public");
    release(ok({ visibility: "private" }));
    expect(await oldRead).toEqual({ visibility: "private", outcome: "read" });
    expect((await listGitRepositories(deps, actor()))[0]).toMatchObject({
      url: "https://github.com/acme/public-mirror.git",
      visibility: "public",
    });
  });

  it("reads unknown, without throwing, for an Azure DevOps path that doesn't decode", async () => {
    const added = await addGitRepository(
      deps,
      actor(),
      input({ url: "https://dev.azure.com/acme/P%/_git/r" }),
    );
    expect(added).toMatchObject({ visibility: "unknown", visibilityReadAt: now });
    expect(await readGitVisibility(deps, added.id)).toEqual({
      visibility: "unknown",
      outcome: "not asked",
    });
    expect(asked).toEqual([]);
  });

  it("asks nothing of a host it can't ask, and records unknown", async () => {
    const added = await addGitRepository(
      deps,
      actor(),
      input({ url: "https://git.corp/acme/plugins.git", hostKind: "other" }),
    );
    expect(asked).toEqual([]);
    expect(added).toMatchObject({ visibility: "unknown", visibilityReadAt: now });
    expect(await readGitVisibility(deps, added.id)).toEqual({
      visibility: "unknown",
      outcome: "not asked",
    });
  });

  it("sends the token to no other origin: an API host on an internal address isn't asked", async () => {
    dns["api.github.com"] = ["10.0.0.6"];
    try {
      const added = await addGitRepository(deps, actor(), input());
      expect(added.visibility).toBe("unknown");
      expect(asked).toEqual([]);
      expect(await readGitVisibility(deps, added.id)).toEqual({
        visibility: "unknown",
        outcome: "unreachable",
      });
      expect(asked).toEqual([]);
    } finally {
      dns["api.github.com"] = ["140.82.112.6"];
    }
  });

  it("asks GitLab on its own origin, at the addresses the URL checks found", async () => {
    answers = [ok({ visibility: "internal" })];
    const added = await addGitRepository(
      deps,
      actor(),
      input({ url: "https://gitlab.com/acme/tools/plugins.git" }),
    );
    expect(added.visibility).toBe("internal");
    expect(asked[0]).toMatchObject({
      url: new URL("https://gitlab.com/api/v4/projects/acme%2Ftools%2Fplugins"),
      headers: { "private-token": TOKEN },
      addresses: ["172.65.251.78"],
    });
  });

  it("falls back to Azure DevOps' project when the repository's answer has no visibility", async () => {
    answers = [ok({ id: "r", project: { name: "Plugins" } }), ok({ visibility: "public" })];
    const added = await addGitRepository(
      deps,
      actor(),
      input({ url: "https://dev.azure.com/acme/Plugins/_git/plugins" }),
    );
    expect(added.visibility).toBe("public");
    expect(asked.map((a) => a.url.pathname)).toEqual([
      "/acme/Plugins/_apis/git/repositories/plugins",
      "/acme/_apis/projects/Plugins",
    ]);
    expect(asked.every((a) => a.url.origin === "https://dev.azure.com")).toBe(true);
  });

  it("asks without the token when there's none, or when it doesn't open", async () => {
    answers = [ok({ visibility: "public" })];
    const added = await addGitRepository(deps, actor(), input({ token: "" }));
    expect(added.visibility).toBe("public");
    expect(asked[0]?.headers).not.toHaveProperty("authorization");
    answers = [ok({ visibility: "public" })];
    await readGitVisibility(
      { ...deps, authSecret: "another-secret-another-secret-another-0" },
      added.id,
    );
    expect(asked[1]?.headers).not.toHaveProperty("authorization");
  });

  it("reads it again when an edit saves, and never fails the save", async () => {
    answers = [ok({ visibility: "private" })];
    const added = await addGitRepository(deps, actor(), input());
    answers = [ok({ visibility: "public" })];
    const saved = await updateGitRepository(deps, actor(), added.id, input({ token: "" }));
    expect(saved.visibility).toBe("public");
    const throwing = {
      ...deps,
      jsonGet: async () => {
        throw new Error("network down");
      },
    };
    const kept = await updateGitRepository(throwing, actor(), added.id, input({ branch: "feed" }));
    expect(kept).toMatchObject({ branch: "feed", visibility: "public" });
  });
});
