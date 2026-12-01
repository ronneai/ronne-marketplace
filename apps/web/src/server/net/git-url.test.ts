import { describe, expect, it } from "vitest";
import { checkGitUrl } from "./endpoint";

const problem = (url: string) => {
  const result = checkGitUrl(url);
  return result.ok ? "ok" : result.problem;
};

describe("checkGitUrl (152)", () => {
  it("takes an https URL, normalised: lower-case host, no default port, no trailing slash or dot", () => {
    for (const [typed, stored] of <[string, string][]>[
      ["  https://GitHub.com:443/Acme/Plugins.git/  ", "https://github.com/Acme/Plugins.git"],
      ["https://GitHub.com./acme/plugins.git", "https://github.com/acme/plugins.git"],
      ["http://gitlab.corp:80/acme/plugins.git//", "http://gitlab.corp/acme/plugins.git"],
    ]) {
      const result = checkGitUrl(typed);
      expect(result.ok && result.url.href, typed).toBe(stored);
      expect(result.ok && result.addresses, typed).toBeNull();
    }
  });

  it("takes any host, the company's own network and http:// included (owner, 2026-11-30)", () => {
    for (const url of [
      "http://gitlab.corp/acme/plugins.git",
      "https://10.0.0.7/acme/plugins.git",
      "http://192.168.1.10:3000/acme/plugins.git",
      "https://[fd00::1]/acme/plugins.git",
      "http://127.0.0.1:53000/ronne/plugins.git",
      "https://git.internal.example/acme/plugins.git",
    ])
      expect(problem(url), url).toBe("ok");
  });

  it.each([
    ["git@github.com:acme/plugins.git", "not a url"],
    ["ssh://git@github.com/acme/plugins.git", "not a url"],
    ["file:///srv/git/plugins.git", "not a url"],
    ["ftp://github.com/acme/plugins.git", "not a url"],
    ["github.com/acme/plugins.git", "not a url"],
    ["https://", "not a url"],
    ["https://github.com\\@10.0.0.5/acme/plugins.git", "not a url"],
    ["https://github.com /acme/plugins.git", "not a url"],
    ["https://github.com../acme/plugins.git", "not a url"],
    ["https://github..com/acme/plugins.git", "not a url"],
    ["https://token@github.com/acme/plugins.git", "credentials in url"],
    ["https://user:pass@github.com/acme/plugins.git", "credentials in url"],
    ["http://user:pw@gitlab.corp/acme/plugins.git", "credentials in url"],
    ["https://github.com/acme/plugins.git?ref=main", "query or fragment"],
    ["https://github.com/acme/plugins.git?", "query or fragment"],
    ["https://github.com/acme/plugins.git#main", "query or fragment"],
    ["https://github.com/acme/plugins.git#", "query or fragment"],
    ["https://github.com", "no repository path"],
    ["https://github.com/", "no repository path"],
    ["https://github.com//", "no repository path"],
  ])("refuses %s (%s)", (url, expected) => {
    expect(problem(url)).toBe(expected);
  });
});
