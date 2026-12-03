import { describe, expect, it } from "vitest";
import { capFiles, contentsSettings } from "../models/search-text";
import { searchText } from "./search-text";

const file = (path: string, content: string | Uint8Array) => ({
  path,
  bytes: typeof content === "string" ? new TextEncoder().encode(content) : content,
});
const paths = (text: ReturnType<typeof searchText>) => text.files.map((f) => f.path);

describe("a version's text for search (144)", () => {
  it("keeps ronne.yaml, then the body file, then the rest by path", () => {
    const text = searchText(
      [
        file("scripts/b.sh", "b"),
        file("README.md", "readme"),
        file("prompt.md", "you are"),
        file("ronne.yaml", "name: x"),
        file("a.txt", "a"),
      ],
      "prompt.md",
      64 * 1024,
    );
    expect(paths(text)).toEqual(["ronne.yaml", "prompt.md", "README.md", "a.txt", "scripts/b.sh"]);
    expect(text).toMatchObject({ filesIndexed: 5, filesSkipped: 0, truncated: false });
    expect(text.files[1]).toEqual({ path: "prompt.md", text: "you are" });
  });

  it("goes by path alone without a body file, or one that isn't there", () => {
    const files = [file("b.md", "b"), file("ronne.yaml", "y"), file("a.md", "a")];
    expect(paths(searchText(files, null, 1024))).toEqual(["ronne.yaml", "a.md", "b.md"]);
    expect(paths(searchText(files, "SKILL.md", 1024))).toEqual(["ronne.yaml", "a.md", "b.md"]);
    expect(paths(searchText(files, "ronne.yaml", 1024))).toEqual(["ronne.yaml", "a.md", "b.md"]);
  });

  it("skips binaries: invalid UTF-8 and NUL bytes", () => {
    const text = searchText(
      [
        file("ronne.yaml", "y"),
        file("logo.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
        file("latin1.txt", new Uint8Array([0x63, 0x61, 0x66, 0xe9])),
        file("nul.txt", "before\0after"),
        file("ok.md", "Sécurité 🔒"),
      ],
      null,
      1024,
    );
    expect(paths(text)).toEqual(["ronne.yaml", "ok.md"]);
    expect(text.files[1]?.text).toBe("Sécurité 🔒");
    expect(text).toMatchObject({ filesIndexed: 2, filesSkipped: 3, truncated: false });
  });

  it("cuts the file that crosses the cap, and skips what comes after", () => {
    const text = searchText(
      [file("ronne.yaml", "12345"), file("a.md", "abcdefghij"), file("b.md", "more")],
      null,
      12,
    );
    expect(text.files).toEqual([
      { path: "ronne.yaml", text: "12345" },
      { path: "a.md", text: "abcdefg" },
    ]);
    expect(text).toMatchObject({ filesIndexed: 2, filesSkipped: 1, truncated: true });
  });

  it("counts the cap in UTF-8 bytes and never splits a character", () => {
    // "é" is 2 bytes and "🔒" 4: 7 bytes fit "aé" (3) and "🔒" (4), not the next "é".
    const text = searchText([file("a.md", "aé🔒é")], null, 7);
    expect(text.files).toEqual([{ path: "a.md", text: "aé🔒" }]);
    expect(text.truncated).toBe(true);
    // One byte short of a 4-byte character keeps nothing of it.
    expect(searchText([file("a.md", "🔒")], null, 3).files).toEqual([{ path: "a.md", text: "" }]);
  });

  it("keeps a file that fills the cap exactly, whole, and skips the next", () => {
    const text = searchText([file("a.md", "abcd"), file("b.md", "e")], null, 4);
    expect(text.files).toEqual([{ path: "a.md", text: "abcd" }]);
    expect(text).toMatchObject({ filesIndexed: 1, filesSkipped: 1, truncated: false });
  });

  it("keeps nothing from a version with no files", () => {
    expect(searchText([], "SKILL.md", 1024)).toEqual({
      files: [],
      filesIndexed: 0,
      filesSkipped: 0,
      truncated: false,
    });
  });
});

describe("the operator's contents settings (144)", () => {
  it("are on with 64 KiB by default", () => {
    expect(contentsSettings({})).toEqual({ indexed: true, maxBytes: 64 * 1024 });
  });

  it("turn contents off only with off, in any case", () => {
    expect(contentsSettings({ searchContents: "off" }).indexed).toBe(false);
    expect(contentsSettings({ searchContents: " OFF " }).indexed).toBe(false);
    for (const searchContents of ["on", "false", "0", "no"])
      expect(contentsSettings({ searchContents }).indexed).toBe(true);
  });

  it("take a cap from 8 to 512 KiB, and the default for anything else", () => {
    expect(contentsSettings({ searchContentsMaxKib: "8" }).maxBytes).toBe(8 * 1024);
    expect(contentsSettings({ searchContentsMaxKib: "512" }).maxBytes).toBe(512 * 1024);
    expect(contentsSettings({ searchContentsMaxKib: " 16 " }).maxBytes).toBe(16 * 1024);
    for (const searchContentsMaxKib of ["7", "513", "16.5", "-8", "1e2", "lots", ""])
      expect(contentsSettings({ searchContentsMaxKib }).maxBytes, searchContentsMaxKib).toBe(
        64 * 1024,
      );
  });
});

describe("capFiles (144, witness of task 5)", () => {
  it("keeps a row to today's cap, in its order, never splitting a character", () => {
    const files = [
      { path: "ronne.yaml", text: "name: x\n" },
      { path: "SKILL.md", text: "é".repeat(10) },
      { path: "z.md", text: "past the cap" },
    ];
    expect(capFiles(files, 1024)).toEqual(files);
    // 8 bytes of ronne.yaml, then 7 bytes left: three é (2 bytes each), not half of a fourth.
    expect(capFiles(files, 15)).toEqual([files[0], { path: "SKILL.md", text: "ééé" }]);
    expect(capFiles(files, 8)).toEqual([files[0]]);
  });
});
