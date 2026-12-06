// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GitRepositoryNameTakenError,
  GitUrlRefusedError,
  InvalidGitRepositoryError,
} from "@/server/domains/git/exceptions/errors";
import type {
  ConnectionTest,
  GitRepositoryView,
} from "@/server/domains/git/services/git-repositories";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const git = vi.hoisted(() => ({
  addGitRepository: vi.fn(),
  updateGitRepository: vi.fn(),
  removeGitRepository: vi.fn(),
  testGitConnection: vi.fn(),
  listGitRepositories: vi.fn(),
}));
vi.mock("@/server/domains/git/actions/git-repositories", () => git);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/http/request-headers", () => ({ requestHeaders: async () => new Headers() }));

const { saveGitRepositoryFromForm, removeGitRepositoryFromForm } = await import("./actions");
const { inLocale } = await import("@/test/intl");
const { englishLeaks } = await import("@/test/english-leak");
const { GitRepositories } = await import("./GitRepositories");
const { GitRepositoryForm, TestAnswer } = await import("./GitRepositoryForm");

const REPO: GitRepositoryView = {
  id: "r1",
  name: "plugins",
  url: "https://github.com/acme/plugins.git",
  host: "github.com",
  hostKind: "github",
  branch: "main",
  use: "push",
  username: null,
  token: "set",
  needsHttps: false,
  visibility: "private",
  visibilityReadAt: new Date("2026-11-30T12:00:00.000Z"),
  createdAt: new Date("2026-11-30T11:00:00.000Z"),
  updatedAt: new Date("2026-11-30T11:00:00.000Z"),
};
const html = (element: ReactElement) => renderToStaticMarkup(element);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

