import { describe, expect, it } from "vitest";
import { checkGitUrl, parseAllowedHosts, type Resolver } from "./endpoint";

const PUBLIC = "140.82.112.4";
const PUBLIC_V6 = "2606:50c0:8000::153";
// One name per address class, so each is refused by what it resolves to, not by its name.
const dns: Record<string, readonly string[]> = {
  "github.com": [PUBLIC, PUBLIC_V6],
  "private.example.com": ["10.0.0.5"],
  "private-172.example.com": ["172.20.1.1"],
  "private-192.example.com": ["192.168.1.10"],
  "loopback.example.com": ["127.0.0.1"],
  "v6-loopback.example.com": ["::1"],
  "link-local.example.com": ["169.254.169.254"],
  "v6-link-local.example.com": ["fe80::1"],
  "unique-local.example.com": ["fd00::1"],
  "shared.example.com": ["100.64.0.1"],
  "mapped.example.com": ["::ffff:10.0.0.5"],
  "nat64.example.com": ["64:ff9b::a00:5"],
  "mixed.example.com": [PUBLIC, "192.168.1.10"],
  "gitlab.corp": ["10.0.0.7"],
  "nothing.example.com": [],
};
const resolve: Resolver = async (host) => {
  const found = dns[host];
  if (!found) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
  return found;
};
const check = (url: string, allowed = "") =>
  checkGitUrl(url, { allowedHosts: parseAllowedHosts(allowed), resolve });
const problem = async (url: string, allowed = "") => {
  const result = await check(url, allowed);
  return result.ok ? "ok" : result.problem;
};

describe("checkGitUrl (152)", () => {
  it("passes an https URL on a public host, normalised, with the addresses to connect to", async () => {
    const result = await check("  https://GitHub.com:443/Acme/Plugins.git/  ");
    expect(result).toEqual({
      ok: true,
      url: new URL("https://github.com/Acme/Plugins.git"),
      addresses: [PUBLIC, PUBLIC_V6],
    });
    if (result.ok) expect(result.url.href).toBe("https://github.com/Acme/Plugins.git");
  });

  it("drops the host's trailing dot, so one repository is stored one way", async () => {
    const plain = await check("https://github.com/acme/plugins.git");
    const dotted = await check("https://GitHub.com./acme/plugins.git");
    expect(dotted.ok && dotted.url.href).toBe("https://github.com/acme/plugins.git");
    expect(dotted.ok && plain.ok && dotted.url.href === plain.url.href).toBe(true);
    const allowed = await check("http://GITLAB.CORP./acme/plugins.git", "gitlab.corp");
    expect(allowed.ok && allowed.url.href).toBe("http://gitlab.corp/acme/plugins.git");
  });

  it.each([
    ["http://github.com/acme/plugins.git", "not https"],
    ["git@github.com:acme/plugins.git", "not a url"],
    ["ssh://git@github.com/acme/plugins.git", "not a url"],
    ["file:///srv/git/plugins.git", "not a url"],
    ["github.com/acme/plugins.git", "not a url"],
    ["https://", "not a url"],
    ["https://token@github.com/acme/plugins.git", "credentials in url"],
    ["https://user:pass@github.com/acme/plugins.git", "credentials in url"],
    ["https://github.com/acme/plugins.git?ref=main", "query or fragment"],
    ["https://github.com/acme/plugins.git?", "query or fragment"],
    ["https://github.com/acme/plugins.git#main", "query or fragment"],
    ["https://github.com/acme/plugins.git#", "query or fragment"],
    ["https://github.com", "no repository path"],
    ["https://github.com/", "no repository path"],
    ["https://github.com//", "no repository path"],
    ["https://github.com\\@10.0.0.5/acme/plugins.git", "not a url"],
    ["https://github.com /acme/plugins.git", "not a url"],
    ["https://github.com../acme/plugins.git", "not a url"],
    ["https://github..com/acme/plugins.git", "not a url"],
  ])("refuses %s (%s)", async (url, expected) => {
    expect(await problem(url)).toBe(expected);
  });

  it.each([
    ["private.example.com", "10/8"],
    ["private-172.example.com", "172.16/12"],
    ["private-192.example.com", "192.168/16"],
    ["loopback.example.com", "loopback"],
    ["v6-loopback.example.com", "IPv6 loopback"],
    ["link-local.example.com", "link-local, cloud metadata"],
    ["v6-link-local.example.com", "IPv6 link-local"],
    ["unique-local.example.com", "IPv6 unique local"],
    ["shared.example.com", "shared (CGNAT)"],
    ["mapped.example.com", "an IPv4-mapped private address"],
    ["nat64.example.com", "a NAT64 private address"],
    ["mixed.example.com", "one public and one private address"],
  ])("refuses a host that resolves to %s (%s)", async (host) => {
    expect(await problem(`https://${host}/acme/plugins.git`)).toBe("internal address");
  });

  it.each([
    ["https://127.0.0.1/acme/plugins.git"],
    ["https://[::1]/acme/plugins.git"],
    ["https://169.254.169.254/acme/plugins.git"],
    ["https://localhost/acme/plugins.git"],
    ["https://git.localhost/acme/plugins.git"],
  ])("refuses an internal address written in the URL: %s", async (url) => {
    expect(await problem(url)).toBe("internal address");
  });

  it("says unresolved for a name that doesn't resolve", async () => {
    expect(await problem("https://missing.example.com/acme/plugins.git")).toBe("unresolved");
    expect(await problem("https://nothing.example.com/acme/plugins.git")).toBe("unresolved");
  });

  it("lets the operator's RONNE_GIT_HOSTS through, http:// too, unresolved", async () => {
    expect(await check("http://gitlab.corp/acme/plugins.git", "gitlab.corp, 10.0.0.9")).toEqual({
      ok: true,
      url: new URL("http://gitlab.corp/acme/plugins.git"),
      addresses: null,
    });
    expect(await problem("https://10.0.0.9/acme/plugins.git", "gitlab.corp, 10.0.0.9")).toBe("ok");
    // Only what it lists: another internal host is still refused.
    expect(await problem("https://private.example.com/acme/plugins.git", "gitlab.corp")).toBe(
      "internal address",
    );
    // Exact hosts only: never a suffix, a prefix, or a name that merely contains it.
    for (const host of ["xgitlab.corp", "gitlab.corp.evil.com", "corp", "evil-gitlab.corp"])
      expect(await problem(`http://${host}/acme/plugins.git`, "gitlab.corp")).toBe("not https");
    // The allowlist skips the address checks, never the git URL's own rules.
    expect(await problem("http://gitlab.corp/acme/plugins.git?x=1", "gitlab.corp")).toBe(
      "query or fragment",
    );
    expect(await problem("http://user:pw@gitlab.corp/acme/plugins.git", "gitlab.corp")).toBe(
      "credentials in url",
    );
  });
});
