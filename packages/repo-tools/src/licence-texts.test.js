import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STEWARDS, sha256, textsFromModule, textsModule, validateText } from "./licence-texts.js";

const DATA = new URL("../../../apps/web/src/server/domains/imports/licences/", import.meta.url);

describe("the bundled licence texts (154)", () => {
  it("holds each steward's text as recorded, and the module is as generated", () => {
    const text = readFileSync(new URL("licence-texts.ts", DATA), "utf8");
    const texts = textsFromModule(text);
    const source = JSON.parse(readFileSync(new URL("licence-texts.source.json", DATA), "utf8"));
    expect(Object.keys(texts)).toEqual(STEWARDS.map(([id]) => id));
    for (const [id, url, start] of STEWARDS) {
      expect(validateText(id, texts[id], start)).toBe(texts[id]);
      expect(source.texts[id]).toEqual({ url, sha256: sha256(texts[id]) });
    }
    expect(textsModule(texts)).toBe(text);
  });

  it("refuses a page that isn't the licence, or isn't a licence's size", () => {
    expect(() =>
      validateText("MIT", `<!doctype html>${"x".repeat(600)}`, "Apache License"),
    ).toThrow("doesn't start with");
    expect(() => validateText("X", "Apache License, short", "Apache License")).toThrow(
      "not a licence text",
    );
    expect(validateText("X", `Apache License\r\n${"x".repeat(600)}`, "Apache License")).toBe(
      `Apache License\n${"x".repeat(600)}`,
    );
  });

  it("reads back the texts a module holds, quotes and all", () => {
    const texts = Object.fromEntries(STEWARDS.map(([id]) => [id, `"${id}" \`\${x}\`\n\\`]));
    expect(textsFromModule(textsModule(texts))).toEqual(texts);
  });
});
