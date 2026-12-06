import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { GitTarget } from "../../../git/git-http";
import { type GitRemote, GitRemoteError } from "../../../git/git-remote";
import { parseAllowedHosts } from "../../../net/endpoint";
import { listAuditEvents } from "../../audit/actions/audit";
import { endSessionsForNewSecret } from "../../identity/actions/instance-access";
import { createRoot } from "../../identity/actions/root-account";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { CurrentUser } from "../../identity/models/user";
import {
  GitConnectionFailedError,
  GitRepositoryChangedError,
  GitRepositoryNameTakenError,
  GitRepositoryNotFoundError,
  GitTokenUnreadableError,
  GitUrlRefusedError,
  InvalidGitRepositoryError,
} from "../exceptions/errors";
import { kyselyGitRepositoryRepository } from "../repositories/kysely-git-repository-repository";
import {
  addGitRepository,
  type GitDeps,
  type GitRepositoryInput,
  gitRemoteFor,
  listGitRepositories,
  readGitVisibility,
  removeGitRepository,
  testGitConnection,
  updateGitRepository,
} from "./git-repositories";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: CurrentUser;
let member: CurrentUser;
let deps: GitDeps;
let targets: GitTarget[];
/** What the fake host answers the next connections with: its references, or a failure. */
let host: { fail: GitRemoteError | null };
const at = new Date("2026-11-30T12:00:00.000Z");
const AUTH_SECRET = "test-secret-test-secret-test-secret-00";
const TOKEN = "github_pat_SECRET_0123456789abcdef";
const OTHER_TOKEN = "glpat-SECRET-fedcba9876543210";
const fakeRemote = (target: GitTarget): GitRemote => {
  targets.push(target);
  return {
    listRefs: async () => {
      if (host.fail) throw host.fail;
      return [];
    },
    checkout: async () => ({ created: false }),
    commitAll: async () => null,
    push: async () => {},
    snapshot: async () => ({ ref: "", commit: "", entries: [] }),
  };
};
const actor = (user: CurrentUser | null = root) => ({ user, ip: "203.0.113.9" });
const input = (extra: Partial<GitRepositoryInput> = {}): GitRepositoryInput => ({
  name: "plugins",
  url: "https://github.com/acme/plugins.git",
  use: "push",
  token: TOKEN,
  ...extra,
});
const stored = async () => t.db.selectFrom("git_repositories").selectAll().execute();
const audits = async () =>
  (await listAuditEvents(t.db, t.dialect, {})).events.filter((e) =>
    e.action.startsWith("git_repository."),
  );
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
  member = { id: "member-1", email: "m@example.com", name: "M", role: "user", workspaces: {} };
  targets = [];
  host = { fail: null };
  deps = {
    repo: kyselyGitRepositoryRepository(t.db, t.dialect),
    authSecret: AUTH_SECRET,
    remote: fakeRemote,
    now: () => at,
  };
});
afterEach(() => t.cleanup());

