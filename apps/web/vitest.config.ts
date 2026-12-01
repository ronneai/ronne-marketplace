import { testDefaults } from "@ronneai/config/vitest";
import { defineConfig } from "vitest/config";

// Two projects, so CI can run just the database tests against each server (feature 004):
// - unit: everything else;
// - db: *.db.test.ts, which use a real database, from TEST_DATABASE_URL (in-memory SQLite by default).
// `vitest run` runs both; `vitest run --project db` runs only the database tests.
// The root settings hold no include/exclude: with `extends: true`, Vitest concatenates arrays, so a
// root include would leak into both projects.
const { include = [], ...shared } = testDefaults;
const dbInclude = include.map((pattern) =>
  pattern.replace(/\.test\.\{ts,tsx\}$/, ".db.test.{ts,tsx}"),
);
// The tests that need a git server (152): *.git.test.ts, run only by `pnpm test:git`, against the
// local Gitea of `pnpm test:git:up` (docker/test-git-server.compose.yml).
const gitInclude = include.map((pattern) =>
  pattern.replace(/\.test\.\{ts,tsx\}$/, ".git.test.{ts,tsx}"),
);
// `pnpm test:runtime` (188) runs what runs on a person's Node.js, on the oldest version we support:
// the component tests (`*.test.tsx`) render markup the same on every version, so they run only in
// the full `pnpm test`, on the target. Both projects leave them out, should a `*.db.test.tsx` appear.
// Turborepo hashes RONNE_TEST_SCOPE (turbo.json), so the two runs never share a cached result.
const runtimeOnly = process.env.RONNE_TEST_SCOPE === "runtime";
const runtimeExclude = runtimeOnly ? ["**/*.test.tsx"] : [];

export default defineConfig({
  // The same "@/…" alias as tsconfig.json, which Next.js reads but Vitest doesn't.
  // `@ronneai/core` from its source, so tests don't need `packages/core` built first.
  resolve: {
    // Exact matches, most specific first: `@ronneai/core/pack` is the packer's own entry point.
    alias: [
      { find: /^@\//, replacement: `${new URL("./src/", import.meta.url).pathname}` },
      {
        find: /^@ronneai\/core\/pack$/,
        replacement: new URL("../../packages/core/src/pack/index.ts", import.meta.url).pathname,
      },
      {
        find: /^@ronneai\/core$/,
        replacement: new URL("../../packages/core/src/index.ts", import.meta.url).pathname,
      },
    ],
  },
  // Next.js keeps JSX as-is ("jsx": "preserve"), so tests compile it with React's automatic runtime.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    ...shared,
    projects: [
      // Unit tests never see this clone's settings: a configured clone let an unmocked database
      // call pass here and fail in CI (092, docs/knowledge/unit-tests-and-settings.md).
      {
        extends: true,
        test: {
          name: "unit",
          include,
          exclude: [...dbInclude, ...gitInclude, ...runtimeExclude],
          env: { RONNE_ENV_FILE: ".env.unit-tests-have-none", DATABASE_URL: "", AUTH_SECRET: "" },
          // next-intl's hooks read the real message files, in English unless a test says otherwise (129).
          setupFiles: ["./src/test/intl-setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: dbInclude,
          exclude: runtimeExclude,
          // This clone's settings file stays out, as in the unit project: a value set there for
          // trying something by hand (RONNE_SKILL_SCANNERS, say) would reach the tests.
          env: { RONNE_ENV_FILE: ".env.db-tests-have-none" },
          // On a server, each test file migrates one database and empties it between tests (112).
          setupFiles: ["./src/server/db/testing/db-setup.ts"],
          globalSetup: ["./src/server/db/testing/db-global-setup.ts"],
          // Real schema changes on MySQL, MariaDB and PostgreSQL can take longer than Vitest's 5s
          // default on a shared CI machine (a MySQL migration test timed out there in PR #11).
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: "git",
          include: gitInclude,
          env: {
            RONNE_ENV_FILE: ".env.git-tests-have-none",
            TEST_GIT_SERVER_URL: process.env.TEST_GIT_SERVER_URL ?? "http://127.0.0.1:53000",
          },
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
