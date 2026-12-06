import { describe, expect, it } from "vitest";
import { checkGitUrl, gitHttpAllowed, parseAllowedHosts } from "./endpoint";

const NONE = { httpHosts: parseAllowedHosts(undefined) };
/** The tests' git server and a private lab's, as the operator would list them (211). */
const LISTED = { httpHosts: parseAllowedHosts("127.0.0.1, GitLab.Corp.") };

const problem = (url: string, options = NONE) => {
  const result = checkGitUrl(url, options);
  return result.ok ? "ok" : result.problem;
};

describe("checkGitUrl (152)", () => {
  it("takes an https URL, normalised: lower-case host, no default port, no trailing slash or dot", () => {
    for (const [typed, stored] of <[string, string][]>[
      ["  https://GitHub.com:443/Acme/Plugins.git/  ", "https://github.com/Acme/Plugins.git"],
      ["https://GitHub.com./acme/plugins.git", "https://github.com/acme/plugins.git"],
      ["http://gitlab.corp:80/acme/plugins.git//", "http://gitlab.corp/acme/plugins.git"],
    ]) {
      const result = checkGitUrl(typed, LISTED);
      expect(result.ok && result.url.href, typed).toBe(stored);
      expect(result.ok && result.addresses, typed).toBeNull();
    }
  });

  it("takes any host over https, the company's own network included (owner, 2026-11-30)", () => {
    for (const url of [
      "https://10.0.0.7/acme/plugins.git",
      "https://[fd00::1]/acme/plugins.git",
      "https://127.0.0.1:53000/ronne/plugins.git",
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
    ["http://github.com", "no repository path"],
  ])("refuses %s (%s)", (url, expected) => {
    expect(problem(url)).toBe(expected);
  });
});

describe("plain http:// for git (211)", () => {
  it("refuses http:// on every host the operator doesn't list", () => {
    for (const url of [
      "http://github.com/acme/plugins.git",
      "http://gitlab.corp/acme/plugins.git",
      "http://192.168.1.10:3000/acme/plugins.git",
      "http://127.0.0.1:53000/ronne/plugins.git",
      "http://localhost/acme/plugins.git",
      "HTTP://GitHub.com/acme/plugins.git",
    ])
      expect(problem(url), url).toBe("not https");
  });

  it("takes http:// on a listed host, on any port, whatever the case or a trailing dot", () => {
    for (const url of [
      "http://127.0.0.1:53000/ronne/plugins.git",
      "http://127.0.0.1/ronne/plugins.git",
      "http://GITLAB.corp/acme/plugins.git",
      "http://gitlab.corp.:8080/acme/plugins.git",
    ])
      expect(problem(url, LISTED), url).toBe("ok");
  });

  it("refuses a host that only looks like a listed one", () => {
    for (const url of [
      "http://127.0.0.2/ronne/plugins.git",
      "http://gitlab.corp.evil.example/acme/plugins.git",
      "http://evil.example/gitlab.corp/plugins.git",
      "http://xgitlab.corp/acme/plugins.git",
      "http://[::ffff:127.0.0.1]/ronne/plugins.git",
    ])
      expect(problem(url, LISTED), url).toBe("not https");
  });

  it("lets http:// through only for http URLs on listed hosts", () => {
    const hosts = LISTED.httpHosts;
    expect(gitHttpAllowed(new URL("http://127.0.0.1:1/x.git"), hosts)).toBe(true);
    expect(gitHttpAllowed(new URL("https://127.0.0.1/x.git"), hosts)).toBe(false);
    expect(gitHttpAllowed(new URL("http://127.0.0.1/x.git"), NONE.httpHosts)).toBe(false);
  });

  it("checks the shape before the scheme: a refused scheme is the only thing left to change", () => {
    expect(problem("http://user:pw@github.com/acme/plugins.git")).toBe("credentials in url");
    expect(problem("http://github.com/acme/plugins.git?x")).toBe("query or fragment");
  });
});