describe("git repositories (152)", () => {
  it("adds one: URL as checked, token sealed, nothing of the token returned or audited", async () => {
    const added = await addGitRepository(
      deps,
      actor(),
      input({ url: " https://GitHub.com:443/acme/plugins.git/ " }),
    );
    expect(added).toMatchObject({
      name: "plugins",
      url: "https://github.com/acme/plugins.git",
      host: "github.com",
      hostKind: "github",
      branch: "main",
      use: "push",
      username: null,
      token: "set",
      visibility: "unknown",
    });
    expect(JSON.stringify(added)).not.toContain("SECRET");
    expect(added).not.toHaveProperty("tokenEnc");
    const [row] = await stored();
    expect(row?.token_enc).toMatch(/^v1\./);
    expect(row?.token_enc).not.toContain(TOKEN);
    expect(row?.created_by).toBe(root.id);
    const listed = await listGitRepositories(deps, actor());
    expect(listed).toEqual([added]);
    expect(JSON.stringify(listed)).not.toContain("SECRET");
    const [event] = await audits();
    expect(event).toMatchObject({
      action: "git_repository.created",
      actorId: root.id,
      metadata: {
        name: "plugins",
        host: "github.com",
        branch: "main",
        use: "push",
        tokenChange: "set",
      },
    });
    // Never the token, nor the URL's path beyond the host.
    expect(JSON.stringify(event)).not.toContain("SECRET");
    expect(JSON.stringify(event)).not.toContain("acme/plugins");
  });

  it("adds a read repository without a token", async () => {
    const added = await addGitRepository(deps, actor(), input({ use: "read", token: "" }));
    expect(added.token).toBe("none");
    expect((await stored())[0]?.token_enc).toBeNull();
    expect((await audits())[0]?.metadata).not.toHaveProperty("tokenChange");
  });

  it("keeps the token on an edit with the field left empty", async () => {
    const added = await addGitRepository(deps, actor(), input());
    const before = (await stored())[0]?.token_enc;
    const saved = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ branch: "plugins", token: "" }),
    );
    expect(saved).toMatchObject({ branch: "plugins", token: "set" });
    expect((await stored())[0]?.token_enc).toBe(before);
    expect((await audits())[0]?.metadata).not.toHaveProperty("tokenChange");
    const { remote: _r } = await gitRemoteFor(deps, added.id);
    expect(targets[0]?.credential?.token).toBe(TOKEN);
  });

  it("replaces the token with a typed one", async () => {
    const added = await addGitRepository(deps, actor(), input());
    await updateGitRepository(deps, actor(), added.id, input({ token: OTHER_TOKEN }));
    targets = [];
    await gitRemoteFor(deps, added.id);
    expect(targets[0]?.credential?.token).toBe(OTHER_TOKEN);
    expect((await audits()).map((e) => e.metadata?.tokenChange)).toContain("replaced");
  });

  it("removes the token when asked", async () => {
    const added = await addGitRepository(deps, actor(), input());
    const saved = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ token: "", removeToken: true }),
    );
    expect(saved.token).toBe("none");
    expect((await stored())[0]?.token_enc).toBeNull();
    expect((await audits()).map((e) => e.metadata?.tokenChange)).toContain("removed");
    targets = [];
    await gitRemoteFor(deps, added.id);
    expect(targets[0]?.credential).toBeNull();
  });

  it("removes the kept token when the URL's origin changes, unless a new one is typed", async () => {
    const added = await addGitRepository(deps, actor(), input());
    // Same origin, another path: the token stays.
    await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://github.com/acme/feed.git", token: "" }),
    );
    expect((await listGitRepositories(deps, actor()))[0]?.token).toBe("set");
    // Another host: it goes.
    const moved = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://gitlab.com/acme/feed.git", token: "" }),
    );
    expect(moved).toMatchObject({ host: "gitlab.com", token: "none" });
    expect((await stored())[0]?.token_enc).toBeNull();
    expect((await audits()).map((e) => e.metadata?.tokenChange)).toContain("removed");
    // With a new token typed alongside, the new one is kept for the new origin.
    const typed = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: "https://github.com/acme/feed.git", token: OTHER_TOKEN }),
    );
    expect(typed.token).toBe("set");
    await gitRemoteFor(deps, added.id);
    expect(targets.at(-1)?.credential?.token).toBe(OTHER_TOKEN);
  });

  it("binds the token to its row and origin: a copied or re-pointed value doesn't open", async () => {
    const first = await addGitRepository(deps, actor(), input());
    const second = await addGitRepository(deps, actor(), input({ name: "feed", token: "" }));
    const sealed = (await stored()).find((r) => r.id === first.id)?.token_enc ?? null;
    // Copied onto another row.
    await t.db
      .updateTable("git_repositories")
      .set({ token_enc: sealed })
      .where("id", "=", second.id)
      .execute();
    // Pointed at another host behind the service's back.
    await t.db
      .updateTable("git_repositories")
      .set({ url: "https://gitlab.com/acme/plugins.git" })
      .where("id", "=", first.id)
      .execute();
    targets = [];
    const listed = await listGitRepositories(deps, actor());
    expect(listed.map((r) => [r.name, r.token])).toEqual([
      ["feed", "unreadable"],
      ["plugins", "unreadable"],
    ]);
    for (const id of [first.id, second.id])
      expect(await failure(gitRemoteFor(deps, id))).toBeInstanceOf(GitTokenUnreadableError);
    expect(targets).toEqual([]);
  });

  it("reads a token another AUTH_SECRET sealed as unreadable", async () => {
    const added = await addGitRepository(deps, actor(), input());
    const other = { ...deps, authSecret: "another-secret-another-secret-another-0" };
    expect((await listGitRepositories(other, actor()))[0]?.token).toBe("unreadable");
    expect(await failure(gitRemoteFor(other, added.id))).toBeInstanceOf(GitTokenUnreadableError);
    // Typing it again under this secret makes it work.
    await updateGitRepository(other, actor(), added.id, input({ token: OTHER_TOKEN }));
    expect((await listGitRepositories(other, actor()))[0]?.token).toBe("set");
  });

  it("re-seals the tokens on rotate-secret, and leaves one the old key can't open", async () => {
    const next = "rotated-secret-rotated-secret-rotated-0";
    const kept = await addGitRepository(deps, actor(), input());
    const lost = await addGitRepository(deps, actor(), input({ name: "lost" }));
    // `lost` was sealed under an even older secret.
    const older = { ...deps, authSecret: "older-secret-older-secret-older-secr-0" };
    await updateGitRepository(older, actor(), lost.id, input({ name: "lost", token: TOKEN }));
    const result = await endSessionsForNewSecret(t.db, t.dialect, () => {}, {
      from: AUTH_SECRET,
      to: next,
    });
    expect(result).toMatchObject({ gitTokens: 1, gitUnreadable: 1 });
    const rotated = { ...deps, authSecret: next };
    const listed = await listGitRepositories(rotated, actor());
    expect(Object.fromEntries(listed.map((r) => [r.name, r.token]))).toEqual({
      lost: "unreadable",
      plugins: "set",
    });
    await gitRemoteFor(rotated, kept.id);
    expect(targets[0]?.credential?.token).toBe(TOKEN);
    expect((await listGitRepositories(deps, actor()))[1]?.token).toBe("unreadable");
    const [rotation] = (await listAuditEvents(t.db, t.dialect, {})).events.filter(
      (e) => e.action === "instance.secret_rotated",
    );
    expect(rotation?.metadata).toMatchObject({ gitTokensReencrypted: 1 });
  });

  it("removes a repository and its token, audited", async () => {
    const added = await addGitRepository(deps, actor(), input());
    await removeGitRepository(deps, actor(), added.id);
    expect(await stored()).toEqual([]);
    expect((await audits())[0]).toMatchObject({
      action: "git_repository.removed",
      metadata: { name: "plugins", host: "github.com", tokenChange: "removed" },
    });
    expect(await failure(removeGitRepository(deps, actor(), added.id))).toBeInstanceOf(
      GitRepositoryNotFoundError,
    );
    expect(await failure(gitRemoteFor(deps, added.id))).toBeInstanceOf(GitRepositoryNotFoundError);
  });

  it("is root's alone, on the server: nobody else lists, adds, edits or removes", async () => {
    const added = await addGitRepository(deps, actor(), input());
    for (const who of [member, null]) {
      expect(await failure(listGitRepositories(deps, actor(who)))).toBeInstanceOf(ForbiddenError);
      expect(
        await failure(addGitRepository(deps, actor(who), input({ name: "x" }))),
      ).toBeInstanceOf(ForbiddenError);
      expect(
        await failure(updateGitRepository(deps, actor(who), added.id, input())),
      ).toBeInstanceOf(ForbiddenError);
      expect(await failure(removeGitRepository(deps, actor(who), added.id))).toBeInstanceOf(
        ForbiddenError,
      );
    }
    expect(await stored()).toHaveLength(1);
    expect(await audits()).toHaveLength(1);
  });

  it("refuses what can't be saved, before writing anything", async () => {
    const cases: [Partial<GitRepositoryInput>, new (...a: never[]) => Error][] = [
      [{ name: "Plugins" }, InvalidGitRepositoryError],
      [{ name: "-x" }, InvalidGitRepositoryError],
      [{ url: "" }, InvalidGitRepositoryError],
      [{ url: "https://github.com/acme/plugins.git?ref=main" }, GitUrlRefusedError],
      [{ url: "https://x:y@github.com/acme/plugins.git" }, GitUrlRefusedError],
      [{ hostKind: "sourcehut" }, InvalidGitRepositoryError],
      [{ branch: "feature..x" }, InvalidGitRepositoryError],
      [{ branch: "has space" }, InvalidGitRepositoryError],
      [{ use: "write" }, InvalidGitRepositoryError],
      [{ token: "line\nbreak" }, InvalidGitRepositoryError],
      [{ token: "x".repeat(4097) }, InvalidGitRepositoryError],
    ];
    for (const [extra, kind] of cases)
      expect(
        await failure(addGitRepository(deps, actor(), input(extra))),
        JSON.stringify(extra),
      ).toBeInstanceOf(kind);
    expect(
      await failure(addGitRepository({ ...deps, authSecret: null }, actor(), input())),
    ).toMatchObject({ field: "noAuthSecret" });
    expect(await stored()).toEqual([]);
    expect(await audits()).toEqual([]);
  });

  it("takes any host over https://, the company's network included (owner, 2026-11-30)", async () => {
    const added = await addGitRepository(
      deps,
      actor(),
      input({ url: "https://gitlab.corp:3000/acme/plugins.git" }),
    );
    expect(added).toMatchObject({
      url: "https://gitlab.corp:3000/acme/plugins.git",
      needsHttps: false,
    });
    targets = [];
    await gitRemoteFor(deps, added.id);
    expect(targets[0]).toMatchObject({
      url: new URL("https://gitlab.corp:3000/acme/plugins.git"),
      addresses: null,
      credential: { token: TOKEN },
    });
  });

  it.each([
    ["unreachable", new GitRemoteError("unreachable", "timed out"), "unreachable"],
    ["refused", new GitRemoteError("refused", "HTTP 401"), "refused"],
    ["not found", new GitRemoteError("not found", "HTTP 404"), "notFound"],
  ] as const)(
    "refuses to add a repository the host answers %s to, writing nothing",
    async (_n, fail, reason) => {
      host.fail = fail;
      const error = await failure(addGitRepository(deps, actor(), input()));
      expect(error).toBeInstanceOf(GitConnectionFailedError);
      expect(error).toMatchObject({ reason, host: "github.com" });
      expect(String((error as Error).message)).not.toContain("SECRET");
      expect(await stored()).toEqual([]);
      expect(await audits()).toEqual([]);
    },
  );

  it("says a refusal without a token as such", async () => {
    host.fail = new GitRemoteError("refused", "HTTP 401");
    expect(await failure(addGitRepository(deps, actor(), input({ token: "" })))).toMatchObject({
      reason: "refusedNoToken",
    });
  });

  it("checks an edit again only when it changes the connection, and writes nothing when it fails", async () => {
    const added = await addGitRepository(deps, actor(), input());
    const kept = (await stored())[0];
    host.fail = new GitRemoteError("unreachable", "down");
    // The name, the branch and the use don't change the connection: saved without connecting.
    targets = [];
    const renamed = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ name: "feed", branch: "plugins", use: "both", token: "" }),
    );
    expect(renamed).toMatchObject({ name: "feed", branch: "plugins", use: "both" });
    expect(targets).toEqual([]);
    // Each of these does, and is refused while the host doesn't answer.
    for (const change of [
      { url: "https://github.com/acme/other.git" },
      { hostKind: "gitlab" },
      { username: "bot" },
      { token: OTHER_TOKEN },
      { removeToken: true },
    ]) {
      const before = (await stored())[0];
      expect(
        await failure(
          updateGitRepository(
            deps,
            actor(),
            added.id,
            input({ name: "feed", token: "", ...change }),
          ),
        ),
        JSON.stringify(change),
      ).toBeInstanceOf(GitConnectionFailedError);
      expect((await stored())[0], JSON.stringify(change)).toEqual(before);
    }
    expect((await stored())[0]?.token_enc).toBe(kept?.token_enc);
    expect((await audits()).filter((e) => e.action === "git_repository.updated")).toHaveLength(1);
  });

  it("keeps the token out of every returned value and every audit row, and the URL's path too", async () => {
    const returned: unknown[] = [];
    const added = await addGitRepository(deps, actor(), input());
    returned.push(added);
    returned.push(
      await updateGitRepository(deps, actor(), added.id, input({ token: OTHER_TOKEN })),
    );
    returned.push(await updateGitRepository(deps, actor(), added.id, input({ token: "" })));
    returned.push(
      await updateGitRepository(
        deps,
        actor(),
        added.id,
        input({ url: "https://gitlab.com/acme/feed.git", token: TOKEN }),
      ),
    );
    returned.push(await listGitRepositories(deps, actor()));
    returned.push((await gitRemoteFor(deps, added.id)).repository);
    returned.push(await removeGitRepository(deps, actor(), added.id));
    // Returned values: never the token, typed or sealed.
    for (const value of returned) {
      const text = JSON.stringify(value) ?? "";
      expect(text).not.toContain("SECRET");
      expect(text).not.toContain("v1.");
    }
    // Every audit row, as stored: never the token, sealed or not, nor the path beyond the host.
    const rows = await t.db.selectFrom("audit_log").selectAll().execute();
    expect(rows.filter((r) => String(r.action).startsWith("git_repository."))).toHaveLength(5);
    for (const row of rows) {
      const text = JSON.stringify(row);
      expect(text).not.toContain("SECRET");
      expect(text).not.toContain("v1.");
      expect(text).not.toContain("acme/");
    }
  });

  it("refuses a name two saves take at once with the name-taken error, on every database", async () => {
    const adds = await Promise.allSettled([
      addGitRepository(deps, actor(), input()),
      addGitRepository(deps, actor(), input({ token: OTHER_TOKEN })),
      addGitRepository(deps, actor(), input()),
    ]);
    expect(adds.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of adds)
      if (r.status === "rejected") expect(r.reason).toBeInstanceOf(GitRepositoryNameTakenError);
    const a = await addGitRepository(deps, actor(), input({ name: "a", token: "" }));
    const b = await addGitRepository(deps, actor(), input({ name: "b", token: "" }));
    const renames = await Promise.allSettled([
      updateGitRepository(deps, actor(), a.id, input({ name: "c", token: "" })),
      updateGitRepository(deps, actor(), b.id, input({ name: "c", token: "" })),
    ]);
    expect(renames.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of renames)
      if (r.status === "rejected") expect(r.reason).toBeInstanceOf(GitRepositoryNameTakenError);
    expect((await stored()).map((r) => r.name).sort()).toEqual(
      expect.arrayContaining(["c", "plugins"]),
    );
  });

  it("lets every other failure through as it is: only a name clash reads as name taken", async () => {
    const added = await addGitRepository(deps, actor(), input());
    await removeGitRepository(deps, actor(), added.id);
    expect(await failure(updateGitRepository(deps, actor(), added.id, input()))).toBeInstanceOf(
      GitRepositoryNotFoundError,
    );
    const broken = new Error("the database went away");
    const failing = (at: "insert" | "update") => ({
      ...deps,
      repo: {
        ...deps.repo,
        transaction: <T>(work: (repo: GitDeps["repo"]) => Promise<T>) =>
          deps.repo.transaction((repo) =>
            work({
              ...repo,
              [at]: async () => {
                throw broken;
              },
            }),
          ),
      },
    });
    expect(await failure(addGitRepository(failing("insert"), actor(), input()))).toBe(broken);
    const kept = await addGitRepository(deps, actor(), input({ name: "kept", token: "" }));
    expect(
      await failure(
        updateGitRepository(failing("update"), actor(), kept.id, input({ name: "kept" })),
      ),
    ).toBe(broken);
    expect((await stored()).map((r) => r.name)).toEqual(["kept"]);
  });

  it("replaces a token only over the value read, as rotate-secret does", async () => {
    const added = await addGitRepository(deps, actor(), input());
    const kept = (await stored())[0]?.token_enc as string;
    expect(await deps.repo.replaceToken(added.id, "v1.stale.value", "v1.new.value")).toBe(false);
    expect((await stored())[0]?.token_enc).toBe(kept);
    expect(await deps.repo.replaceToken(added.id, kept, "v1.new.value")).toBe(true);
    expect((await stored())[0]?.token_enc).toBe("v1.new.value");
  });

  it("refuses an edit whose connection another save changed after it was read", async () => {
    const added = await addGitRepository(deps, actor(), input({ username: "alice" }));
    // Another save sets a new user name between this edit's first read and its locked write.
    const meddle = async () => {
      await t.db
        .updateTable("git_repositories")
        .set({ username: "bob" })
        .where("id", "=", added.id)
        .execute();
    };
    const racing: GitDeps = {
      ...deps,
      repo: {
        ...deps.repo,
        byId: async (id, lock) => {
          const row = await deps.repo.byId(id, lock);
          if (!lock) await meddle();
          return row;
        },
      },
    };
    // A name-only edit, which doesn't connect, and an edit that does.
    for (const change of [{ name: "feed" }, { name: "feed", token: OTHER_TOKEN }]) {
      await t.db
        .updateTable("git_repositories")
        .set({ username: "alice" })
        .where("id", "=", added.id)
        .execute();
      const before = (await stored())[0];
      expect(
        await failure(
          updateGitRepository(
            racing,
            actor(),
            added.id,
            input({ username: "alice", token: "", ...change }),
          ),
        ),
        JSON.stringify(change),
      ).toBeInstanceOf(GitRepositoryChangedError);
      // Only the other save's change is there: nothing of this edit.
      expect((await stored())[0]).toEqual({ ...before, username: "bob" });
    }
    expect((await audits()).filter((e) => e.action === "git_repository.updated")).toEqual([]);
  });

  it("keeps names unique", async () => {
    const first = await addGitRepository(deps, actor(), input());
    expect(await failure(addGitRepository(deps, actor(), input()))).toBeInstanceOf(
      GitRepositoryNameTakenError,
    );
    const second = await addGitRepository(deps, actor(), input({ name: "feed" }));
    expect(
      await failure(updateGitRepository(deps, actor(), second.id, input({ name: "plugins" }))),
    ).toBeInstanceOf(GitRepositoryNameTakenError);
    // Its own name again is fine.
    await updateGitRepository(deps, actor(), first.id, input({ token: "" }));
  });

  it("guesses the host kind and sends each host's user name, root's when typed", async () => {
    const gitlab = await addGitRepository(
      deps,
      actor(),
      input({ name: "gl", url: "https://gitlab.com/acme/feed.git" }),
    );
    expect(gitlab.hostKind).toBe("gitlab");
    targets = [];
    await gitRemoteFor(deps, gitlab.id);
    expect(targets[0]?.credential?.username).toBe("oauth2");
    await updateGitRepository(
      deps,
      actor(),
      gitlab.id,
      input({ name: "gl", url: "https://gitlab.com/acme/feed.git", username: "bot", token: "" }),
    );
    await gitRemoteFor(deps, gitlab.id);
    expect(targets.at(-1)?.credential?.username).toBe("bot");
  });
});

