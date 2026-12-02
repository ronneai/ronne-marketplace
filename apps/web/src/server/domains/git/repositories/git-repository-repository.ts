import type { NewAuditEvent } from "../../audit/models/audit-event";
import type { GitUse, HostKind, Visibility } from "../models/git-repository";

/** A git repository as stored (152). `tokenEnc` never leaves the server domain. */
export type GitRepositoryRow = {
  id: string;
  name: string;
  url: string;
  hostKind: HostKind;
  branch: string;
  use: GitUse;
  username: string | null;
  tokenEnc: string | null;
  visibility: Visibility;
  visibilityReadAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type GitRepositoryFields = Pick<
  GitRepositoryRow,
  "name" | "url" | "hostKind" | "branch" | "use" | "username" | "tokenEnc"
>;

/** What the git service needs from storage (152). Kysely: kysely-git-repository-repository.ts. */
export interface GitRepositoryRepository {
  transaction<T>(work: (repo: GitRepositoryRepository) => Promise<T>): Promise<T>;
  list(): Promise<GitRepositoryRow[]>;
  /** The row, locked until the transaction ends when `lock` is set (one change at a time). */
  byId(id: string, lock?: boolean): Promise<GitRepositoryRow | null>;
  /** The id of the repository with this name, if any. */
  idByName(name: string): Promise<string | null>;
  insert(row: GitRepositoryFields & { id: string; createdBy: string; now: Date }): Promise<void>;
  /**
   * Saves an edit. `resetVisibility` sets the visibility back to `unknown`, unread: the URL or the
   * host changed, so what was read belongs to another repository. `forgetListing` deletes its
   * import source listing (201): the URL, the host or the branch changed, so what was listed is
   * another repository's, or another branch's.
   */
  update(
    id: string,
    fields: GitRepositoryFields,
    now: Date,
    resetVisibility?: boolean,
    forgetListing?: boolean,
  ): Promise<void>;
  remove(id: string): Promise<boolean>;
  /**
   * Records what was read, only while the row still has the URL and host kind it was read for: a
   * read that finishes after an edit moved the repository writes nothing.
   */
  setVisibility(
    id: string,
    visibility: Visibility,
    readAt: Date,
    readFor: { url: string; hostKind: HostKind },
  ): Promise<void>;
  /** Every kept token, for rotate-secret (098). */
  tokens(): Promise<{ id: string; url: string; tokenEnc: string }[]>;
  /** Replaces a token only where it still is `from` (a save meanwhile wins). Returns whether it wrote. */
  replaceToken(id: string, from: string, to: string): Promise<boolean>;
  recordAudit(event: NewAuditEvent, now: Date): Promise<void>;
}
