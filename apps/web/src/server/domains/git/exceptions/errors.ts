import { MESSAGE_FOR_PEOPLE } from "../../../log/message-for-people";
import type { GitUrlProblem } from "../../../net/endpoint";

/** A field of a git repository that can be refused on save (152). */
export type GitRepositoryField =
  | "name"
  | "url"
  | "hostKind"
  | "branch"
  | "use"
  | "username"
  | "token"
  | "noAuthSecret";

const FIELD_MESSAGES: Record<GitRepositoryField, string> = {
  name: "The name is 1 to 40 lowercase letters, digits and hyphens, starting with a letter or digit.",
  url: "Type the repository's address.",
  hostKind: "Choose the host: GitHub, GitLab, Bitbucket, Azure DevOps or another.",
  branch: "That isn't a branch name git accepts.",
  use: "Choose what the repository is for: push, read or both.",
  username: "The user name is 255 characters at most, on one line.",
  token: "The token is 4,096 characters at most, on one line.",
  noAuthSecret: "The server has no AUTH_SECRET to seal the token with: set it, then save again.",
};

const URL_MESSAGES: Record<GitUrlProblem, string> = {
  "not a url": "That isn't a repository address. It starts with https://.",
  "not https":
    "The address must start with https://. The server's operator can allow http:// for a host in RONNE_GIT_HTTP_HOSTS.",
  "credentials in url":
    "Take the user name and password out of the address, and type the token in its own field.",
  "query or fragment": "Take the ? or # part out of the address: a repository's address has none.",
  "no repository path": "Add the repository's path to the address, such as /acme/plugins.git.",
};

/** Errors the git domain raises. Pages turn them into `ERR:` lines. */
export class GitError extends Error {
  override readonly name: string = "GitError";
  // Its messages are for people: the logs write its name and code only.
  readonly [MESSAGE_FOR_PEOPLE] = true;
}

/** A field that can't be saved as typed. */
export class InvalidGitRepositoryError extends GitError {
  override readonly name: string = "InvalidGitRepositoryError";
  constructor(readonly field: GitRepositoryField) {
    super(FIELD_MESSAGES[field]);
  }
}

const URL_REASONS: Record<GitUrlProblem, string> = {
  "not a url": "notUrl",
  "not https": "notHttps",
  "credentials in url": "credentials",
  "query or fragment": "queryOrFragment",
  "no repository path": "noPath",
};

/** The URL is refused by the address checks (`server/net/endpoint.ts`). */
export class GitUrlRefusedError extends GitError {
  override readonly name: string = "GitUrlRefusedError";
  /** The problem as a message key (`problem` has spaces, which a message can't select on). */
  readonly reason: string;
  constructor(readonly problem: GitUrlProblem) {
    super(URL_MESSAGES[problem]);
    this.reason = URL_REASONS[problem];
  }
}

export class GitRepositoryNameTakenError extends GitError {
  override readonly name: string = "GitRepositoryNameTakenError";
  constructor() {
    super("Another repository has that name.");
  }
}

export class GitRepositoryNotFoundError extends GitError {
  override readonly name: string = "GitRepositoryNotFoundError";
  constructor() {
    super("That repository isn't linked any more.");
  }
}

/** The stored token doesn't open with this AUTH_SECRET (changed by hand, or a restore elsewhere). */
export class GitTokenUnreadableError extends GitError {
  override readonly name: string = "GitTokenUnreadableError";
  constructor() {
    super("The stored token can't be read: enter it again.");
  }
}

const CONNECTION_MESSAGES = {
  refused: "Not saved: the host refused the token.",
  refusedNoToken: "Not saved: the host refused without a token. This repository needs one.",
  notFound: "Not saved: the repository wasn't found, or the token can't see it.",
  unreachable: "Not saved: Ronne couldn't reach the host.",
} as const;

/**
 * The check on save (owner, 2026-11-30): the host wasn't reached, or didn't take the credentials,
 * so nothing was saved. `reason` is the message key; `host` names the host.
 */
export class GitConnectionFailedError extends GitError {
  override readonly name: string = "GitConnectionFailedError";
  readonly reason: keyof typeof CONNECTION_MESSAGES;
  constructor(
    result: "refused" | "not found" | "unreachable" | "found" | "no branch",
    readonly host: string,
    withToken: boolean,
  ) {
    const reason =
      result === "refused"
        ? withToken
          ? "refused"
          : "refusedNoToken"
        : result === "not found"
          ? "notFound"
          : "unreachable";
    super(CONNECTION_MESSAGES[reason]);
    this.reason = reason;
  }
}

/**
 * Another save changed the repository's connection (its URL, host kind, user name or token)
 * between this edit's read and its write: what this edit checked no longer holds (152).
 */
export class GitRepositoryChangedError extends GitError {
  override readonly name: string = "GitRepositoryChangedError";
  constructor() {
    super("This repository changed while you were editing it: open it again.");
  }
}