describe("plain http:// (211)", () => {
  const HTTP_URL = "http://gitlab.corp:3000/acme/plugins.git";
  /** The operator listed the host in RONNE_GIT_HTTP_HOSTS. */
  const listed = (): GitDeps => ({ ...deps, httpHosts: parseAllowedHosts("gitlab.corp") });

  it("refuses to add or test one on a host the operator doesn't list: nothing sent or written", async () => {
    for (const run of [
      () => addGitRepository(deps, actor(), input({ url: HTTP_URL })),
      () => testGitConnection(deps, actor(), input({ url: HTTP_URL }), null),
      () =>
        addGitRepository(
          { ...deps, httpHosts: parseAllowedHosts("other.corp") },
          actor(),
          input({ url: HTTP_URL }),
        ),
    ]) {
      const error = await failure(run());
      expect(error).toBeInstanceOf(GitUrlRefusedError);
      expect(error).toMatchObject({ problem: "not https", reason: "notHttps" });
    }
    expect(targets).toEqual([]);
    expect(await stored()).toEqual([]);
    expect(await audits()).toEqual([]);
  });

  it("takes one on a listed host, and connects to it with its token", async () => {
    const added = await addGitRepository(listed(), actor(), input({ url: HTTP_URL }));
    expect(added).toMatchObject({ url: HTTP_URL, needsHttps: false });
    targets = [];
    await gitRemoteFor(listed(), added.id);
    expect(targets[0]).toMatchObject({ url: new URL(HTTP_URL), credential: { token: TOKEN } });
  });

  it("stops connecting to one saved before, once its host isn't listed, and says it needs https", async () => {
    const added = await addGitRepository(listed(), actor(), input({ url: HTTP_URL }));
    targets = [];
    const asked: unknown[] = [];
    expect(await listGitRepositories(deps, actor())).toMatchObject([
      { id: added.id, url: HTTP_URL, needsHttps: true },
    ]);
    for (const run of [
      () => gitRemoteFor(deps, added.id),
      () =>
        readGitVisibility(
          {
            ...deps,
            jsonGet: async (target) => {
              asked.push(target);
              return { status: 200, body: {} };
            },
          },
          added.id,
        ),
      () => testGitConnection(deps, actor(), input({ url: HTTP_URL, token: "" }), added.id),
      // Even a new name alone: the address shown must change before anything is saved.
      () => updateGitRepository(deps, actor(), added.id, input({ name: "renamed", url: HTTP_URL })),
    ])
      expect(await failure(run())).toMatchObject({ problem: "not https" });
    // The token never went anywhere: no git client made, no host API asked.
    expect(targets).toEqual([]);
    expect(asked).toEqual([]);
    expect((await stored())[0]).toMatchObject({ name: "plugins", url: HTTP_URL });
  });

  it("is fixed by editing the address to https://: the old token isn't kept for the new origin", async () => {
    const added = await addGitRepository(listed(), actor(), input({ url: HTTP_URL }));
    const https = "https://gitlab.corp:3000/acme/plugins.git";
    const fixed = await updateGitRepository(
      deps,
      actor(),
      added.id,
      input({ url: https, token: "" }),
    );
    expect(fixed).toMatchObject({ url: https, needsHttps: false, token: "none" });
    targets = [];
    await gitRemoteFor(deps, added.id);
    expect(targets[0]).toMatchObject({ url: new URL(https), credential: null });
  });

  it("can be removed while it needs https", async () => {
    const added = await addGitRepository(listed(), actor(), input({ url: HTTP_URL }));
    await removeGitRepository(deps, actor(), added.id);
    expect(await stored()).toEqual([]);
  });
});
