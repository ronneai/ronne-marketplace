# Which tests run where

The checks had grown slow: on a pull request the MySQL job took about 9 minutes and the
end-to-end job about 6. The owner asked for checks that run what a change needs, without
redundancy (2026-10-08). Feature 112 did that (tasks 10–13): on its own pull request (#150), with
every database test running, MySQL took 4.8 minutes and the end-to-end check 4.0. Read this before adding a database
test, an end-to-end test, or a CI job, and keep the table below current when you do.

## The three kinds of test

| Kind | Where it runs | What it's for |
|---|---|---|
| Unit and component tests (`pnpm test`) | Node, jsdom, and **SQLite in memory** for the `db` project | Every rule and screen, fast. All of them run on every commit and in CI |
| Database tests (`*.db.test.ts`, `pnpm test:db`) | SQLite in `pnpm test`; **PostgreSQL, MySQL and MariaDB** in `database.yml` and `pnpm test:db:<server>` | Dialect differences (SQLite accepts what the servers refuse), locks, transactions, and the edge cases a browser never reaches |
| Search engine tests (`opensearch-index.engine.test.ts`, `solr-index.engine.test.ts`, `pnpm test:search`) | Skipped in `pnpm test`; **OpenSearch 2.19 and 3.10, Elasticsearch 8.19 and 9.5, Solr 9.10 and 10.1** in `search.yml`, one engine a job, a secured Elasticsearch 9.5 that Ronne reaches with an API key, and a Solr 10.1 with basic authentication; locally against an OpenSearch (`RONNE_TEST_OPENSEARCH_URL`) or a SolrCloud (`RONNE_TEST_SOLR_URL`) of your own | The conformance suite (205) on each supported version: the mapping, the analyzer, typos, prefixes, ranking, the workspace filter and `_bulk` as each engine really answers. The adapter's own logic, its failures and its credentials are in `pnpm test`, against recorded answers and plain Node servers. Elasticsearch only in CI (dependency exception E-17) |
| Git server tests (`*.git.test.ts`, `pnpm test:git`) | A local **Gitea** (`pnpm test:git:up`, `docker/test-git-server.compose.yml`) and `database.yml`'s `Git server tests` job; never in `pnpm test`. The end-to-end run starts the same Gitea for `git-repositories.e2e.ts` (`e2e.yml`) | The git client (152) against a real smart HTTP server: listing references, cloning, committing, a fast-forward push, a refused one. Gitea (MIT) comes from `docker.gitea.com`, not Docker Hub, so it counts against no pull budget. What a real server can't show (a redirect to another origin, where the token goes) is in `git-http.test.ts`, with plain Node servers, in `pnpm test` |
| End-to-end (`pnpm test:e2e`) | A production build against a throwaway **SQLite** instance, in Chromium, phones (also WebKit) and a tablet | That the pieces work together on every screen |

**Why database tests stay** although the end-to-end tests cover the same flows: the end-to-end
tests only ever run on SQLite, so they can't catch a query PostgreSQL or MySQL refuses, and they
walk the happy path of a few flows, where the database tests hold hundreds of edge cases (two
releases at once, a yanked dependency, a cycle) at a fraction of the cost.

## What runs where (CI)

On 2026-10-09 a day of pushes and pull requests used up Docker Hub's pulls (see
[docker-hub-pulls.md](docker-hub-pulls.md)), and every push started about 35 jobs. So a pull
request now runs what its change can break. The suites a change rarely touches run when their files
change, every night on `main` (`nightly.yml`), and in every release run (`release.yml`, the dry
run included), so a release is checked as fully as before.

