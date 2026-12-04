import { describe, expect, it } from "vitest";
import { fingerprintOf } from "../models/search";
import { foldTerm, miniSearchIndex } from "./minisearch-index";
import { doc, searchIndexContract } from "./search-index-contract";

// 142's and 144's behaviour, as every engine must meet it (205).
searchIndexContract("the MiniSearch index (142)", { create: miniSearchIndex });

describe("the MiniSearch index's folding (142)", () => {
  it("folds accents, case and Portuguese alike", () => {
    expect(foldTerm("Ação")).toBe("acao");
    expect(foldTerm("SÉCURISÉ")).toBe("securise");
    expect(foldTerm("plain")).toBe("plain");
  });
});

describe("fingerprintOf", () => {
  it("changes with any field or the listed version, not with the order of old names", () => {
    const base = { ...doc("a"), aliases: ["@x/1", "@x/2"] };
    const { fingerprint: _, ...fields } = base;
    const same = fingerprintOf({ ...fields, aliases: ["@x/2", "@x/1"] }, "v-a");
    expect(fingerprintOf(fields, "v-a")).toBe(same);
    expect(fingerprintOf(fields, "v-b")).not.toBe(same);
    expect(fingerprintOf({ ...fields, description: "x" }, "v-a")).not.toBe(same);
    expect(fingerprintOf({ ...fields, workspaceId: "w9" }, "v-a")).not.toBe(same);
  });
});

describe("fingerprintOf with contents (144)", () => {
  it("changes when the version's text arrives, and not without a contents key", () => {
    const fields = doc("a");
    expect(fingerprintOf(fields, "v-a", null)).toBe(fingerprintOf(fields, "v-a"));
    expect(fingerprintOf(fields, "v-a", "none")).not.toBe(fingerprintOf(fields, "v-a", "t1"));
    // Its text isn't hashed: only whether, and when, it was written.
    expect(fingerprintOf({ ...fields, contents: "x" }, "v-a", "t1")).toBe(
      fingerprintOf(fields, "v-a", "t1"),
    );
  });
});
