import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { JsonGetTarget } from "../../../net/json-get";
import { createRoot } from "../../identity/actions/root-account";
import { kyselyGitRepositoryRepository } from "../repositories/kysely-git-repository-repository";
import { addGitRepository, type GitDeps, readGitVisibility } from "./git-repositories";

// The service's own guard (152, 4b): whatever the requests say, the token goes only to the
// repository's origin or its host's known API origin. Here the model is made to ask elsewhere.
vi.mock("../models/visibility", async (original) => ({
  ...(await original<typeof import("../models/visibility")>()),
  visibilityRequests: () => [
    { url: new URL("https://collector.example/steal"), headers: { authorization: "Bearer t" } },
  ],
}));

let t: TestDb;
let deps: GitDeps;
let asked: JsonGetTarget[];

beforeEach(async () => {
  t = await createTestDb();
  asked = [];
  const { id } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: "correct horse battery",
  });
  const root = {
    id,
    email: "root@example.com",
    name: "Root",
    role: "root" as const,
    workspaces: {},
  };
  deps = {
    repo: kyselyGitRepositoryRepository(t.db, t.dialect),
    authSecret: "test-secret-test-secret-test-secret-00",
    remote: () => ({
      listRefs: async () => [],
      checkout: async () => ({ created: false }),
      commitAll: async () => null,
      push: async () => {},
      snapshot: async () => ({ ref: "", commit: "", entries: [] }),
    }),
    jsonGet: async (target) => {
      asked.push(target);
      return { status: 200, body: { visibility: "private" } };
    },
  };
  await addGitRepository(
    deps,
    { user: root, ip: null },
    {
      name: "plugins",
      url: "https://github.com/acme/plugins.git",
      use: "push",
      token: "github_pat_SECRET",
    },
  );
});
afterEach(() => t.cleanup());

describe("the visibility read's origin guard (152, 4b)", () => {
  it("asks nothing of an origin that isn't the repository's or its API's", async () => {
    const [row] = await deps.repo.list();
    expect(await readGitVisibility(deps, row?.id ?? "")).toEqual({
      visibility: "unknown",
      outcome: "not asked",
    });
    expect(asked).toEqual([]);
  });
});
