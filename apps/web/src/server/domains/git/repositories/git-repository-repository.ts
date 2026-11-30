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
  update(id: string, fields: GitRepositoryFields, now: Date): Promise<void>;
  remove(id: string): Promise<boolean>;
  setVisibility(id: string, visibility: Visibility, readAt: Date): Promise<void>;
  /** Every kept token, for rotate-secret (098). */
  tokens(): Promise<{ id: string; url: string; tokenEnc: string }[]>;
  /** Replaces a token only where it still is `from` (a save meanwhile wins). Returns whether it wrote. */
  replaceToken(id: string, from: string, to: string): Promise<boolean>;
  recordAudit(event: NewAuditEvent, now: Date): Promise<void>;
}
