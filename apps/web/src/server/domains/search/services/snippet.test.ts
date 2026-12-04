import { describe, expect, it } from "vitest";
import { SNIPPET_LENGTH } from "../models/search";
import { snippetOf } from "./snippet";

const marked = (snippet: ReturnType<typeof snippetOf>) =>
  snippet?.marks.map(([start, end]) => snippet.text.slice(start, end));

describe("snippetOf (144)", () => {
  it("takes the first file with a matched word, in the row's order, and marks every match", () => {
    const snippet = snippetOf(
      [
        { path: "ronne.yaml", text: "name: tool\n" },
        { path: "SKILL.md", text: "Run Kubectl,\n\n then kubectl   again." },
        { path: "z.md", text: "kubectl too" },
      ],
      ["kubectl"],
    );
    expect(snippet).toEqual({
      path: "SKILL.md",
      text: "Run Kubectl, then kubectl again.",
      marks: [
        [4, 11],
        [18, 25],
      ],
    });
  });

  it("marks words with accents and case folded, as the index matched them", () => {
    const snippet = snippetOf([{ path: "a.md", text: "Le Déploiement continu." }], ["deploiement"]);
    expect(marked(snippet)).toEqual(["Déploiement"]);
  });

  it("cuts a long text around the first match, between words, with … where it was cut", () => {
    const before = "alpha ".repeat(40);
    const after = " omega".repeat(40);
    const snippet = snippetOf([{ path: "a.md", text: `${before}needle${after}` }], ["needle"]);
    const text = snippet?.text ?? "";
    expect(text.length).toBeLessThanOrEqual(SNIPPET_LENGTH);
    expect(text.startsWith("…alpha ")).toBe(true);
    expect(text.endsWith(" omega…")).toBe(true);
    expect(marked(snippet)).toEqual(["needle"]);
    // Some context before the match, never so much that the match is lost.
    expect(text.indexOf("needle")).toBeGreaterThan(30);
    expect(text.indexOf("needle")).toBeLessThan(60);
  });

  it("starts at the text's start when the match is near it, with no …", () => {
    const snippet = snippetOf([{ path: "a.md", text: `needle${" omega".repeat(60)}` }], ["needle"]);
    expect(snippet?.text.startsWith("needle omega")).toBe(true);
    expect(snippet?.text.endsWith("…")).toBe(true);
  });

  it("keeps a match longer than a snippet, cut, and never splits a character", () => {
    const long = `${"x".repeat(300)}`;
    const snippet = snippetOf([{ path: "a.min.js", text: `aa ${long} bb` }], [long]);
    expect(snippet?.text.length).toBeLessThanOrEqual(SNIPPET_LENGTH);
    const emoji = snippetOf(
      [{ path: "e.md", text: `${"🚀".repeat(100)} needle ${"🚀".repeat(100)}` }],
      ["needle"],
    );
    const text = emoji?.text ?? "";
    // No lone half of a pair: the text survives a round trip through UTF-8.
    expect(new TextDecoder().decode(new TextEncoder().encode(text))).toBe(text);
    expect(text).not.toMatch(/�/);
    expect(marked(emoji)).toEqual(["needle"]);
  });

  it("gives none when no file has the words (the text changed since it was indexed)", () => {
    expect(snippetOf([{ path: "a.md", text: "nothing" }], ["needle"])).toBeNull();
    expect(snippetOf([], ["needle"])).toBeNull();
    expect(snippetOf([{ path: "a.md", text: "needle" }], [])).toBeNull();
  });

  it("finds a word only as a whole word, as the index does", () => {
    expect(snippetOf([{ path: "a.md", text: "needles" }], ["needle"])).toBeNull();
    expect(marked(snippetOf([{ path: "a.md", text: "a needle." }], ["needle"]))).toEqual([
      "needle",
    ]);
  });
});

describe("snippetOf after the witness of task 5 (144)", () => {
  it("finds and marks a word after a tab or a CRLF", () => {
    const tabs = snippetOf([{ path: "Makefile", text: "deploy:\n\tkubectl apply" }], ["kubectl"]);
    expect(tabs?.text).toBe("deploy: kubectl apply");
    expect(marked(tabs)).toEqual(["kubectl"]);
    const crlf = snippetOf([{ path: "a.md", text: "a\r\n\r\n   needle\t\tb" }], ["needle"]);
    expect(crlf?.text).toBe("a needle b");
    expect(marked(crlf)).toEqual(["needle"]);
  });

  it("marks a match longer than a snippet, cut at the room", () => {
    const long = "k".repeat(200);
    const snippet = snippetOf([{ path: "p", text: `intro ${long} outro` }], [long]);
    expect(snippet?.text.length).toBeLessThanOrEqual(SNIPPET_LENGTH);
    expect(snippet?.text.startsWith("…k")).toBe(true);
    expect(marked(snippet)?.[0]).toMatch(/^k{150,}$/);
  });
});
