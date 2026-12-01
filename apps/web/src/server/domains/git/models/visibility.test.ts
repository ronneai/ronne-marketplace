import { describe, expect, it } from "vitest";
import { apiOrigins, visibilityFrom, visibilityRequests } from "./visibility";

/**
 * Answers in each host's documented shape (checked 2026-11-30), cut to the fields that matter, as
 * the hosts' own docs and OpenAPI files show them.
 */
const RECORDED = {
  github: {
    private: { id: 1, full_name: "acme/plugins", private: true, visibility: "private" },
    public: { id: 1, full_name: "acme/plugins", private: false, visibility: "public" },
    internal: { id: 1, full_name: "acme/plugins", private: true, visibility: "internal" },
    // An older Enterprise Server without `visibility`: `private` decides.
    noVisibility: { id: 1, full_name: "acme/plugins", private: true },
  },
  gitlab: {
    private: { id: 7, path_with_namespace: "acme/plugins", visibility: "private" },
    public: { id: 7, path_with_namespace: "acme/plugins", visibility: "public" },
    internal: { id: 7, path_with_namespace: "acme/plugins", visibility: "internal" },
  },
  bitbucket: {
    private: { type: "repository", full_name: "acme/plugins", is_private: true },
    public: { type: "repository", full_name: "acme/plugins", is_private: false },
  },
  azure: {
    repoPrivate: { id: "r", name: "plugins", project: { name: "Plugins", visibility: "private" } },
    repoPublic: { id: "r", name: "plugins", project: { name: "Plugins", visibility: "public" } },
    // The repository's answer as the docs' samples show it, without `project.visibility`.
    repoWithout: { id: "r", name: "plugins", project: { name: "Plugins" } },
    projectPrivate: { id: "p", name: "Plugins", visibility: "private" },
  },
};

describe("the visibility each host reports (152, 4b)", () => {
  it.each([
    ["github", RECORDED.github.private, "private"],
    ["github", RECORDED.github.public, "public"],
    ["github", RECORDED.github.internal, "internal"],
    ["github", RECORDED.github.noVisibility, "private"],
    ["gitlab", RECORDED.gitlab.private, "private"],
    ["gitlab", RECORDED.gitlab.public, "public"],
    ["gitlab", RECORDED.gitlab.internal, "internal"],
    ["bitbucket", RECORDED.bitbucket.private, "private"],
    ["bitbucket", RECORDED.bitbucket.public, "public"],
    ["azure-devops", RECORDED.azure.repoPrivate, "private"],
    ["azure-devops", RECORDED.azure.repoPublic, "public"],
    ["azure-devops", RECORDED.azure.projectPrivate, "private"],
  ] as const)("%s: %j → %s", (kind, body, expected) => {
    expect(visibilityFrom(kind, body)).toBe(expected);
  });

  it.each([
    ["github", { visibility: "secret" }],
    ["github", "<html>"],
    ["gitlab", { visibility: 3 }],
    ["gitlab", null],
    ["bitbucket", { is_private: "yes" }],
    ["azure-devops", RECORDED.azure.repoWithout],
    ["azure-devops", { visibility: "organization" }],
    ["other", { visibility: "private" }],
    // Not as the docs write it.
    ["github", { visibility: "PUBLIC" }],
    ["gitlab", { visibility: "Public" }],
    // Contradicting itself: never read as public, nor as private.
    ["github", { visibility: "public", private: true }],
    ["github", { visibility: "private", private: false }],
    ["github", { visibility: "internal", private: false }],
    // The repository's answer with a `project` it can't read doesn't fall through to the top.
    ["azure-devops", { project: { visibility: "organization" }, visibility: "public" }],
  ] as const)("%s: an answer it can't read (%j) gives nothing", (kind, body) => {
    expect(visibilityFrom(kind, body)).toBeNull();
  });
});