| Suite | Draft pull request | Pull request | Push to `main` | Nightly | Release |
|---|---|---|---|---|---|
| `ci.yml`: lint, typecheck, tests, build; witness; licenses and audit | ✓ | ✓ | ✓ | licenses and audit | ✓ |
| CodeQL | ✓ | ✓ | ✓ | weekly | — |
| End-to-end, two halves (`e2e.yml`) | — | ✓, phones on the iPhone only | ✓ | ✓ | ✓ |
| Database servers (`database.yml`) | — | the scope below | all | all | all |
| Git server (`database.yml`'s `Git server tests`, 152) | — | ✓ | ✓ | ✓ | ✓ |
| Search engines (`search.yml`, 206, 207: OpenSearch 2.19 and 3.10, Elasticsearch 8.19 and 9.5, Solr 9.10 and 10.1) | — | when the search code changes | ✓ | ✓ | ✓ |
| Docker image (`image.yml`) | — | amd64, when its files change | both architectures | both, scanned | both |
| Server package (`server-package.yml`: install, services, bundles, `.deb`/`.rpm`) | — | when its files change | — | ✓ | ✓ |
| Install scripts (`install-scripts.yml`) | — | when they change | — | ✓ | ✓ |
| `rmk` and `rmk-mcp` on Windows (`clients-windows.yml`, 121: the only Windows check, as the server runs on Linux and macOS) | — | when `core`, `cli` or `mcp` change | ✓ | ✓ | — |

- **Drafts** run only the light checks (`changes.yml`'s `full`). Marking one ready for review
  (`ready_for_review`) runs the rest, and so does every push after that. Open a pull request as a
  draft while you're still pushing to it.
- **"When its files change"** is `packages/repo-tools/src/ci-scope.js`, through `changes.yml`'s
  `image`, `server` and `install` outputs:
  - the image: the `Dockerfile`, `.dockerignore`, `compose.yaml`, `docker/`, the build-image
    action, the web app's `next.config` and `scripts/`, `scripts/install/` (the image job runs
    install.sh against it) and `scripts/skill-scanner/` (it builds the scanner's container, runs its
    tests, and probes it behind the proxy's scan key: 156);
  - the server package: `packages/server/`, `packaging/`, `scripts/service/`,
    `scripts/packages/`, its scripts in `packages/repo-tools`, and its workflows;
  - the install scripts: `scripts/install/` and their tools.

  The dependencies, `.nvmrc` and the detection itself run all three, and so does an empty list.
  The app's own code doesn't run them: `ci.yml` builds the same standalone output on every pull
  request, and `release:smoke` starts the packed `rmk-server`.
- **Required checks still report**: each suite's check (`Docker image (build, run, scan)`,
  `Server package`, `Install scripts`, `End-to-end (Chromium)`, `Database tests (…)`) passes when
  its jobs were skipped, as for a documentation-only pull request.
- **Node.js versions:** see [Which Node.js version runs what](#which-nodejs-version-runs-what).

Before a release, last night's Nightly is green, and the dry run runs every suite
([release.md](../runbooks/release.md)). A suite that fails only there gets fixed on `main`, then the
dry run again.

## On a pull request (CI)

- **ci.yml:** lint, typecheck, every unit, component and database test on SQLite, and the build,
  on the target Node.js; `pnpm test:runtime` on the minimum (below).
- **database.yml:** the servers run **`pnpm test:db:core`**, the tests of the database code
  itself (`src/server/db/`, migrations, repositories, `src/server/setup/`, `src/server/backup/`
  (099), `scripts/`: 33 of the
  86 files; 29 of them took 44 s on MySQL, against about 105 s for all 86 after task 10). They run **every** database test when the
  pull request changes database code: the rule is `packages/repo-tools/src/db-scope.js`, and
  `changes.yml`'s `database` output carries it. Database code is those paths, any `*.db.test.ts`,
  any changed file that queries the database (`from "kysely"`, `` sql` ``, `.selectFrom(` …)
  or a deleted code file, the dependencies, and what runs the database tests. Anything the rule
  can't tell runs everything.
- **End-to-end** (`e2e.yml`): two jobs in parallel, each with its own build and instance, split by
  device (`RONNE_E2E_HALF`): `desktop` runs Chromium and the tablet, `phones` the phones and the
  setup wizard. The required check "End-to-end (Chromium)" is a small job that passes when both
  halves did. Playwright's `--shard` split them by test count instead, and put every iPhone test in
  the second half: 11.8 minutes of tests against 4.9 (#350). On a pull request the halves are now
  about 530 and 415 seconds of tests.
- **The phone tests run on the iPhone (`phone-webkit`) only** (`RONNE_E2E_DEVICES=pull-request`,
  e2e.yml's `devices`). On 2026-12-01 the halves took 10–12 minutes on one worker, and the 58
  phone tests, run on three devices, were 56% of it. The Pixel (`phone`) and the tablet are both
  Chromium; WebKit is the engine that differs. They run on `main`, every night and in releases, so
  a layout broken only on Chromium touch or at the tablet's 768px shows there, a day later at
  most. Locally every device runs.
- Documentation-only pull requests skip all of it (`docs-only.js`); the required checks still report.

Pushes to `main`, the nightly and weekly runs, releases and manual runs run **every** database test
on every server.

## Which Node.js version runs what

Feature 188 (2026-11-20): the owner asked for no redundant runs across the supported Node.js
versions. **Test the ends of the supported range, the minimum and the target, and nothing in
between.** JavaScript that runs on both ends runs between them, and the server's native modules
(`better-sqlite3`, `@node-rs/argon2`) are N-API, one binary for every version.

| What can differ between Node.js versions | What catches it | Runs on |
|---|---|---|
| Code uses an API the minimum lacks | `pnpm typecheck` (`lib: ES2023`, `@types/node` of the minimum), then `pnpm test:runtime` for what types can't see | Typecheck on the target; `test:runtime` on the minimum |
| Newer Node.js removed or changed something | `pnpm test` | The target |
| A native module needs a newer N-API than the minimum, or has no binary for an OS | `server-checks.yml`: install the packed server with npm and run `server-probe.js` | Minimum and target, on Linux, macOS and Windows |
| A native module built per Node.js ABI | `repo-tools`' node-versions test: every `.node` file in the server's runtime tree must be N-API | The target, with the repo-tools tests |
| The Node.js the server package carries links a system library a minimal Linux lacks (26's links `libatomic.so.1`) | `packages.yml` reads what the newly built `.deb` and `.rpm` declare, which must be exactly the expected list, with nothing provided but the package itself (`test-linux-package.sh`), then installs it in clean containers, which have only what the packages declare (`nfpm.yaml`'s `depends`) | The target, on x64 and arm64 |
| Component tests, the repository's own tools, lint, the build, packing | Version-independent | The target |

- **`pnpm test:runtime`** is every suite but the component tests (`*.test.tsx`) and `repo-tools`:
  the code that runs on a person's Node.js, the SQLite database tests included. It saves only
  about 10% of `pnpm test`'s time; the minimum's job saves more by running nothing else.
- **The jobs are named by role** ("Lint, typecheck, test, build (target Node.js)", "Runtime tests
  (minimum Node.js)"; `role: target` / `role: minimum` in the matrices), so a new LTS changes
  only the versions, never the job names.
- **The minimum is a version, not a line.** better-sqlite3 crashed opening a database on Node.js
  22.12 and 22.13 (they lack N-API 10), and CI, running the newest 22.x, never saw it (#315). The
  minimum's jobs run `MIN_NODE` itself (`- node: 22.14.0`), and the node-versions test fails when
  they don't.
- **A test that needs a newer Node.js API than `MIN_NODE`** skips itself where the API is missing
  (`it.skipIf`), when what it checks doesn't depend on the version: the target's job still runs
  it. `telemetry/start.test.ts` needs `module.registerHooks` (22.15 on): on 22.14.0 that case is
  skipped. Anything the shipped code uses must work on `MIN_NODE`; that's what `test:runtime`
  there is for.
- **One source:** `.nvmrc` names the target. The Docker base, the bundles' `NODE_MAJOR`, the feed
  workflow `rmk` writes and the role matrices must agree with it, and no other workflow names a
  version. `repo-tools`' node-versions test fails when one drifts.
- **When a new LTS arrives:** change `.nvmrc`, then follow the guard's messages. When the minimum
  reaches its end of life, the `role: minimum` entries, `MIN_NODE`, `engines`, `@types/node` and
  the minimum's texts move together.

## While working

- `pnpm test` runs on SQLite, every time (the pre-commit hook runs it).
- Run the servers (`pnpm test:db:up`, then `pnpm test:db:postgres` / `:mysql` / `:mariadb`) only
  for changes to database code, and only the test files that change touches:
  `pnpm test:db:mysql -- src/server/domains/items/`. Run every file when you change the database
  code itself (`db/`, a migration, a repository) or `createTestDb()`.
- A witness checking a task gets the relevant test files, not the full suites.

## How a database test gets its database

On a server, `createTestDb()` (`apps/web/src/server/db/testing/test-db.ts`) migrates **one
database per Vitest worker** and puts it back to just migrated before each test: every table
emptied and the migrations' own rows put back, on new connections, and migrated afresh when a test
changed the schema (tables, columns, indexes, constraints, triggers or the database's settings).
On MySQL one database per test file instead of per test took the full run from about 450 s to
about 105 s (112).

By 2026-12-01 there were 233 files and a MySQL run took 9.8 minutes, about 60% of it migrating a
database for each file (about 4 s each on CI's MySQL; 1.6 s on MariaDB, 0.6 s on PostgreSQL). Now
the global setup names the run (`startTestDbRun`), each file's end puts its database back to just
migrated and leaves its name for the worker's next file (`releaseSharedTestDb`, a file in the
system's temporary folder), and the run's teardown drops them all. A file that stops halfway
leaves no name, so the next file migrates a new database. PostgreSQL empties its tables with
`delete`, not `truncate`: on tables this small, `truncate` took 179 ms a reset and `delete` 47 ms.
What follows from it:

- **End every transaction a test starts.** One left open holds its connection and its locks. The
  next test then gets a newly migrated database, and on PostgreSQL the held one is left, named on
  stderr, for the next run to drop.
- **Two `createTestDb()` calls in one test share one database**, and the second empties it and
  closes the first one's pool (a handle from `beforeAll` too). A test that needs two at once, or
  one for the whole file, asks for `{ fresh: true }`; migration tests ask for `{ migrate: false }`.
  Both get a database of their own, which `cleanup()` drops.
- **A file starts where the last one in its worker left off: just migrated.** Nothing a file
  writes reaches the next, as nothing a test writes reaches the next test.
- Shared databases are `ronne_test_<run>_<id>` and dropped when the run ends. An interrupted run
  leaves its databases behind: the next run's global setup (`db-global-setup.ts`) drops the
  `ronne_test_*` ones older than two hours, by the time in the first id.
- **A test that migrates databases itself needs a timeout that fits**: about 4 s each on CI's
  MySQL, more as migrations are added. `restore.db.test.ts` restores into up to seven new
  databases in one test and timed out at Vitest's 30 s on busy runners (six of the eight failed
  database runs before 2026-12-01), so its tests have two minutes.

## repo-tools' tests aren't cached

`packages/repo-tools` holds guards that read the whole repository (item names split by hand,
witness records, dependency rules). Turborepo caches a package's test result by that package's own
files, so a guard broken by a change elsewhere passed from the cache: 118's guard missed a pattern
113 added in `apps/web`, locally and in CI, until a cold run. `packages/repo-tools/turbo.json` turns
the cache off for its tests; they take a few seconds.
