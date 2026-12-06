import type { queueAccountMail } from "../../mail/services/notices";
import type { CreatedVia } from "../models/user";
import type { IdentityRepository } from "./identity-repository";
import type { EmailCodePauses } from "./kysely-email-code-pauses";
import type { EmailCodeRepository } from "./kysely-email-code-repository";

/** An account's open email change (197): one row of `email_changes`. */
export type OpenEmailChange = { id: string; newEmail: string; createdAt: Date; expiresAt: Date };

/** Who owns an account's email when an identity provider does (197): its name, as root gave it. */
export type EmailOwner = { kind: "scim" | "company"; provider: string };

/** One of the email change's emails, as `queueAccountMail` takes it. */
export type EmailChangeMailInput = Parameters<typeof queueAccountMail>[2];

/** What the email change (197) needs from storage. */
export interface EmailChangeRepository {
  /** The account repository on the same connection: audit, sessions, the signed-in user. */
  identity: IdentityRepository;
  /** The way the account was made (191). */
  createdVia(userId: string): Promise<CreatedVia>;
  /** Whether the account has a password (its credential row has one). */
  hasPassword(userId: string): Promise<boolean>;
  /** The stored password hash, or null: a request is proven with the one it checked (200). */
  passwordHash(userId: string): Promise<string | null>;
  /**
   * The provider that owns the account's email, or null: SCIM (108) while it manages the account,
   * or a company identity provider linked to it (106). A social link (192) owns nothing.
   */
  emailOwner(userId: string): Promise<EmailOwner | null>;
  /** Holds the account's row until the transaction ends, so its email changes one at a time. */
  lockUser(userId: string): Promise<void>;
  /** The account the database finds for this address (loosely, on MySQL and MariaDB), or null. */
  findAccount(email: string): Promise<{ id: string; email: string } | null>;
  /** The account's current email, read in the transaction; null when the account is gone. */
  currentEmail(userId: string): Promise<string | null>;
  openChange(userId: string): Promise<OpenEmailChange | null>;
  /** Puts `change` in place of the account's open change, ending the old one's code. */
  replaceChange(userId: string, change: OpenEmailChange, now: Date): Promise<void>;
  /** Ends the account's open change and its code. Returns whether there was one. */
  endChange(userId: string, now: Date): Promise<boolean>;
  issueCode: EmailCodeRepository["issue"];
  verifyCode: EmailCodeRepository["verify"];
  /** Wrong codes per address (209): used outside any transaction. */
  pauses: EmailCodePauses;
  /** Queues one email in the transaction; it goes once it commits. Whether it was queued. */
  queueMail(mail: EmailChangeMailInput, now: Date): Promise<boolean>;
  /** Writes the new address; `verified` when a code proved it. Throws on a taken address. */
  setEmail(userId: string, email: string, verified: boolean, now: Date): Promise<void>;
  /** Ends every session of the account but `keep` (none when null). Returns how many ended. */
  endSessions(userId: string, keep: string | null): Promise<number>;
  /** Ends 194's open reset flows of the account and the codes sent to its old address. */
  endResetFlows(userId: string, oldEmail: string, now: Date): Promise<void>;
  /** Runs `work` in one READ COMMITTED transaction; emails go once it commits. */
  transaction<T>(work: (repo: EmailChangeRepository) => Promise<T>): Promise<T>;
}
