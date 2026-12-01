/**
 * A git repository on a host, as Ronne uses it (152): the domains ask for one by its settings and
 * never import the git client. Pushes are fast-forward only; nothing here can force one.
 */

/** Why a git operation failed, in words Test connection (152) and the runs (153, 154) can show. */
export type GitRemoteProblem =
  /** The host answered 401 or 403: the token was refused, or can't do this. */
  | "refused"
  /** The host answered 404: no such repository, or the token can't see it. */
  | "not found"
  /** No answer: refused connection, DNS, TLS, or a timeout. */
  | "unreachable"
  /** A request or a redirect to another origin, which the client never makes. */
  | "other origin"
  /** The answers ran past the byte limit. */
  | "too large"
  /** The branch moved on the host since it was read: the push would not be a fast-forward. */
  | "not fast-forward"
  /** Anything else the host said that isn't git's smart HTTP. */
  | "protocol";

export class GitRemoteError extends Error {
  constructor(
    readonly problem: GitRemoteProblem,
    detail: string,
  ) {
    super(`${problem}: ${detail}`);
    this.name = "GitRemoteError";
  }
}

/** A reference on the host: `HEAD` or `refs/heads/…` (and tags), with its commit. */
export type GitRef = { ref: string; oid: string };

export type GitAuthor = { name: string; email: string };

/**
 * One entry of a commit's tree (154): a file with its bytes and executable bit, or what is never
 * written or followed: a symbolic link (its target unread) and a submodule (another repository).
 */
export type GitSnapshotEntry =
  | { path: string; kind: "file"; bytes: Uint8Array; executable: boolean }
  | { path: string; kind: "link" | "submodule" };

/** What `snapshot` read: the ref it resolved, the commit, and the tree's entries, path order. */
export type GitSnapshot = { ref: string; commit: string; entries: GitSnapshotEntry[] };

export type GitSnapshotLimits = { maxFiles: number; maxBytes: number };

export type GitRemote = {
  /** The host's references (git's `info/refs`); nothing is fetched or written. */
  listRefs: () => Promise<GitRef[]>;
  /**
   * Gets `branch` into the empty folder `dir`: its last commit only (a shallow clone), or, when the
   * host has no such branch yet, an empty repository that will create it on the first push.
   */
  checkout: (dir: string, branch: string) => Promise<{ created: boolean }>;
  /** Commits every change in `dir`'s files, added and removed; null when nothing changed. */
  commitAll: (dir: string, message: string, author: GitAuthor) => Promise<string | null>;
  /** Pushes `branch` to the host, fast-forward only. */
  push: (dir: string, branch: string) => Promise<void>;
  /**
   * Reads one commit's files (154), never writing them: `ref` a branch, a tag or a commit at the
   * tip of one (null: the host's default branch) is fetched shallowly into the git folder `gitdir`
   * (bare, created here), and its tree is read from the objects. Past `limits`, it stops with
   * "too large". "not found" when the host has no such ref.
   */
  snapshot: (gitdir: string, ref: string | null, limits: GitSnapshotLimits) => Promise<GitSnapshot>;
};
