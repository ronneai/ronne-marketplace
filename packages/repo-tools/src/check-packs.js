#!/usr/bin/env node
// Usage: node packages/repo-tools/src/check-packs.js (after `pnpm build` and `pnpm build:server`:
// packing the server runs its assembler, which needs the web app's standalone build, 082)
// Packs each published package without writing it (`pnpm pack --dry-run`) and checks its files
// against the allowlist in packs.js. Exits with 1 on any problem (feature 034).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { entriesFromModule } from "./common-passwords.js";
import { BUNDLED_DATA } from "./notices.js";
import { bundledDataProblems, checkPack, PUBLISHED } from "./packs.js";

const packages = fileURLToPath(new URL("../../", import.meta.url));
const license = readFileSync(new URL("../../../LICENSE", import.meta.url), "utf8");

/** The first and last plain entries of the passwords list, looked for in the assembled server code. */
const serverDataProblems = () => {
  const list = entriesFromModule(
    readFileSync(
      new URL(
        "../../../apps/web/src/server/domains/identity/lists/common-passwords.ts",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const serverCode = join(packages, "server", "app", "apps", "web", ".next", "server");
  // Read one file at a time, and only until both entries are found.
  const chunks = existsSync(serverCode)
    ? readdirSync(serverCode, { recursive: true })
        .map(String)
        .filter((path) => path.endsWith(".js"))
        .values()
        .map((path) => readFileSync(join(serverCode, path), "utf8"))
    : [];
  // Plain entries only: one with a quote or a backslash may be escaped in the compiled code.
  const plain = list.filter((entry) => /^[a-z0-9]+$/.test(entry));
  return bundledDataProblems({
    notices: readFileSync(join(packages, "server", "THIRD_PARTY_NOTICES"), "utf8"),
    names: BUNDLED_DATA.map((entry) => entry.name),
    chunks,
    sentinels: [plain[0], plain.at(-1)],
  });
};

let failed = false;
for (const folder of Object.keys(PUBLISHED)) {
  let output;
  try {
    output = execFileSync("pnpm", ["pack", "--dry-run", "--json"], {
      cwd: `${packages}${folder}`,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    failed = true;
    console.error(
      `✗ ${PUBLISHED[folder].name} doesn't pack:\n${error.stderr || error.stdout || error.message}`,
    );
    continue;
  }
  // pnpm prints the prepack script's output first; the JSON report is the last object.
  const pack = JSON.parse(output.slice(output.indexOf("{\n")));
  const problems = checkPack(folder, pack);
  // Each package ships a copy of the repository's LICENSE; they must stay the same.
  if (readFileSync(`${packages}${folder}/LICENSE`, "utf8") !== license)
    problems.push("has a LICENSE that differs from the repository's: copy it again");
  // The server carries its bundled data (196): credited, and the passwords list really compiled in.
  if (folder === "server" && problems.length === 0) problems.push(...serverDataProblems());
  if (problems.length) {
    failed = true;
    console.error(`✗ ${pack.name}:`);
    for (const problem of problems) console.error(`  - ${problem}`);
  } else console.log(`✓ ${pack.name}: ${pack.files.length} files, all on the allowlist.`);
}
if (failed) process.exitCode = 1;