let root: Root | null = null;
let host: HTMLElement;
const mount = async (element: ReactElement) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root?.render(element));
};
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});
const type = async (selector: string, value: string) => {
  const input = host.querySelector(selector) as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
const FIELDS = {
  name: "plugins",
  url: "https://github.com/acme/plugins.git",
  hostKind: "",
  branch: "main",
  use: "push",
  username: "",
  token: "github_pat_SECRET",
};

describe("the Git repositories list (152)", () => {
  it("says when none is linked, with Add", () => {
    const page = text(html(<GitRepositories repositories={[]} />));
    expect(page).toContain("No repository is linked yet.");
    expect(page).toContain("Add repository");
  });

  it("shows each repository: host, branch, use, whether a token is kept, and the visibility read", () => {
    const page = html(
      <GitRepositories
        repositories={[
          REPO,
          {
            ...REPO,
            id: "r2",
            name: "feed",
            token: "none",
            visibility: "unknown",
            visibilityReadAt: null,
            use: "read",
          },
          { ...REPO, id: "r3", name: "lost", token: "unreadable", visibility: "public" },
        ]}
      />,
    );
    const words = text(page);
    for (const shown of [
      "plugins",
      "github.com",
      "GitHub",
      "main",
      "Push",
      "Token set",
      "Private",
      "No token",
      "Unknown",
      "Read",
      "The stored token can't be read: enter it again",
      "Public",
    ])
      expect(words, shown).toContain(shown);
    expect(page).toContain('dateTime="2026-11-30T12:00:00.000Z"');
    expect(page).toContain('aria-label="Edit plugins"');
    expect(page).toContain('aria-label="Remove feed"');
    expect(words).not.toContain("Needs an https:// address");
    // Never a token.
    expect(page).not.toContain("github_pat");
  });
});

describe("the repository form (152)", () => {
  it("guesses the host from the address, and gives that host's token help", async () => {
    await mount(<GitRepositoryForm repository={null} onDone={() => {}} />);
    await type("#git-url", "https://gitlab.com/acme/plugins.git");
    expect(host.textContent).toContain("From the address (GitLab)");
    expect(host.textContent).toContain("read_api");
    await type("#git-url", "https://dev.azure.com/acme/p/_git/r");
    expect(host.textContent).toContain("Project and Team: read");
    await type("#git-url", "https://bitbucket.org/acme/plugins.git");
    expect(host.textContent).toContain("Repositories: write");
    await type("#git-url", "https://git.corp/acme/plugins.git");
    expect(host.textContent).toContain("whatever it issues for git over HTTPS");
  });

  it("never holds a kept token: it says one is kept, and offers to remove it", async () => {
    await mount(<GitRepositoryForm repository={REPO} onDone={() => {}} />);
    expect((host.querySelector("#git-token") as HTMLInputElement).value).toBe("");
    expect(host.textContent).toContain("A token is kept. Leave this empty to keep it");
    expect(host.querySelector("#git-remove-token")).not.toBeNull();
    expect((host.querySelector("#git-name") as HTMLInputElement).value).toBe("plugins");
    expect(host.innerHTML).not.toContain("github_pat");
  });

  it("says when the kept token can't be read, and offers no Remove when there's none", async () => {
    await mount(
      <GitRepositoryForm repository={{ ...REPO, token: "unreadable" }} onDone={() => {}} />,
    );
    expect(host.textContent).toContain("can't be read with this server's AUTH_SECRET");
    await act(async () => root?.unmount());
    await mount(<GitRepositoryForm repository={{ ...REPO, token: "none" }} onDone={() => {}} />);
    expect(host.querySelector("#git-remove-token")).toBeNull();
  });
});

describe("a repository saved over http:// (211)", () => {
  it("is marked as needing an https:// address", () => {
    const words = text(
      html(
        <GitRepositories
          repositories={[
            REPO,
            {
              ...REPO,
              id: "r4",
              name: "old",
              url: "http://git.acme.internal/acme/plugins.git",
              host: "git.acme.internal",
              hostKind: "other",
              needsHttps: true,
            },
          ]}
        />,
      ),
    );
    expect(words.match(/Needs an https:\/\/ address/g)).toHaveLength(1);
    expect(words).toContain("Needs an https:// address: not connected to until you edit it.");
  });
});

describe("Test connection's answers (152)", () => {
  const answer = (test: ConnectionTest) => text(html(<TestAnswer test={test} />));
  const base = {
    host: "github.com",
    branch: "main",
    use: "push" as const,
    withToken: true,
    visibility: null,
  };

  it("says each of the five lines", () => {
    expect(answer({ ...base, result: "found" })).toContain(
      "Reached github.com, branch main found.",
    );
    expect(answer({ ...base, result: "no branch" })).toContain(
      "Reached github.com; there's no branch main yet.",
    );
    expect(answer({ ...base, result: "refused" })).toContain("The token was refused.");
    expect(answer({ ...base, result: "not found" })).toContain(
      "The repository wasn't found, or the token can't see it.",
    );
    expect(answer({ ...base, result: "unreachable" })).toContain("Couldn't reach github.com.");
  });

  it("says a missing branch is fine only for a push, and a refusal without a token as such", () => {
    expect(answer({ ...base, result: "no branch" })).toContain(
      "That's fine for a push: Ronne creates it.",
    );
    expect(answer({ ...base, use: "both", result: "no branch" })).toContain("fine for a push");
    expect(answer({ ...base, use: "read", result: "no branch" })).not.toContain("fine for a push");
    expect(answer({ ...base, withToken: false, result: "refused" })).toContain(
      "The host refused without a token: this repository needs one.",
    );
    expect(answer({ ...base, withToken: false, result: "refused" })).not.toContain(
      "The token was refused.",
    );
  });

  it("adds the visibility once the host was reached", () => {
    const found = (visibility: "private" | "internal" | "public" | "unknown") =>
      answer({ ...base, result: "found", visibility: { visibility, outcome: "read" } });
    expect(found("private")).toContain("The host says this repository is private.");
    expect(found("internal")).toContain("The host says this repository is internal");
    expect(found("public")).toContain("The host says this repository is public.");
    expect(found("unknown")).toContain("Ronne couldn't read whether this repository is private.");
    // Not reached: nothing about the visibility.
    expect(
      answer({ ...base, result: "refused", visibility: { visibility: "public", outcome: "read" } }),
    ).not.toContain("public");
  });
});

describe("the form's actions (152)", () => {
  it("tests the form as typed, saving nothing", async () => {
    const test: ConnectionTest = {
      host: "github.com",
      branch: "main",
      use: "push",
      withToken: true,
      result: "found",
      visibility: null,
    };
    git.testGitConnection.mockResolvedValue(test);
    expect(
      await saveGitRepositoryFromForm({}, form({ ...FIELDS, id: "r1", intent: "test" })),
    ).toEqual({ test });
    expect(git.testGitConnection).toHaveBeenCalledWith(
      expect.any(Headers),
      expect.objectContaining({ url: FIELDS.url, token: FIELDS.token, removeToken: false }),
      "r1",
    );
    expect(git.addGitRepository).not.toHaveBeenCalled();
    expect(git.updateGitRepository).not.toHaveBeenCalled();
  });

  it("adds without an id, edits with one", async () => {
    expect(await saveGitRepositoryFromForm({}, form({ ...FIELDS, intent: "save" }))).toEqual({
      done: "saved",
    });
    expect(git.addGitRepository).toHaveBeenCalledOnce();
    await saveGitRepositoryFromForm(
      {},
      form({ ...FIELDS, id: "r1", removeToken: "on", intent: "save" }),
    );
    expect(git.updateGitRepository).toHaveBeenCalledWith(
      expect.any(Headers),
      "r1",
      expect.objectContaining({ removeToken: true }),
    );
  });

  it("points an error at its field", async () => {
    for (const [error, field] of [
      [new InvalidGitRepositoryError("branch"), "branch"],
      [new InvalidGitRepositoryError("noAuthSecret"), "token"],
      [new GitUrlRefusedError("credentials in url"), "url"],
      [new GitRepositoryNameTakenError(), "name"],
    ] as const) {
      git.addGitRepository.mockRejectedValueOnce(error);
      const state = await saveGitRepositoryFromForm({}, form({ ...FIELDS, intent: "save" }));
      expect(state.field).toBe(field);
      expect(state.error).toBe(error.message);
    }
  });

  it("removes a repository", async () => {
    expect(await removeGitRepositoryFromForm({}, form({ id: "r1" }))).toEqual({ done: "removed" });
    expect(git.removeGitRepository).toHaveBeenCalledWith(expect.any(Headers), "r1");
  });
});

describe("the Git repositories tab in three languages (152)", () => {
  it("leaves no English on the page in pt and fr", async () => {
    for (const locale of ["pt", "fr"] as const) {
      const page = inLocale(locale, () =>
        html(
          <>
            <GitRepositories
              repositories={[
                REPO,
                { ...REPO, id: "r2", token: "unreadable", visibility: "unknown" },
              ]}
            />
            <TestAnswer
              test={{
                result: "no branch",
                host: "github.com",
                branch: "main",
                use: "push",
                withToken: false,
                visibility: { visibility: "internal", outcome: "read" },
              }}
            />
          </>,
        ),
      );
      expect(await englishLeaks(["admin", "common"], locale, page), locale).toEqual([]);
    }
  });
});
