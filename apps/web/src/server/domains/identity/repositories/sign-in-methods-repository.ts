import type { NewAuditEvent } from "../../audit/models/audit-event";
import type { MailNotice } from "../../mail/services/templates";

/** A provider linked to an account (192): one of Better Auth's account rows, with its provider's name. */
export type LinkedProvider = {
  providerId: string;
  name: string;
  preset: string;
  /** Whether root has the provider on: a provider that's off is no way in. */
  enabled: boolean;
  /** When the link's row was written (`created_at`). */
  linkedAt: Date;
};

/** A provider someone could link: on, with its name. */
export type LinkableProvider = { providerId: string; name: string; preset: string };

/** What Account › Sign-in methods (192) needs from storage. */
export interface SignInMethodsRepository {
  /** Whether the account has a password (its credential row has one). */
  hasPassword(userId: string): Promise<boolean>;
  /** The providers linked to the account, oldest first. */
  linkedProviders(userId: string): Promise<LinkedProvider[]>;
  /**
   * Links left by a deleted provider (192): neither the password nor an instance provider's. They count as a company's, since the provider could be added back.
   */
  orphanLinks(userId: string): Promise<number>;
  /** The providers that are on, by name. */
  enabledProviders(): Promise<LinkableProvider[]>;
  /** The user linked to this provider's subject, compared exactly; null when none. */
  findLinkedUser(providerId: string, subject: string): Promise<string | null>;
  linkAccount(userId: string, providerId: string, subject: string, now: Date): Promise<void>;
  /** Deletes the account's link to the provider. Returns whether there was one. */
  unlink(userId: string, providerId: string): Promise<boolean>;
  /**
   * Whether a SCIM-enabled provider manages the account (108): a live `scim_users` row of a provider
   * with SCIM on. The company then decides how it signs in (192).
   */
  scimManaged(userId: string): Promise<boolean>;
  /** Sets the account's password, holding its row as every password write does (200). */
  setPassword(userId: string, passwordHash: string, now: Date): Promise<void>;
  /** When the session started, or null when it's gone. */
  sessionStartedAt(sessionId: string): Promise<Date | null>;
  /** Every provider's name by id, on or off: the names the page may show. */
  providerNames(): Promise<Record<string, string>>;
  /**
   * Holds the provider's row until the transaction ends: the lock a sign-in through it takes, so a
   * link and a sign-in (or two links) never attach one subject twice.
   */
  lockProvider(providerId: string): Promise<void>;
  /** Holds the user's row until the transaction ends, so its links change one at a time. */
  lockUser(userId: string): Promise<void>;
  queueSecurityNotice(userId: string, kind: MailNotice, at: Date, provider?: string): Promise<void>;
  recordAudit(event: NewAuditEvent, now: Date): Promise<void>;
  /** Runs `work` in one READ COMMITTED transaction; notices go once it commits. */
  transaction<T>(work: (repo: SignInMethodsRepository) => Promise<T>): Promise<T>;
}
