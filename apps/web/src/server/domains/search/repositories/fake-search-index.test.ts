import { describe, expect, it } from "vitest";
import { fakeSearchIndex } from "./fake-search-index";
import { doc, searchIndexContract } from "./search-index-contract";

// The fake stands in for an external engine in 205's tests, so it behaves as one must.
searchIndexContract("the fake index (205)", { create: () => fakeSearchIndex() });

describe("the fake index", () => {
  it("is shared when asked, and keeps what it holds for a test to look at", async () => {
    const index = fakeSearchIndex("shared");
    await index.put([doc("a")]);
    expect(index.kind).toBe("shared");
    expect([...index.documents.keys()]).toEqual(["a"]);
  });
});
