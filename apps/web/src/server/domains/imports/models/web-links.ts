import type { HostKind } from "../../git/models/git-repository";

/**
 * Where a browser opens a repository on its host (201): its address without `.git`, a closing `/`,
 * a user name or token, a query or a fragment, such as `https://github.com/acme/skills`.
 */
export const repositoryWebUrl = (address: string): string => {
  const url = new URL(address);
  return `${url.protocol}//${url.host}${url.pathname.replace(/\.git\/?$/, "").replace(/\/$/, "")}`;
};

/** A path's segments, each encoded, joined by `/`; the root (`""` or `.`) is none. */
const segments = (path: string): string =>
  path
    .split("/")
    .filter((part) => part !== "" && part !== ".")
    .map(encodeURIComponent)
    .join("/");

/**
 * Where a browser opens one item of a source on its host, at the source's branch (201): a folder
 * (a skill) or a file (anything else). Each host spells it its own way; for a host Ronne doesn't
 * know (`other`, such as a Gitea or a self-hosted GitLab root didn't mark), there is no link rather
 * than a guess.
 */
export const itemWebUrl = (
  kind: HostKind,
  address: string,
  branch: string,
  item: { path: string; folder: boolean },
): string | null => {
  const base = repositoryWebUrl(address);
  const ref = segments(branch);
  const path = segments(item.path);
  const tail = path ? `/${path}` : "";
  const view = item.folder ? "tree" : "blob";
  switch (kind) {
    case "github":
      return `${base}/${view}/${ref}${tail}`;
    case "gitlab":
      return `${base}/-/${view}/${ref}${tail}`;
    case "bitbucket":
      return `${base}/src/${ref}${tail}`;
    case "azure-devops":
      return `${base}?${new URLSearchParams({ path: `/${path ? item.path : ""}`, version: `GB${branch}` })}`;
    default:
      return null;
  }
};
