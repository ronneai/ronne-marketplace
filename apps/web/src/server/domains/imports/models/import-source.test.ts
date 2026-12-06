import { describe, expect, it } from "vitest";
import { parseAllowedHosts } from "../../../net/endpoint";
import { hostListed, importPath, isLfsPointer, parseImportSource } from "./import-source";

const NONE = { httpHosts: parseAllowedHosts(undefined) };
/** A private lab's hosts, as the operator lists them in RONNE_GIT_HTTP_HOSTS (211). */
const LAB = { httpHosts: parseAllowedHosts("git.acme.internal 10.0.0.7") };

const url = (text: string, options = LAB) => {
  const parsed = parseImportSource(text, options);
  if (!parsed.ok) throw new Error(parsed.problem);
  return parsed.url;
};

describe("where an import reads from (154)", () => {
  it("reads owner/repo as GitHub's, and a URL with 152's checks", () => {
    expect(url("anthropics/skills").href).toBe("https://github.com/anthropics/skills.git");
    expect(url(" https://GitLab.com/acme/tools.git ").href).toBe(
      "https://gitlab.com/acme/tools.git",
    );
    for (const [text, problem] of [
      ["", "empty"],
      ["https://user:pw@github.com/a/b.git", "credentials in url"],
      ["https://github.com/a/b.git?x=1", "query or fragment"],
      ["ftp://github.com/a/b.git", "not a url"],
      ["a/b/c", "not a url"],
      ["../x", "not a url"],
    ] as const)
      expect(parseImportSource(text, NONE), text).toEqual({ ok: false, problem });
  });

  it("reads http:// only on a host the operator lists (211)", () => {
    expect(parseImportSource("http://github.com/a/b.git", NONE)).toEqual({
      ok: false,
      problem: "not https",
    });
    expect(parseImportSource("http://git.acme.internal/a/b.git", NONE)).toEqual({
      ok: false,
      problem: "not https",
    });
    expect(url("http://git.acme.internal/a/b.git").href).toBe("http://git.acme.internal/a/b.git");
    // The shorthand is always GitHub over https, whatever the list.
    expect(url("acme/tools", NONE).protocol).toBe("https:");
  });

  it("lets root's host list decide, with ports as they're listed", () => {
    expect(hostListed(["github.com"], url("https://github.com/a/b.git"))).toBe(true);
    expect(hostListed(["github.com"], url("https://evil.github.com.example/a/b.git"))).toBe(false);
    expect(hostListed(["github.com"], url("https://github.com:8443/a/b.git"))).toBe(false);
    expect(hostListed(["github.com:8443"], url("https://github.com:8443/a/b.git"))).toBe(true);
    expect(hostListed(["github.com:443"], url("https://github.com/a/b.git"))).toBe(true);
    expect(hostListed(["git.acme.internal"], url("http://git.acme.internal/a/b.git"))).toBe(true);
    expect(hostListed(["10.0.0.7:3000"], url("http://10.0.0.7:3000/a/b.git"))).toBe(true);
    expect(hostListed([], url("https://github.com/a/b.git"))).toBe(false);
  });

  it("reads a path inside the repository, never one that leaves it", () => {
    expect(importPath("/skills/pdf/")).toBe("skills/pdf");
    expect(importPath("./skills//pdf")).toBe("skills/pdf");
    expect(importPath(null)).toBe("");
    expect(importPath("skills/../../etc")).toBeNull();
  });

  it("tells a Git LFS pointer from a file", () => {
    const encode = (text: string) => new TextEncoder().encode(text);
    expect(
      isLfsPointer(encode("version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 12\n")),
    ).toBe(true);
    expect(isLfsPointer(encode("# Not a pointer\n"))).toBe(false);
  });
});
