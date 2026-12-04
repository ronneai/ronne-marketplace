# Files a test writes

**The rule:** a test writes files only in a temporary folder of its own (`mkdtempSync(join(tmpdir(),
…))`), removed in `afterAll`. Never in the repository, not even for a moment.

**Why:** Vitest runs test files in parallel, and some tests walk the source tree: the server-action
guard (`apps/web/src/server/http/server-action.test.ts`) lists every file under `src/`, then reads
each one. A file another test creates and deletes in between is listed, then gone, and the walk
fails with `ENOENT`. It fails only when the two line up, so it looks like a flake. A file written in
the tree also reaches the dev server's hot reload, and anything else reading the folder.

**What it looked like:** in 197, a pre-commit run failed in `server-action.test.ts` with `ENOENT` on
`src/components/a-new-kind/ProbeCheck.tsx`. `src/i18n/raw-text.test.ts` wrote that probe to check
that `biome.json`'s lint rules cover a folder that doesn't exist yet, then deleted it. The run after
passed.

**How to apply:**

- A test that needs a file at a path the repo's config matches (a lint glob, an include list) builds
  that path under a temporary root with a copy of the config. `raw-text.test.ts` copies `biome.json`
  and `.gitignore` there and links `node_modules` and `packages` in (a `junction` link, which Windows
  allows without an administrator).
- Biome's `--stdin-file-path` doesn't help: on standard input it prints only whether the text is
  fixed, not the plugins' diagnostics.
- Don't make the walking tests skip vanished files: that hides the next test that writes into the
  tree.
