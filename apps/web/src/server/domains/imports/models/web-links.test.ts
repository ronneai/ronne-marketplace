import { describe, expect, it } from "vitest";
import { itemWebUrl, repositoryWebUrl } from "./web-links";

describe("repositoryWebUrl (201)", () => {
  it("drops .git, a closing slash, credentials, a query and a fragment", () => {
    expect(repositoryWebUrl("https://github.com/acme/skills.git")).toBe(
      "https://github.com/acme/skills",
    );
    expect(repositoryWebUrl("https://github.com/acme/skills/")).toBe(
      "https://github.com/acme/skills",
    );
    expect(repositoryWebUrl("https://me:secret@git.example.com:8443/team/x.git?a=1#b")).toBe(
      "https://git.example.com:8443/team/x",
    );
  });
});

describe("itemWebUrl (201)", () => {
  const skill = { path: "skills/pdf", folder: true };
  const agent = { path: "agents/reviewer.md", folder: false };

  it("spells each known host's folder and file addresses", () => {
    const github = "https://github.com/acme/skills.git";
    expect(itemWebUrl("github", github, "main", skill)).toBe(
      "https://github.com/acme/skills/tree/main/skills/pdf",
    );
    expect(itemWebUrl("github", github, "main", agent)).toBe(
      "https://github.com/acme/skills/blob/main/agents/reviewer.md",
    );
    expect(itemWebUrl("gitlab", "https://gitlab.com/acme/skills.git", "main", skill)).toBe(
      "https://gitlab.com/acme/skills/-/tree/main/skills/pdf",
    );
    expect(itemWebUrl("bitbucket", "https://bitbucket.org/acme/skills.git", "main", agent)).toBe(
      "https://bitbucket.org/acme/skills/src/main/agents/reviewer.md",
    );
    expect(
      itemWebUrl("azure-devops", "https://dev.azure.com/acme/tools/_git/skills", "main", skill),
    ).toBe("https://dev.azure.com/acme/tools/_git/skills?path=%2Fskills%2Fpdf&version=GBmain");
  });

  it("links nothing on a host it doesn't know", () => {
    expect(
      itemWebUrl("other", "https://git.example.com/acme/skills.git", "main", skill),
    ).toBeNull();
  });

  it("encodes each segment, keeps a branch's slashes, and opens a root skill at the root", () => {
    expect(
      itemWebUrl("github", "https://github.com/acme/skills", "release/1.x", {
        path: "skills/my skill#1",
        folder: true,
      }),
    ).toBe("https://github.com/acme/skills/tree/release/1.x/skills/my%20skill%231");
    expect(
      itemWebUrl("github", "https://github.com/acme/skills", "main", { path: "", folder: true }),
    ).toBe("https://github.com/acme/skills/tree/main");
    expect(
      itemWebUrl("github", "https://github.com/acme/skills", "main", { path: ".", folder: true }),
    ).toBe("https://github.com/acme/skills/tree/main");
  });
});
