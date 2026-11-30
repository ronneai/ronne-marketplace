import type { HostKind, Visibility } from "./git-repository";

/**
 * Reading a repository's visibility from its host (152, task 4b), with the repository's own token.
 * Checked against each host's docs on 2026-11-30:
 * - GitHub: `GET /repos/{owner}/{repo}` → `visibility` (or `private`); fine-grained permission
 *   "Metadata: read", which GitHub adds to every fine-grained token. API at `api.github.com`,
 *   `api.<name>.ghe.com` (data residency), or `<host>/api/v3` (Enterprise Server).
 * - GitLab: `GET /api/v4/projects/<url-encoded path>` → `visibility`; needs `read_api` (a
 *   `write_repository` or `read_repository` token alone can't call the API). Same origin.
 * - Bitbucket Cloud: `GET api.bitbucket.org/2.0/repositories/{workspace}/{repo}` → `is_private`;
 *   repository read. Bitbucket Data Center isn't read: `unknown`.
 * - Azure DevOps: `GET {org}/{project}/_apis/git/repositories/{repo}` → `project.visibility`; Code
 *   (read). When the answer leaves it out, `{org}/_apis/projects/{project}` (Project and Team: Read).
 * Anything else reads `unknown`.
 */
export type VisibilityRequest = { url: URL; headers: Record<string, string> };

const basic = (user: string, token: string) =>
  `Basic ${Buffer.from(`${user}:${token}`).toString("base64")}`;

/** The repository's path without `.git`: `acme/plugins`. */
const repoPath = (url: URL) =>
  url.pathname
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "");

/** The origins a token may go to for this repository: its own, and its host's known API origin. */
export const apiOrigins = (kind: HostKind, url: URL): string[] => {
  const origins = [url.origin];
  if (kind === "github") {
    if (url.hostname === "github.com") origins.push("https://api.github.com");
    else if (url.hostname.endsWith(".ghe.com")) origins.push(`https://api.${url.hostname}`);
  }
  if (kind === "bitbucket" && url.hostname === "bitbucket.org")
    origins.push("https://api.bitbucket.org");
  return origins;
};

/**
 * The requests that read the visibility, in order (the next one only when the one before gave no
 * answer); empty for a host Ronne can't ask. `username` is what git sends with the token.
 */
export const visibilityRequests = (
  kind: HostKind,
  url: URL,
  token: string | null,
  username: string | null,
): VisibilityRequest[] => {
  const path = repoPath(url);
  const parts = path.split("/");
  const json = { accept: "application/json" };
  switch (kind) {
    case "github": {
      if (parts.length !== 2) return [];
      const api =
        url.hostname === "github.com"
          ? "https://api.github.com"
          : url.hostname.endsWith(".ghe.com")
            ? `https://api.${url.hostname}`
            : `${url.origin}/api/v3`;
      return [
        {
          url: new URL(`${api}/repos/${parts.map(encodeURIComponent).join("/")}`),
          headers: {
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
        },
      ];
    }
    case "gitlab":
      if (parts.length < 2) return [];
      return [
        {
          url: new URL(`${url.origin}/api/v4/projects/${encodeURIComponent(path)}`),
          headers: { ...json, ...(token ? { "private-token": token } : {}) },
        },
      ];
    case "bitbucket": {
      if (url.hostname !== "bitbucket.org" || parts.length !== 2) return [];
      // An access token is a Bearer token; an API token signs in with its account as Basic.
      const auth: Record<string, string> = !token
        ? {}
        : !username || username.startsWith("x-")
          ? { authorization: `Bearer ${token}` }
          : { authorization: basic(username, token) };
      return [
        {
          url: new URL(
            `https://api.bitbucket.org/2.0/repositories/${parts.map(encodeURIComponent).join("/")}`,
          ),
          headers: { ...json, ...auth },
        },
      ];
    }
    case "azure-devops": {
      // dev.azure.com/{org}/{project}/_git/{repo}
      if (url.hostname !== "dev.azure.com" || parts.length !== 4 || parts[2] !== "_git") return [];
      // A path that doesn't decode (`P%`) names nothing Ronne can ask about.
      let decoded: string[];
      try {
        decoded = parts.map(decodeURIComponent);
      } catch {
        return [];
      }
      const [org, project, , repo] = decoded;
      const auth: Record<string, string> = token ? { authorization: basic("", token) } : {};
      const at = (rest: string) => new URL(`${url.origin}/${rest}?api-version=7.1`);
      const e = encodeURIComponent;
      return [
        {
          url: at(`${e(org ?? "")}/${e(project ?? "")}/_apis/git/repositories/${e(repo ?? "")}`),
          headers: { ...json, ...auth },
        },
        {
          url: at(`${e(org ?? "")}/_apis/projects/${e(project ?? "")}`),
          headers: { ...json, ...auth },
        },
      ];
    }
    default:
      return [];
  }
};

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** The value, exactly as the hosts' docs write it (lowercase), or null. */
const named = (value: unknown, allowed: readonly Visibility[]): Visibility | null =>
  typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as Visibility)
    : null;

/** What one answer says, or null when it says nothing Ronne can read. */
export const visibilityFrom = (kind: HostKind, body: unknown): Visibility | null => {
  const answer = record(body);
  switch (kind) {
    case "github": {
      const visibility = named(answer.visibility, ["private", "internal", "public"]);
      const flag = typeof answer.private === "boolean" ? answer.private : null;
      // An answer that contradicts itself says nothing: `public` must be `private: false`.
      if (visibility && flag !== null && (visibility === "public") === flag) return null;
      return visibility ?? (flag === null ? null : flag ? "private" : "public");
    }
    case "gitlab":
      return named(answer.visibility, ["private", "internal", "public"]);
    case "bitbucket":
      return typeof answer.is_private === "boolean"
        ? answer.is_private
          ? "private"
          : "public"
        : null;
    case "azure-devops":
      // The repository's answer holds it in `project`; the project's answer at the top. When
      // `project` is there, only it counts.
      return "project" in answer
        ? named(record(answer.project).visibility, ["private", "public"])
        : named(answer.visibility, ["private", "public"]);
    default:
      return null;
  }
};
