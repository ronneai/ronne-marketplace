import type { NewAuditEvent } from "../../audit/models/audit-event";
import type { AccessTokenSummary } from "../models/access-token";
import type { Memberships, Role } from "../models/user";

export type NewTokenRow = {
  userId: string;
  name: string;
  tokenHash: string;
  tokenPrefix: string;
  expiresAt: Date | null;
  createdAt: Date;
  /** How it was made: the web page, `rmk login`, or a browser approval (107). */
  via: TokenVia;
};

export type TokenVia = NonNullable<AccessTokenSummary["via"]>;

/** A token found by its hash, with its owner, for the bearer guard. */
export type TokenWithUser = {
  token: { id: string; name: string; expiresAt: Date | null; revokedAt: Date | null };
  user: {
    id: string;
    email: string;
    name: string;
    role: Role;
    workspaces: Memberships;
    /** Their personal workspace's id (114), or null. */
    personal?: string | null;
    disabledAt: Date | null;
    /** Erased (103): refused like a disabled one; it has no tokens left either. */
    erasedAt: Date | null;
    /** The password root chose must be replaced first (128): the guard refuses all but `/me`. */
    passwordChangeRequired?: boolean;
  };
};

/** What the token services need from storage. Implemented with Kysely in kysely-token-repository.ts. */
export interface TokenRepository {
  transaction<T>(work: (repo: TokenRepository) => Promise<T>): Promise<T>;
  /** Tokens that are neither revoked nor expired at `now`. */
  countActive(userId: string, now: Date): Promise<number>;
  activeNameTaken(userId: string, name: string, now: Date): Promise<boolean>;
  /**
   * Holds the account's row until the transaction ends, and says whether it may still have a token
   * from this password (200): not disabled or erased, its password still the hash that was checked.
   */
  lockPasswordStill(userId: string, passwordHash: string): Promise<boolean>;
  insert(row: NewTokenRow): Promise<string>;
  /** The user's tokens, newest first. */
  listForUser(userId: string): Promise<AccessTokenSummary[]>;
  /** The token, only if it belongs to the user. */
  findOwned(tokenId: string, userId: string): Promise<AccessTokenSummary | null>;
  revoke(tokenId: string, now: Date): Promise<void>;
  findByHash(tokenHash: string): Promise<TokenWithUser | null>;
  /** Sets last_used_at to `now` unless it was set in the last minute. Returns whether it wrote. */
  touchLastUsed(tokenId: string, now: Date): Promise<boolean>;
  recordAudit(event: NewAuditEvent, now: Date): Promise<void>;
  /**
   * Active tokens (at `now`) that last past `cutoff`, with no expiry or a later one, among the
   * tokens of reviewers (root, or a moderator or admin of a shared workspace, as the two-factor
   * coverage counts them) or of everyone else (162).
   */
  tokensPast(cutoff: Date, owners: "reviewers" | "others", now: Date): Promise<string[]>;
  /** Sets these tokens' expiry to `expiresAt` where theirs is later or absent; how many changed. */
  shortenTo(ids: readonly string[], expiresAt: Date): Promise<number>;
}
