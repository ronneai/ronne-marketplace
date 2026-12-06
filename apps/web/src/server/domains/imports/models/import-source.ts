import { checkGitUrl, type GitUrlProblem } from "../../../net/endpoint";

export { IMPORTS_FOLDER } from "./import-folders";

/**
 * Where an import reads from (154): a repository's URL, or GitHub's `owner/repo` shorthand, with
 * 152's checks (`https://`, or `http://` on a host in `RONNE_GIT_HTTP_HOSTS` since 211; no
 * credentials, query or fragment). Root's host list decides whether it may be fetched (decision
 * 5); this only reads what was typed.
 */
export type ImportSource = { ok: true; url: URL } | { ok: false; problem: GitUrlProblem | "empty" };

/** `owner/repo`: GitHub's names, letters, digits, `-`, `_` and `.`, each at most 100. */
const isShorthandPart = (part: string): boolean =>
  part.length >= 1 &&
  part.length <= 100 &&
  part !== "." &&
  part !== ".." &&
  [...part].every(
    (c) =>
      (c >= "a" && c <= "z") ||
      (c >= "A" && c <= "Z") ||
      (c >= "0" && c <= "9") ||
      "-_.".includes(c),
  );

export const parseImportSource = (
  typed: string,
  options: { httpHosts: ReadonlySet<string> },
): ImportSource => {
  const text = typed.trim();
  if (text === "") return { ok: false, problem: "empty" };
  const parts = text.split("/");
  const shorthand =
    !text.includes(":") && parts.length === 2 && parts.every((part) => isShorthandPart(part));
  const checked = checkGitUrl(shorthand ? `https://github.com/${text}.git` : text, options);
  return checked.ok ? { ok: true, url: checked.url } : { ok: false, problem: checked.problem };
};

/** The port a URL connects to: its own, or its scheme's. */
const portOf = (url: URL): string => url.port || (url.protocol === "https:" ? "443" : "80");

/**
 * Whether root's list lets imports fetch from the URL's host (decision 5): an entry without a port
 * names the host on its scheme's port; an entry with one names that port. Compared in lower case,
 * as the list stores them; the URL's own host is already lower case.
 */
export const hostListed = (hosts: readonly string[], url: URL): boolean =>
  hosts.some((entry) => {
    const colon = entry.lastIndexOf(":");
    const name = colon < 0 ? entry : entry.slice(0, colon);
    const port = colon < 0 ? null : entry.slice(colon + 1);
    if (name !== url.hostname) return false;
    return port === null ? url.port === "" : port === portOf(url);
  });

/** What the host list is checked against, and what an error names: `host` or `host:port`. */
export const hostOf = (url: URL): string => url.host;

/** A path inside the repository as typed (`skills/pdf`, `/skills/pdf/`), or null when it leaves it. */
export const importPath = (typed: string | null | undefined): string | null => {
  const parts: string[] = [];
  for (const part of (typed ?? "").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  return parts.join("/");
};

/** The start of a Git LFS pointer file: its content is on another server, never fetched. */
const LFS_POINTER = "version https://git-lfs.github.com/spec/v1";

export const isLfsPointer = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength > 1024) return false;
  return new TextDecoder().decode(bytes.subarray(0, LFS_POINTER.length)) === LFS_POINTER;
};

/** What the limits are on one import's fetch (154): 5,000 files and 50 MiB, as the spec sets. */
export const IMPORT_LIMITS = { maxFiles: 5000, maxBytes: 50 * 1024 * 1024 } as const;
