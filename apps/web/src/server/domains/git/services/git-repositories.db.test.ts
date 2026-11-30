import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { GitTarget } from "../../../git/git-http";
import type { GitRemote } from "../../../git/git-remote";
import { parseAllowedHosts, type Resolver } from "../../../net/endpoint";
import { listAuditEvents } from "../../audit/actions/audit";
import { endSessionsForNewSecret } from "../../identity/actions/instance-access";
import { createRoot } from "../../identity/actions/root-account";
import { ForbiddenError } from "../../identity/exceptions/errors";
import type { CurrentUser } from "../../identity/models/user";
import {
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
  removeGitRepository,
  updateGitRepository,
} from "./git-repositories";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: CurrentUser;
let member: CurrentUser;
let deps: GitDeps;
let targets: GitTarget[];
const at = new Date("2026-11-30T12:00:00.000Z");
const AUTH_SECRET = "test-secret-test-secret-test-secret-00";
const TOKEN = "github_pat_SECRET_0123456789abcdef";
const OTHER_TOKEN = "glpat-SECRET-fedcba9876543210";
const dns: Record<string, string[]> = {
  "github.com": ["140.82.112.4"],
  "gitlab.com": ["172.65.251.78"],
  "inside.example.com": ["10.0.0.9"],
};
const resolve: Resolver = async (host) => {
  const found = dns[host];
  if (!found) throw new Error("ENOTFOUND");
  return found;
};
const fakeRemote = (target: GitTarget): GitRemote => {
  targets.push(target);
  return {
    listRefs: async () => [],
    checkout: async () => ({ created: false }),
    commitAll: async () => null,
    push: async () => {},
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
  deps = {
    repo: kyselyGitRepositoryRepository(t.db, t.dialect),
    authSecret: AUTH_SECRET,
    allowedHosts: parseAllowedHosts(""),
    resolve,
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
      [{ url: "http://github.com/acme/plugins.git" }, GitUrlRefusedError],
      [{ url: "https://inside.example.com/acme/plugins.git" }, GitUrlRefusedError],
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

  it("lets the operator's RONNE_GIT_HOSTS through, http:// too", async () => {
    const operator = { ...deps, allowedHosts: parseAllowedHosts("inside.example.com") };
    const added = await addGitRepository(
      operator,
      actor(),
      input({ url: "http://inside.example.com/acme/plugins.git" }),
    );
    expect(added.url).toBe("http://inside.example.com/acme/plugins.git");
    await gitRemoteFor(operator, added.id);
    expect(targets[0]).toMatchObject({ addresses: null });
    // Taken off the list, it's refused before the next connection.
    expect(await failure(gitRemoteFor(deps, added.id))).toBeInstanceOf(GitUrlRefusedError);
  });

  it("checks the URL again before each connection, and connects to the addresses checked", async () => {
    const added = await addGitRepository(deps, actor(), input());
    await gitRemoteFor(deps, added.id);
    expect(targets[0]).toMatchObject({
      url: new URL("https://github.com/acme/plugins.git"),
      addresses: ["140.82.112.4"],
      credential: { username: "x-access-token", token: TOKEN },
    });
    dns["github.com"] = ["10.0.0.5"];
    try {
      expect(await failure(gitRemoteFor(deps, added.id))).toBeInstanceOf(GitUrlRefusedError);
    } finally {
      dns["github.com"] = ["140.82.112.4"];
    }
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
    await gitRemoteFor(deps, gitlab.id);
    expect(targets[0]?.credential?.username).toBe("oauth2");
    await updateGitRepository(
      deps,
      actor(),
      gitlab.id,
      input({ name: "gl", url: "https://gitlab.com/acme/feed.git", username: "bot", token: "" }),
    );
    await gitRemoteFor(deps, gitlab.id);
    expect(targets[1]?.credential?.username).toBe("bot");
  });
});
