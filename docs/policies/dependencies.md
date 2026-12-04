# Dependency policy

> Status: active · Applies to every change · Enforced in CI by [feature 001](../features/platform/001-monorepo-scaffold/SPEC.md) and [005](../features/install/005-docker/SPEC.md)

Ronne is MIT-licensed, self-hosted and installs code on developers' machines. Everything it depends
on must be **free to use and to redistribute**, on a **current stable (LTS where one exists)**
version, and must not bring in **known vulnerabilities**.

**What it covers:** npm packages (runtime and dev), the Node.js runtime, databases we support,
Docker base images, the images `compose.yaml` runs, GitHub Actions, and any tool that CI or the
install process runs.

## 1. Licenses

| Status | Licenses | Rule |
|---|---|---|
| ✅ **Allowed** | MIT, MIT-0, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, Unlicense, CC0-1.0, BlueOak-1.0.0, Zlib, Python-2.0 | Use freely. MIT-0 is MIT without the attribution clause (owner, 2026-11-20, for nodemailer in [189](../features/operations/189-outgoing-email/SPEC.md)). |
| ✅ **Allowed for font files only** | OFL-1.1 (SIL Open Font License) | Only for font files shipped with the web app (Inter, IBM Plex Mono, and Google Sans for the *Sign in with Google* button only, 192), self-hosted, with each font's license text next to it. Not for code packages. |
| ✅ **Allowed for data only** | CC-BY-4.0 | Only for data packages that ship no code (for example `caniuse-lite`). Credited in `THIRD_PARTY_NOTICES`. |
| ⚠️ **Exception needed** | MPL-2.0, LGPL (any version), EPL-2.0, anything else not listed | Only with a recorded exception (§5): why it's needed, why no permissive option works, and how its terms are met. |
| ❌ **Not allowed** | GPL, AGPL, SSPL, BUSL, Elastic License, Commons Clause, any non-commercial (`-NC`) or no-derivatives (`-ND`) license, `UNLICENSED`, no license, custom or proprietary terms | Never, including as a dev dependency. |

- **Dual licenses** (for example `MIT OR Apache-2.0`) are fine if at least one option is allowed.
- **"Free" means free for everyone.** A tool that needs a paid plan, or an account with a vendor, to
  build, test, run or self-host Ronne isn't allowed. Free services that come with GitHub for public
  repositories (Actions, Dependabot, CodeQL, secret scanning) are fine, as long as nobody needs them to self-host.
