import { open, SealedValueUnreadableError, seal } from "../../../crypto/sealed";

/**
 * A git repository root links in Admin › Settings (152): for 153 to push the plugin marketplaces to
 * (`push`), for 154 to import from (`read`), or both.
 */
export const HOST_KINDS = ["github", "gitlab", "bitbucket", "azure-devops", "other"] as const;
export type HostKind = (typeof HOST_KINDS)[number];

export const USES = ["push", "read", "both"] as const;
export type GitUse = (typeof USES)[number];

/** What the host says of the repository (4b); `unknown` until read, or when it can't be. */
export const VISIBILITIES = ["private", "internal", "public", "unknown"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** Whether a token is kept, and whether this AUTH_SECRET still opens it. */
export type TokenState = "set" | "none" | "unreadable";

export const DEFAULT_BRANCH = "main";
export const MAX_TOKEN = 4096;
export const MAX_USERNAME = 255;

/** Lowercase letters, digits and `-`, starting with a letter or digit: shown in the list and the audit. */
export const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * A branch name git accepts (`git check-ref-format --branch`, the parts that matter here): no
 * spaces or control characters, none of `~^:?*[\`, no `..`, `@{` or `//`, not starting or ending
 * with `/` or `.`, no part starting with `.` or ending with `.lock`, and not `@` alone.
 */
export const isBranchName = (value: string): boolean =>
  value.length > 0 &&
  value.length <= 255 &&
  value !== "@" &&
  !/[\p{Cc}\s~^:?*[\\]/u.test(value) &&
  !value.includes("..") &&
  !value.includes("@{") &&
  !value.includes("//") &&
  !/^[/.]|[/.]$/.test(value) &&
  value.split("/").every((part) => !part.startsWith(".") && !part.endsWith(".lock"));

/** One line, no control characters: what a user name or a token may hold. */
export const isOneLine = (value: string): boolean => !/[\p{Cc}]/u.test(value);

/** The host kind a URL's host suggests; root can change it. */
export const guessHostKind = (url: URL): HostKind => {
  const host = url.hostname;
  if (host === "github.com" || host.endsWith(".github.com") || host.endsWith(".ghe.com"))
    return "github";
  if (host === "gitlab.com" || host.startsWith("gitlab.")) return "gitlab";
  if (host === "bitbucket.org" || host.startsWith("bitbucket.")) return "bitbucket";
  if (host === "dev.azure.com" || host.endsWith(".visualstudio.com")) return "azure-devops";
  return "other";
};

/**
 * The user name sent with the token when root leaves it empty: what each host takes for a token
 * over HTTPS. GitHub and Azure DevOps ignore it; GitLab takes any for a project token; Bitbucket's
 * repository access tokens use `x-token-auth`.
 */
export const defaultUsername = (kind: HostKind): string =>
  kind === "bitbucket" ? "x-token-auth" : kind === "gitlab" ? "oauth2" : "x-access-token";

/**
 * The token at rest (152), sealed with `crypto/sealed.ts`: its own HKDF `info`, bound to the
 * repository's id and its URL's origin, so a value copied onto another row doesn't open and a
 * token typed for one host never opens for another, whatever changed the row since.
 */
const INFO = "ronne:git-token:v1";
const purpose = (id: string, origin: string) => ({ info: INFO, boundTo: `${id}\n${origin}` });

export const sealToken = (authSecret: string, id: string, origin: string, token: string): string =>
  seal(authSecret, purpose(id, origin), token);

/** The token, or null when this AUTH_SECRET doesn't open it for this repository and origin. */
export const openToken = (
  authSecret: string,
  id: string,
  origin: string,
  stored: string,
): string | null => {
  try {
    return open(authSecret, purpose(id, origin), stored);
  } catch (error) {
    if (error instanceof SealedValueUnreadableError) return null;
    throw error;
  }
};

/** The stored token under a new AUTH_SECRET (rotate-secret, 098), or null when the old one can't open it. */
export const resealToken = (
  from: string,
  to: string,
  id: string,
  origin: string,
  stored: string,
): string | null => {
  const token = openToken(from, id, origin, stored);
  return token === null ? null : sealToken(to, id, origin, token);
};