describe("the requests that read it (152, 4b)", () => {
  const url = (value: string) => new URL(value);

  it("GitHub: the repository on api.github.com, Bearer, an API version", () => {
    expect(
      visibilityRequests("github", url("https://github.com/acme/plugins.git"), "tok", null),
    ).toEqual([
      {
        url: url("https://api.github.com/repos/acme/plugins"),
        headers: {
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          authorization: "Bearer tok",
        },
      },
    ]);
    expect(
      visibilityRequests("github", url("https://octo.ghe.com/acme/plugins"), "t", null)[0]?.url
        .href,
    ).toBe("https://api.octo.ghe.com/repos/acme/plugins");
    expect(
      visibilityRequests("github", url("https://git.corp/acme/plugins.git"), "t", null)[0]?.url
        .href,
    ).toBe("https://git.corp/api/v3/repos/acme/plugins");
  });

  it("GitLab: the project by its encoded path, on the same origin, PRIVATE-TOKEN", () => {
    expect(
      visibilityRequests("gitlab", url("https://gitlab.com/acme/tools/plugins.git"), "glpat", null),
    ).toEqual([
      {
        url: url("https://gitlab.com/api/v4/projects/acme%2Ftools%2Fplugins"),
        headers: { accept: "application/json", "private-token": "glpat" },
      },
    ]);
  });

  it("Bitbucket Cloud: Bearer for an access token, Basic with the account for an API token", () => {
    const repo = url("https://bitbucket.org/acme/plugins.git");
    expect(visibilityRequests("bitbucket", repo, "t", null)[0]).toEqual({
      url: url("https://api.bitbucket.org/2.0/repositories/acme/plugins"),
      headers: { accept: "application/json", authorization: "Bearer t" },
    });
    expect(
      visibilityRequests("bitbucket", repo, "t", "x-token-auth")[0]?.headers.authorization,
    ).toBe("Bearer t");
    expect(visibilityRequests("bitbucket", repo, "t", "ana")[0]?.headers.authorization).toBe(
      `Basic ${Buffer.from("ana:t").toString("base64")}`,
    );
    // Bitbucket Data Center isn't asked.
    expect(
      visibilityRequests("bitbucket", url("https://bb.corp/scm/acme/plugins.git"), "t", null),
    ).toEqual([]);
  });

  it("Azure DevOps: the repository, then the project; Basic with an empty user", () => {
    const requests = visibilityRequests(
      "azure-devops",
      url("https://dev.azure.com/acme/Plugins%20Team/_git/plugins"),
      "pat",
      null,
    );
    expect(requests.map((r) => r.url.href)).toEqual([
      "https://dev.azure.com/acme/Plugins%20Team/_apis/git/repositories/plugins?api-version=7.1",
      "https://dev.azure.com/acme/_apis/projects/Plugins%20Team?api-version=7.1",
    ]);
    expect(requests[0]?.headers.authorization).toBe(
      `Basic ${Buffer.from(":pat").toString("base64")}`,
    );
  });

  it("sends the token to no lookalike of a host's API", () => {
    // Literal origins, not `apiOrigins`, so the two functions can't loosen together.
    for (const [repo, origin] of [
      ["https://evil-ghe.com/acme/plugins", "https://evil-ghe.com"],
      ["https://x.ghe.com.evil.net/acme/plugins", "https://x.ghe.com.evil.net"],
      ["https://ghe.com/acme/plugins", "https://ghe.com"],
      ["https://evilgithub.com/acme/plugins", "https://evilgithub.com"],
      ["https://github.com.evil.net/acme/plugins", "https://github.com.evil.net"],
    ] as const) {
      expect(visibilityRequests("github", url(repo), "t", null)[0]?.url.origin, repo).toBe(origin);
      expect(apiOrigins("github", url(repo)), repo).toEqual([origin]);
    }
    expect(
      visibilityRequests("github", url("https://octo.ghe.com/a/b"), "t", null)[0]?.url.origin,
    ).toBe("https://api.octo.ghe.com");
    for (const repo of ["https://bitbucket.org.evil.net/a/b", "https://evil-bitbucket.org/a/b"])
      expect(visibilityRequests("bitbucket", url(repo), "t", null), repo).toEqual([]);
    expect(
      visibilityRequests(
        "azure-devops",
        url("https://dev.azure.com.evil.net/a/p/_git/r"),
        "t",
        null,
      ),
    ).toEqual([]);
  });

  it("asks nothing for an Azure DevOps path that doesn't decode", () => {
    expect(
      visibilityRequests("azure-devops", url("https://dev.azure.com/acme/P%25/_git/r"), "t", null)
        .length,
    ).toBe(2);
    for (const repo of [
      "https://dev.azure.com/acme/P%/_git/r",
      "https://dev.azure.com/acme/%E0/_git/r",
    ])
      expect(visibilityRequests("azure-devops", url(repo), "t", null), repo).toEqual([]);
  });

  it("asks nothing of a host it doesn't know, or a path it can't read", () => {
    expect(
      visibilityRequests("other", url("https://git.corp/acme/plugins.git"), "t", null),
    ).toEqual([]);
    expect(visibilityRequests("github", url("https://github.com/acme"), "t", null)).toEqual([]);
    expect(
      visibilityRequests("azure-devops", url("https://dev.azure.com/acme/plugins"), "t", null),
    ).toEqual([]);
  });

  it("sends no Authorization without a token", () => {
    for (const [kind, repo] of [
      ["github", "https://github.com/acme/plugins"],
      ["gitlab", "https://gitlab.com/acme/plugins"],
      ["bitbucket", "https://bitbucket.org/acme/plugins"],
      ["azure-devops", "https://dev.azure.com/acme/p/_git/r"],
    ] as const)
      for (const request of visibilityRequests(kind, url(repo), null, null)) {
        expect(request.headers).not.toHaveProperty("authorization");
        expect(request.headers).not.toHaveProperty("private-token");
      }
  });

  it("every request goes to the repository's origin or its host's known API origin", () => {
    for (const [kind, repo] of [
      ["github", "https://github.com/acme/plugins"],
      ["github", "https://octo.ghe.com/acme/plugins"],
      ["github", "https://git.corp/acme/plugins"],
      ["gitlab", "https://gitlab.com/acme/plugins"],
      ["bitbucket", "https://bitbucket.org/acme/plugins"],
      ["azure-devops", "https://dev.azure.com/acme/p/_git/r"],
    ] as const) {
      const allowed = apiOrigins(kind, url(repo));
      for (const request of visibilityRequests(kind, url(repo), "t", null))
        expect(allowed).toContain(request.url.origin);
    }
    expect(apiOrigins("github", url("https://git.corp/a/b"))).toEqual(["https://git.corp"]);
    expect(apiOrigins("other", url("https://github.com/a/b"))).toEqual(["https://github.com"]);
  });
});