- **Operating-system packages in Docker base images** (for example Debian's) follow their
  distribution's licensing. They aren't linked into our code, and their sources are published by
  the distribution. The rules above apply to everything we add on top.
- **The check runs on every install tree, not just direct dependencies.** A permissive package that pulls in a GPL one fails.
- **Data copied into the repository** (not an npm package, so `pnpm licenses:check` can't see it)
  follows the same licence rules. Each list is made by a script that checks the licence before it
  writes, records its source and commit next to the copy, and is credited in `THIRD_PARTY_NOTICES`
  (`BUNDLED_DATA` in `packages/repo-tools/src/notices.js`):

  | Data | Licence | Source | Copied as |
  |---|---|---|---|
  | Throwaway email domains (190) | CC0-1.0 | `disposable-email-domains/disposable-email-domains`, `disposable_email_blocklist.conf`, the latest commit at each release | `identity/lists/disposable-domains.ts`, by `pnpm data:disposable-domains` |
  | Common and breached passwords (196) | MIT | `danielmiessler/SecLists`, `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt` (Mark Burnett's 2015 ten-million-passwords compilation, most common first), at a pinned commit | `identity/lists/common-passwords.ts`, by `pnpm data:common-passwords`; only the entries of 12 to 128 characters |

  The passwords list was checked on 2026-12-04 (196): SecLists is MIT as a repository, and nothing
  in `Passwords/Common-Credentials` (its README included) or in `Passwords/README.md` puts other
  terms on the file. The list is words people used, with no names or addresses, and Ronne only
  compares against it. Burnett's original 2015 post couldn't be fetched to read its own terms
  (Medium refused automated reads, and the Wayback Machine wasn't reachable); if it turns out to
  restrict reuse, the spec's fallback (the NCSC's 100,000 most used passwords, in the same folder)
  takes its place.

## 2. Versions

- **Latest stable.** New dependencies start on the latest stable release. No `alpha`, `beta`, `rc`,
  `canary` or `next` versions on `main`, except through a recorded exception.
- **LTS where there is one:**

  | Component | Target | Minimum supported |
  |---|---|---|
  | Node.js | Newest **Active LTS**: 26 today (development, CI, Docker image, bundles; since 2026-11-20, [188](../features/platform/188-node-26-target/SPEC.md)) | Oldest LTS still receiving security fixes: 22 until its end of life in April 2027, from 22.14.0, the first 22.x with N-API 10, which `better-sqlite3` needs ([#315](../issues/315-node-22-14-minimum/SPEC.md); on the odd line 23, 23.6.0). `MIN_NODE` and `engines` say the same. Then the minimum moves to 24. |
  | Databases | The versions in [feature 004](../features/platform/004-ci-db-matrix/SPEC.md), all still maintained upstream | — |
  | Docker base | `node:<target LTS>-slim` on the current Debian stable | — |
  | pnpm | Latest stable, pinned in `packageManager` | — |
  | Proxy (`compose.yaml`) | Latest stable Caddy 2.x, the official `caddy` image (Apache-2.0), pinned by tag and digest ([080](../features/install/080-docker-https/SPEC.md)) | — |

- **When a new Node.js LTS arrives** (every October), the target moves in its own pull request once CI passes on it.
  CI tests the minimum and the target only, never the versions between, as long as every native
  module the server loads is N-API ([test-runs.md](../knowledge/test-runs.md#which-nodejs-version-runs-what));
  `repo-tools`' node-versions test fails when a place that names the target drifts from `.nvmrc`.
- **Pinning.** `apps/web` and all dev dependencies use exact versions. Packages published to npm
  (`core`, `rmk`, `mcp`) use `^` ranges for their runtime dependencies, so users can dedupe and get
  fixes. The lockfile is always committed, and CI installs with `--frozen-lockfile`.
- **Updates.** Dependabot opens grouped update pull requests weekly. Major versions get their own pull request and a read of the changelog.
- **`@types/node` follows the minimum Node.js**, not the target: 22.x today. Otherwise type-checking
  would allow APIs that the oldest supported runtime doesn't have. Dependabot ignores its major
  versions; it moves to the next major by hand, in the same change that raises the minimum.

## 3. Security

**Before adding a dependency**, the pull request answers these questions in its description:

1. **Need.** Can Node.js, the platform or a dependency we already have do this?
2. **License.** Is it, and its whole install tree, allowed by §1?
3. **Health.** Has it had a release in the last 12 months? Is it maintained by an organisation or more than one person? Is it widely used?
4. **Advisories.** Does it have open advisories on [osv.dev](https://osv.dev) or GitHub?
5. **Install scripts.** Does it run code on install? If so, why, and is it added to the allowlist below?
6. **Weight.** How many packages does it bring in?

**Install-time protections** in `pnpm-workspace.yaml`. Names were checked against the pnpm 12 docs in September 2026.

| Setting | Value | Why |
|---|---|---|
| `minimumReleaseAge` | `4320` (3 days; pnpm's default is 1 day) | Most malicious releases are caught and pulled within days. We don't install a version until it has been public that long. |
| `strictDepBuilds` | `true` (pnpm's default; set explicitly so it can't drift) | Installs fail if a package tries to run a build script nobody has ruled on. |
| `allowBuilds` | Explicit map (`better-sqlite3: true`, …) | The only packages allowed to run install scripts. Each entry is justified in the pull request that adds it. |
| `trustPolicy` | `no-downgrade` | Fails the install if a package's publishing trust drops (for example, it used to be published with provenance and now isn't), which is a common sign of a hijacked account. |
| `trustPolicyExclude` | Exact versions only (`pkg@1.2.3`), each with an exception in §5 | For old releases that fail the trust check for a known, harmless reason. Never a name pattern, and never to get a new release through. |
| `trustPolicyExcludePrune` | `true` | Removes an exclusion automatically once the lockfile no longer uses that version. |
| `blockExoticSubdeps` | `true` | Transitive dependencies can only come from the registry, not from git URLs or tarball links. |
| `ignoredOptionalDependencies` | `[sharp]` | See exception E-1. |

Vulnerability scanners and SBOM tools must understand pnpm's two-document lockfile. A tool that
reads only the first document reports no dependencies and no vulnerabilities without failing, so
each tool is checked against a known-vulnerable fixture when it's added.

**In CI** (every pull request):
- **License check:** fails on anything not allowed by §1 and not listed in §5.
- **`pnpm audit --audit-level high`:** fails on high or critical advisories in the install tree, except the ones `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml` lists, each an exception with a review date (§5).
- **Container scan (Trivy)** of the Docker image, and of the Caddy image `compose.yaml` pins (080): fails on high or critical vulnerabilities that have a fix available. The Caddy scan skips the ones `.github/actions/build-image/caddy.trivyignore` lists, each until its date (§5). It runs on every pull request that changes the image or the dependencies, on every push to `main`, every night and in every release ([test-runs.md](../knowledge/test-runs.md)), so a new CVE in a base image shows up within a day.
- **GitHub Actions** are pinned to full commit SHAs (Dependabot updates them), and each workflow sets the smallest `permissions:` it needs. No `pull_request_target` job checks out pull request code.
- **CodeQL, Dependabot alerts, secret scanning and push protection** are turned on for the repository.

**Tools CI runs that aren't npm packages.** Each is pinned to an exact version, and to a digest
when it's an image. Dependabot doesn't see versions written in a workflow's `run:` lines, so these
move by hand, after the same checks as any dependency.

| Tool | License | Used for | Pinned as |
|---|---|---|---|
| Trivy | Apache-2.0 | Scanning the Docker images (005, 080) | `aquasec/trivy` image, tag and digest |
| shfmt | BSD-3-Clause | Parsing `install.sh` as POSIX `sh` (`shfmt -p`, 081) | `mvdan/shfmt` image, tag and digest |
| nFPM | MIT | Building rmk-server's `.deb` and `.rpm` from the Linux bundles (`packages.yml`, 085). Not shipped: it writes the packages | GoReleaser's release archive from GitHub, version and SHA-256 from its checksums file |
| Gitea | MIT | A local git server for the git client's tests (`pnpm test:git`, `database.yml`, 152). Not shipped | `docker.gitea.com/gitea` image (Gitea's own registry, not Docker Hub), tag and digest |
| OpenSearch | Apache-2.0 | The search connector's tests against a real engine (`pnpm test:search`, `search.yml`, 206): 2.19 and 3.10. Not shipped: operators run their own | `opensearchproject/opensearch` image, tag and digest |
| Apache Solr | Apache-2.0 | The search connector's tests against a real Solr (`pnpm test:search`, `search.yml`, 207): 9.10.1 and 10.1.0, and 10.1.0 with basic authentication. Not shipped: operators run their own | `solr` image (Docker Hub's official image), tag and digest: `solr:9.10.1@sha256:418a709a6131d523afd0896cca1701c054e93534baf7a67f05409b6c9cae6186`, `solr:10.1.0@sha256:e43e1cdd6246e80327fca06b4985a819cd4ffd9a8dc137b66ac27a6e6da7dca1` |
| Elasticsearch | Elastic License 2.0, SSPL or AGPL-3.0 (exception E-17) | The search connector's tests against a real Elasticsearch, in `search.yml` only (206): 8.19 and 9.5. Not shipped, linked or needed to build or run Ronne | `docker.elastic.co/elasticsearch/elasticsearch` image, tag and digest |
| Caddy | Apache-2.0 | The HTTPS proxy of `rmk-server service install --domain`, tested on Linux and macOS (083) in `server-package.yml`. Not shipped: people install their own | The release archive from GitHub, version and SHA-512 from its checksums file |

**Programs Ronne ships that aren't npm packages.** Each is an official release, shipped
unmodified and checked against a SHA-256 before it's shipped; each one's licence is in
`THIRD_PARTY_NOTICES`. Dependabot doesn't see them, so they move by hand.

| Program | License | Shipped in | Pinned as |
|---|---|---|---|
| Node.js 26 | MIT (with its bundled dependencies' licences) | The self-contained bundles' `node/` (`bundle.js`, 084), and so the `.deb` and `.rpm` (085) | The newest 26 (the target LTS, `NODE_MAJOR`) when the bundle is built (or `--node`), from nodejs.org, checked against that release's `SHASUMS256.txt` |

**Tools an operator installs, that Ronne runs but never ships.** Optional: Ronne works without
them, they aren't in the pnpm tree, the image or the bundles, and the operator installs them at the
version given here, or has Ronne's compose file build them on their own server (156, planned). Each one gets the same checks as a dependency before its pin moves (licence of
its whole tree, advisories, health). How to install and harden each one is in its knowledge note.

| Tool | License | Used for | Pinned as |
|---|---|---|---|
| SkillSpector (NVIDIA) | Apache-2.0; the Python packages it installs are listed in its knowledge note, and five are covered by E-11 | The security scan of submissions (135), run as `RONNE_SKILL_SCANNER`, static (`--no-llm`) unless root chose semantic analysis with a provider the operator set up ([skill-scanner.md](../knowledge/skill-scanner.md)). Python 3.12+, 65 packages installed (160 in its `uv.lock`), alpha | v2.13.4, commit `54824463814a0be01360792523ec7245a69190fc`, installed from its `uv.lock` (`uv sync --frozen`), directly or with [`scripts/skill-scanner/Dockerfile`](../../scripts/skill-scanner/Dockerfile) (uv 0.13.8 and the Python base pinned by digest), which compose builds on the server for the scanner container ([156](../features/security-ai/156-scanner-container/SPEC.md), planned): built there, never published, so Ronne still doesn't ship it |

**Not ShellCheck:** it's GPL-3.0, which §1 forbids even in CI. `shfmt -p` catches what isn't POSIX
`sh`, and the install script's tests run it under both `dash` and `bash`.

**When a vulnerability is found:**
- Critical or high: fixed, or the dependency replaced or removed, within 7 days.
- Medium or low: fixed in the next weekly update.
- If no fix exists, record an exception (§5) with the reason it doesn't affect Ronne, or the workaround, and an expiry date no later than 90 days out.

**Reporting.** `SECURITY.md` explains how to report a vulnerability privately, through GitHub's
private vulnerability reporting.

**Publishing (from M4).** npm packages are published from CI with provenance, by accounts that use 2FA.
Each release includes a CycloneDX SBOM and an up-to-date `THIRD_PARTY_NOTICES`. The Docker image
(`ronneai/marketplace`, feature 035) is published from the same release workflow, after each
architecture was run and scanned with Trivy, and every image carries a BuildKit provenance
attestation (`mode=max`) and an SPDX SBOM attestation, readable with `docker buildx imagetools inspect`.

## 4. Enforcement summary

| Rule | Where it's checked |
|---|---|
| Licenses | `pnpm licenses:check`: `pnpm licenses list --json` checked against `license-policy.json` by `packages/repo-tools`, in CI (001) |
| Known vulnerabilities | `pnpm audit` in CI (001); Dependabot alerts; Trivy on the image (005) and on the Caddy image (080) |
| Fresh-release protection | `minimumReleaseAge` in `pnpm-workspace.yaml` (001) |
| Install scripts | `strictDepBuilds` + `allowBuilds` (001) |
| Trust and sources | `trustPolicy` + `blockExoticSubdeps` (001) |
| Versions current | Dependabot weekly, with a 3-day cooldown (001) |
| Actions pinned | Dependabot for `github-actions` (001) |
| Images pinned | Dependabot for `docker` (the Dockerfile) and `docker-compose` (`compose.yaml`, 005, 080) |
| Everything else in §3 | Pull request review, using the checklist |

## 5. Exceptions

Every exception has an ID, a reason and, for vulnerabilities, an expiry date. The license check
reads license exceptions from `license-policy.json` at the repo root, so each one is listed in both
places. It warns when an exception no longer matches any installed package.

| ID | Package | Issue | Decision | Review by |
|---|---|---|---|---|
| E-1 | `sharp` (optional dependency of `next`) | Its bundled `@img/sharp-libvips-*` binaries are LGPL-3.0-or-later. | **Not installed.** Excluded with `ignoredOptionalDependencies`. `next.config` sets `images.unoptimized: true`, since the UI doesn't need server-side image optimization. | — |
| E-2 | `caniuse-lite` (dependency of `next`) | CC-BY-4.0 | **Allowed** as a data-only package (§1). Credited in `THIRD_PARTY_NOTICES`. | — |
| E-3 | `undici-types@6.21.0` (pinned `~6.21.0` by `@types/node@22`) | Fails `trustPolicy: no-downgrade`: 6.13.0–6.19.2 were published with provenance, and 6.19.3–7.0.0 (July–November 2024) were published by hand, without it, by the same long-time maintainer. Later releases use trusted publishing again. | **Allowed**, for this exact version only, through `trustPolicyExclude`. Same publisher as the releases before and after it, public for nearly two years, and type definitions only (no runtime code). | When `@types/node` for our minimum Node.js moves off `~6.21.0` (pruned automatically) |
| E-4 | `lightningcss` and its platform binaries `lightningcss-*` (through `@tailwindcss/postcss` and `vite`) | MPL-2.0 (file-level copyleft) | **Allowed.** Build and test time only: Tailwind uses it to compile CSS, and Vite uses it in tests. It doesn't ship in the built app or the Docker image. We use it unmodified; MPL-2.0 only asks for the source of modified MPL files, and it's free to redistribute. No permissive alternative exists for Tailwind CSS 4, which the requirements name. | If it ever ends up in the runtime bundle or the image |
| E-5 | Playwright's WebKit build (downloaded by `playwright install webkit`, for the `phone-webkit` end-to-end project, 065) | WebKit's WebCore and JavaScriptCore are LGPL-2.1 (the rest BSD) | **Allowed.** Test time only: a browser binary that `playwright install` downloads into its cache, outside the repo and `node_modules`; never in the built app, the npm packages or the Docker image. Used unmodified, so LGPL's terms on modified copies don't apply. No permissive engine behaves like iOS Safari, which is what the project checks (focus zoom, `dvh`, safe areas). Not an npm package, so it isn't in `license-policy.json` (owner, 2026-10-02) | If it's ever needed outside the end-to-end tests |
| E-6 | `caddy:2.11.6` (the proxy in `compose.yaml`, 080) | Released 2026-10-01, so one day inside the 3-day cooldown when it was pinned (2026-10-03). The only release past the cooldown, 2.11.4, has 17 high vulnerabilities with fixes available (Go standard library, `x/net`, `x/crypto`, `x/text`, `grpc`). 2.11.6 has regressions that 2.11.7 fixes: a crash when proxying a request body over HTTP/2 after the handler has returned, and streaming responses cut after a minute. 2.11.7 wasn't on Docker Hub yet. | **Allowed** (owner, 2026-10-03). An official Docker image from the Caddy project's own release, scanned clean by Trivy. Ronne doesn't stream responses through the proxy. The HTTP/2 crash didn't happen in a quick check: nine 28–40 MiB uploads over HTTP/2 to an endpoint that answers before reading the body. Dependabot moves the pin to 2.11.7 after its cooldown. | When Dependabot's update to 2.11.7 or later is merged (by 2026-10-17) |
| E-7 | `caddy:2.11.6` (the proxy in `compose.yaml`, 080) | Trivy reports three high vulnerabilities in its Go code (Go 1.26.8), first seen on 2026-10-09: CVE-2026-78667 (`net/http`, denial of service through crafted Range headers), CVE-2026-97031 (`crypto/tls`, denial of service through repeated ECH outer extensions) and CVE-2026-78669 (`net/http` and `golang.org/x/net` v0.59.0, denial of service through excessive HTTP/2 SETTINGS frames). All are fixed in Go 1.26.9 (and x/net 0.60.0), but no Caddy image is built with them yet: 2.11.7 also uses Go 1.26.8. | **Allowed until the review date** (owner, 2026-10-09). The proxy-image scan skips exactly these three, listed with an expiry in `.github/actions/build-image/caddy.trivyignore`; the scan of our own image stays strict. For CVE-2026-78669, the Caddyfile (`packages/server/src/service/caddyfile.ts`: Docker's in `compose.yaml` and the one `rmk-server service install --domain` writes) serves HTTP/1.1 only (`protocols h1`), over HTTPS and plain HTTP alike, so the HTTP/2 code it needs isn't reachable. Move the pin to the first Caddy image built with Go 1.26.9 or later, remove the lines, and turn HTTP/2 back on. | **Closed** 2026-11-18: `caddy:2.11.9` (Go 1.27.3, `x/net` 0.60.0, `go-jose` 4.1.6) has none of them; the lines are removed and HTTP/2 is back on |
| E-8 | `caddy:2.11.7` (the proxy in `compose.yaml`, 080) | Trivy reports one more high vulnerability in its Go code (Go 1.26.8), first seen on 2026-10-21: CVE-2026-111943 (`crypto/x509`: Go added a denylist so `Verify` returns an error for known intermediate certificates that are no longer trusted, for systems whose trust stores aren't updated). Fixed in Go 1.26.10 and 1.27.3. Docker Hub's newest Caddy image is still 2.11.7 (14 Oct), and the Go fixes for E-7 aren't in it either. | **Allowed until the review date** (owner, 2026-10-21). The proxy-image scan skips it, listed with an expiry in `.github/actions/build-image/caddy.trivyignore`; the scan of our own image stays strict. Neither Caddyfile asks for client certificates (no `client_auth`), so the only chain Caddy verifies is the ACME server's, against the Alpine image's system roots, which Alpine updates; the gap is the narrow case the fix names, not a missing check. The expiry of the three E-7 lines moves to the same date, so one review covers all four. Move the pin to the first Caddy image built with Go 1.26.10 or later (which also fixes E-7), remove the lines, and turn HTTP/2 back on. | **Closed** 2026-11-18: `caddy:2.11.9` (Go 1.27.3, `x/net` 0.60.0, `go-jose` 4.1.6) has none of them; the lines are removed and HTTP/2 is back on |
| E-9 | `caddy:2.11.7` (the proxy in `compose.yaml`, 080) | Trivy reports a high vulnerability in Alpine's `brotli-libs` 1.2.0-r0, first seen on 2026-10-24: CVE-2026-111497 (an out-of-bounds write in the C Brotli decoder), fixed in 1.2.1-r0. Docker Hub rebuilt `caddy:2.11.7` on 2026-10-22, and that image (the one `compose.yaml` now pins) still has 1.2.0-r0. On 2026-10-26 a second one, in Alpine's `curl` and `libcurl` 8.22.0-r0: CVE-2026-92392 (a use-after-free in HTTP/2 upload), fixed in 8.23.0-r0, in no Caddy image yet. | **Allowed until the review date** (owner, 2026-10-26). The proxy-image scan skips both, listed with an expiry in `.github/actions/build-image/caddy.trivyignore`; the scan of our own image stays strict. `curl` and the brotli library are in the image only because the official image installs `curl`, which the official image installs (`caddy-docker`'s `2.11/alpine/Dockerfile`); the Caddy binary is built with `CGO_ENABLED=0` (Caddy's `.goreleaser.yml`) and never loads it, nothing in `compose.yaml` runs `curl` in the proxy's container, and neither Caddyfile uses `encode`. Move the pin to the first Caddy image with `brotli-libs` 1.2.1-r0 and `curl` 8.23.0-r0 or later and remove the lines. | **Closed** 2026-11-18: `caddy:2.11.9` (Go 1.27.3, `x/net` 0.60.0, `go-jose` 4.1.6) has none of them; the lines are removed and HTTP/2 is back on |
| E-10 | `caddy:2.11.7` (the proxy in `compose.yaml`, 080) | Trivy reports a high vulnerability in `github.com/go-jose/go-jose/v4` v4.1.5 in the Caddy binary, first seen on 2026-10-28: CVE-2026-116587 (a denial of service when parsing JSON Web Keys that contain RSA keys), fixed in 4.1.6. Caddy's `master` is still on 4.1.5, and no Caddy release is scheduled (caddyserver/caddy#8282 asks for a 2.11.8 built with a fixed Go; it waits on #8210, Go 1.27 for release builds). Docker Hub's 2026-10-27 rebuild of `caddy:2.11.7` has the same binary. | **Allowed until the review date** (owner, 2026-10-28). The proxy-image scan skips it, listed with an expiry in `.github/actions/build-image/caddy.trivyignore`; the scan of our own image stays strict. In Caddy 2.11.7 the only importer of go-jose v4 is `github.com/coreos/go-oidc`, and its only importer is smallstep's Wire provisioner (`certificates/authority/provisioner/wire`), which runs only in Caddy's ACME server (`acme_server`; checked with `go list -deps`). Neither Caddyfile has an `acme_server`: `tls internal` signs locally, and Caddy's ACME client doesn't use go-jose v4. The expiry of the E-7, E-8 and E-9 lines moves to the same date, so one review covers all seven. Move the pin to the first Caddy image built with go-jose 4.1.6 or later and remove the line. If the exceptions keep coming back, [`docs/knowledge/caddy-proxy-image.md`](../knowledge/caddy-proxy-image.md) has the plan for building the proxy image ourselves. | **Closed** 2026-11-18: `caddy:2.11.9` (Go 1.27.3, `x/net` 0.60.0, `go-jose` 4.1.6) has none of them; the lines are removed and HTTP/2 is back on |
| E-11 | Python packages SkillSpector installs from its `uv.lock` (135, v2.13.2; still these five in v2.13.4): `certifi`, `orjson`, `tqdm`, `regex`, `typing_extensions` | `certifi` MPL-2.0; `orjson` MPL-2.0 AND (Apache-2.0 OR MIT); `tqdm` MPL-2.0 AND MIT (file-level copyleft); `regex` Apache-2.0 AND CNRI-Python; `typing_extensions` PSF-2.0 | **Allowed** (owner, 2026-10-28). Ronne never ships or links them: SkillSpector is installed on the operator's server, unmodified, by the operator or by the scanner image Ronne's compose file builds there (156, planned), and Ronne only runs it as a separate program, or calls it in its own container, and reads its JSON. Nothing of it is distributed by Ronne. MPL-2.0 only asks for the source of modified MPL files, and CNRI-Python and PSF-2.0 are permissive Python licences. None is in the pnpm tree, so `license-policy.json` doesn't list them. The list is checked again with `scripts/skill-scanner/licences.py` whenever the pin moves ([skill-scanner.md](../knowledge/skill-scanner.md)) | When SkillSpector's pin moves, or if any of them would ship with Ronne |
| E-12 | `caddy:2.11.9` (the proxy in `compose.yaml`, 080) | Trivy reports one high vulnerability in `golang.org/x/net` v0.60.0 in the Caddy binary, first seen on 2026-11-18: CVE-2026-78661 (a denial of service in the HTML parser, `golang.org/x/net/html`, on crafted HTML: O(n²) copying of text nodes), fixed in x/net 0.62.0. 2.11.9 is Caddy's newest release, and none is built with 0.62.0 yet. | **Allowed until the review date** (owner, 2026-11-18). The proxy-image scan skips it, listed with an expiry in `.github/actions/build-image/caddy.trivyignore`; the scan of our own image stays strict. In Caddy 2.11.9 the only importer of `x/net/html` is smallstep's command-line help formatting (`go mod why`: `caddypki` → `smallstep/certificates` → `templates` → `cli-utils/usage`); nothing on Caddy's HTTP request path parses HTML, and neither Caddyfile uses `templates` or `markdown`. Move the pin to the first Caddy image built with x/net 0.62.0 or later and remove the line. | 2026-12-18 (the line expires then and the scan fails again) |
| E-13 | `picomatch` ≤ 4.0.7 (through `vite`, `vitest`, `tinyglobby` and others; 22 paths) | GHSA-fc5q-39xc-vjpf, high: a ReDoS through single-branch repeated extglobs, with no patched version. GitHub **withdrew** it on 2026-11-18 at 15:38 UTC, but npm's advisory service (`/-/npm/v1/security/advisories/bulk`, which `pnpm audit` reads) still served it at 16:09, so the required audit failed on every pull request. | **Ignored until npm drops it** (owner, 2026-11-18): `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml` skips this one advisory, and the rest of the audit stays strict. A withdrawn advisory isn't a vulnerability, and no version would fix it. Remove the entry when npm's advisory service no longer returns it for `picomatch` 4.0.7. | 2026-11-25 |
| E-14 | `better-auth` (the `identity` domain's sign-in, MVP §9.5) | From 1.7.22, `consumeVerificationValue` deletes a verification value's older rows with a range delete on the identifier index before deleting the row by primary key. On MySQL that takes locks in the opposite order to a concurrent delete by primary key, so simultaneous two-factor attempts can deadlock (`SHOW ENGINE INNODB STATUS`). Better Auth's `beginAttempt` turns the deadlock into `INVALID_TWO_FACTOR_COOKIE`, which Ronne shows as "expired" instead of "wrong code". The race test failed 0 of 20 runs on MySQL 8.4 with 1.7.14, 8 of 20 with 1.7.22 and 6 of 20 with 1.7.25 (each from its own lockfile). It fails closed: the backup code was never accepted twice. | **Held at 1.7.21 or below** (owner, 2026-11-18): Dependabot ignores `better-auth` versions above 1.7.21 (`.github/dependabot.yml`), so the npm group still brings the other updates and better-auth's fixes up to 1.7.21, among them 1.7.16's for revoked sessions staying usable through the cookie cache. Given up meanwhile: 1.7.22's fixes, among them expiring session cookies when the current session is revoked. [#307](https://github.com/ronneai/ronne-marketplace/issues/307) tracks the fix: Ronne retries a verification once when the challenge still exists, or Better Auth fixes the lock order. Then remove the ignore. | **Closed** 2026-11-18: #307 is fixed in Ronne. When Better Auth answers `INVALID_TWO_FACTOR_COOKIE` for a challenge that is still there and hasn't run out, `verifyChallenge` tries once more; nothing was spent, and the second try is counted like any other. With 1.7.25 on MySQL 8.4 the race tests failed 6 of 10 runs without it and 0 of 20 with it. better-auth is 1.7.25 and the Dependabot ignore is removed |
| E-15 | `caddy:2.11.9` (the proxy in `compose.yaml`, 080) | Trivy reports one high vulnerability in Go's standard library (1.27.3) in the Caddy binary, first seen on 2026-11-18: CVE-2026-97054 (GO-2026-6859: an HTTP/1 server that uses `MaxBytesReader` can crash with a fatal error if the limit is hit while the handler writes response headers), fixed in Go 1.27.4. 2.11.9 is Caddy's newest release, built with 1.27.3. Unlike E-12, Caddy as we ran it reached this code: `request_body { max_size 28MiB }` wraps the body in `MaxBytesReader` in front of `reverse_proxy`, which streams the body while the app's early answer (a 413, a redirect) is written back, so an anonymous client could crash the proxy. | **Allowed until the review date, with the code taken off the request path** (owner, 2026-11-18). The Caddyfile (`packages/server/src/service/caddyfile.ts`, and compose's copy) drops `request_body` and keeps the 28 MiB cap with matchers: a POST, PUT or PATCH without `Content-Length` gets 411 and one declaring more than 28 MiB gets 413 (Go's server never lets a body send more than it declared, over HTTP/1.1 or HTTP/2). Dropping the cap alone wasn't safe: a chunked body to `/api/auth/*` or SCIM is read to the end, and the proxy is its only limit. The admin API, Caddy's other `MaxBytesReader`, is local to the container (Docker) or off (native). The proxy-image scan skips the CVE, listed with an expiry in `.github/actions/build-image/caddy.trivyignore`; the scan of our own image stays strict. Move the pin to the first Caddy image built with Go 1.27.4 or later and remove the line; `request_body` can come back then. | 2026-12-18 (with E-12; the line expires then and the scan fails again) |
| E-16 | `caddy:2.11.9` (the proxy in `compose.yaml`, 080) | Trivy reports two high vulnerabilities in Alpine's OpenSSL (`libcrypto3` and `libssl3` 3.5.9-r0), first seen on 2026-12-01: CVE-2026-124709 (a denial of service through a memory leak in QUIC), fixed in 3.5.9-r2; and CVE-2026-107494 (a denial of service through unbounded QUIC frame queueing), first seen on 2026-12-02, fixed in 3.5.10-r0. Docker Hub last rebuilt `caddy:2.11.9` on 2026-11-16, and 2.11.9 is Caddy's newest release. | **Allowed until the review date** (owner, 2026-12-01; the second on 2026-12-02). The proxy-image scan skips it, listed with an expiry in `.github/actions/build-image/caddy.trivyignore`; the scan of our own image stays strict. As with E-9, the library is in the image only for what the official image installs: `apk info -r libcrypto3` names apk, `ca-certificates`, busybox's `ssl_client`, `libssl3` and `curl`. The Caddy binary is built with `CGO_ENABLED=0` (Caddy's `.goreleaser.yml`) and never loads it, and nothing in `compose.yaml` runs `curl` in the proxy's container. Move the pin to the first Caddy image with OpenSSL 3.5.10-r0 or later and remove both lines. | 2026-12-18 (with E-12 and E-15; the lines expire then and the scan fails again) |
| E-17 | Elasticsearch, the server (the official image from `docker.elastic.co`), as a CI test service for the search connector ([206](../features/catalogue/206-opensearch-elasticsearch/SPEC.md)) | Elastic License 2.0, SSPL or AGPL-3.0, at the user's choice: all three are on the not-allowed list, "including as a dev dependency". The connector can only be proven against a real Elasticsearch; OpenSearch's answers differ in authentication, version checks and compatibility headers. | **Allowed, as a test service in CI only** (owner, 2026-12-02), as MySQL and MariaDB (GPL-2.0) already run in `database.yml`. Ronne never ships, bundles, links or installs it, needs it to build, test or self-host, or imports its code: the connector talks to the operator's own cluster over HTTP with `fetch`, and no Elastic npm package is added. The image is pulled only by the search job (when the search code changes, every night and in every release), pinned by tag and digest in the table of tools CI runs (206, task 4). Nothing else may use it. | If Elastic changes the licence of the version pinned, or Ronne ever needs to ship or link any part of it |
| E-18 | `caddy:2.11.9` (the proxy in `compose.yaml`, 080) | Trivy reports one high vulnerability in Alpine's BusyBox (`busybox`, `busybox-binsh` and `ssl_client` 1.37.0-r31), first seen on 2026-12-02: CVE-2026-140044 (information disclosure through BusyBox's `httpd` when its document root isn't configured), fixed in 1.37.0-r32. Docker Hub last rebuilt `caddy:2.11.9` on 2026-11-16, and 2.11.9 is Caddy's newest release. (E-17 is taken by feature 142's branch.) | **Allowed until the review date** (owner, 2026-12-02). The proxy-image scan skips it, listed with an expiry in `.github/actions/build-image/caddy.trivyignore`; the scan of our own image stays strict. The vulnerable code isn't in the image: its BusyBox has no `httpd` applet (`busybox --list`; Alpine ships it in `busybox-extras`, which the image doesn't install), and the container runs only `caddy run` (the image's command; `compose.yaml` adds no command or healthcheck). Move the pin to the first Caddy image with BusyBox 1.37.0-r32 or later and remove the line. | 2026-12-18 (with E-12, E-15 and E-16; the line expires then and the scan fails again) |
