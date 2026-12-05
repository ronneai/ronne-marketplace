import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  entriesFromModule,
  listEntries,
  MAX_BYTES,
  passwordKey,
  passwordsModule,
} from "./common-passwords.js";

// An entry with what a template literal must escape: a backtick, `${` and a backslash.
const BACKTICK_ENTRY = "back`tick$" + "{x}\\slash";

const FIXTURE = [
  "123456",
  "password",
  "Password1234",
  "password1234",
  "qwerty123456",
  "ＰＡＳＳＷＯＲＤ１２３４５",
  BACKTICK_ENTRY,
  "tab\there123456",
  "a".repeat(129),
  `${"é".repeat(64)}`,
  "",
  "iloveyou1234\r",
].join("\n");

describe("the bundled common passwords (196)", () => {
  it("keeps 12 to 128 characters, NFKC and lower-cased, once each and sorted", () => {
    expect(listEntries(FIXTURE, 1)).toEqual(
      [
        BACKTICK_ENTRY,
        "iloveyou1234",
        "password1234",
        "password12345",
        "qwerty123456",
        "é".repeat(64),
      ].sort(),
    );
  });

  it("compares as the app does: NFKC, then lower case", () => {
    expect(passwordKey("ＰａｓｓＷｏｒｄ")).toBe("password");
  });

  it("refuses a list too short to be the real one", () => {
    expect(() => listEntries(FIXTURE)).toThrow("not the real list");
  });

  it("reads back from the module exactly what went in, backticks and backslashes included", () => {
    const entries = listEntries(FIXTURE, 1);
    const text = passwordsModule(entries);
    expect(entriesFromModule(text)).toEqual(entries);
    // The module is a valid template literal holding the same lines.
    const body = text.slice(text.indexOf("= `") + 2, text.lastIndexOf(";"));
    expect(runInNewContext(body).split("\n").filter(Boolean)).toEqual(entries);
  });

  it("fails when the module would be over 2 MB", () => {
    const big = Array.from({ length: 90_000 }, (_, i) => `${i}`.padStart(24, "x"));
    expect(() => passwordsModule(big)).toThrow(`over the ${MAX_BYTES}-byte limit`);
  });

  it("matches the copy in the repository", () => {
    const text = readFileSync(
      new URL(
        "../../../apps/web/src/server/domains/identity/lists/common-passwords.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const entries = entriesFromModule(text);
    expect(entries.length).toBeGreaterThan(40_000);
    expect(text).toBe(passwordsModule(listEntries(entries.join("\n"))));
    expect(entries).toContain("password1234");
  });
});
