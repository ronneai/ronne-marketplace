import type { ColumnType, Generated } from "kysely";

/**
 * Timestamps are Dates in MySQL and PostgreSQL and ISO text in SQLite. Write them with toDbDate()
 * and read them with fromDbDate() (dates.ts).
 */
export type Timestamp = ColumnType<Date | string, Date | string, Date | string>;

/** A boolean column: boolean in PostgreSQL, 0/1 in MySQL and SQLite. */
type DbBoolean = ColumnType<boolean | number, boolean | number, boolean | number>;
/** A boolean with a default, so optional on insert (not `Generated<DbBoolean>`: it nests). */
type GeneratedDbBoolean = ColumnType<
  boolean | number,
  boolean | number | undefined,
  boolean | number
>;

/** Better Auth's user table, plus role and disabled_at (migration 0001_identity). */
export interface UserTable {
  id: string;
  name: string;
  email: string;
  email_verified: DbBoolean;
  image: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  role: Generated<"root" | "user">;
  disabled_at: Timestamp | null;
  /** Better Auth's two-factor flag (migration 0025_two_factor, feature 105). */
  two_factor_enabled: GeneratedDbBoolean;
  /** When root erased the account (migration 0030_erased_at, feature 103); never cleared. */
  erased_at: Timestamp | null;
  /** The language the person chose, `en`, `pt` or `fr` (migration 0032_user_locale, feature 129); null is automatic. */
  locale: string | null;
  /** When the person must replace the password root chose (migration 0036_password_change_required, feature 128); null asks nothing. */
  password_change_required_at: Timestamp | null;
  /** Why the hold asks (migration 0055_password_checks, feature 196): `root` or `breached`; null on holds made before. */
  password_change_reason: string | null;
  /** Since when a self-registered account waits for a root's approval (migration 0046, feature 190); null when it doesn't. */
  approval_pending_at: Timestamp | null;
  /** When the person created the account themselves (migration 0046, feature 190); null for every other account. */
  signed_up_at: Timestamp | null;
  /** The way the account was made (migration 0047, feature 191): `setup`, `root`, `sign_up`, `scim`, `provider:<id>` or `unknown`; null reads as `unknown`. */
  created_via: string | null;
}

export interface SessionTable {
  id: string;
  expires_at: Timestamp;
  token: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  ip_address: string | null;
  user_agent: string | null;
  user_id: string;
}

export interface AccountTable {
  id: string;
  account_id: string;
  provider_id: string;
  user_id: string;
  access_token: string | null;
  refresh_token: string | null;
  id_token: string | null;
  access_token_expires_at: Timestamp | null;
  refresh_token_expires_at: Timestamp | null;
  scope: string | null;
  password: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/**
 * Better Auth's two-factor row (migration 0025_two_factor, feature 105): the TOTP secret and the
 * backup codes, encrypted with a key from AUTH_SECRET; never read outside the identity domain.
 */
export interface TwoFactorTable {
  id: string;
  user_id: string;
  secret: string;
  backup_codes: string;
  verified: GeneratedDbBoolean;
  failed_verification_count: Generated<number>;
  lock_expires_at: Timestamp | null;
}

export interface VerificationTable {
  id: string;
  identifier: string;
  value: string;
  expires_at: Timestamp;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** Personal access tokens for rmk and the MCP server. Only the sha256 hash is stored. */
export interface AccessTokenTable {
  id: string;
  user_id: string;
  name: string;
  token_hash: string;
  /** `rmk_` + 8 characters, to tell tokens apart (migration 0003). Null for older tokens. */
  token_prefix: string | null;
  last_used_at: Timestamp | null;
  expires_at: Timestamp | null;
  revoked_at: Timestamp | null;
  created_at: Timestamp;
  /** `web`, `cli` or `device` (migration 0027). Null for older tokens. */
  created_via: string | null;
}

/**
 * The device flow's grants (migration 0027, feature 107): one code `rmk login --web` asked for.
 * Only the device code's hash is stored.
 */
export interface DeviceGrantTable {
  id: string;
  device_code_hash: string;
  user_code: string;
  client_id: string;
  name: string;
  /** `pending`, `approved`, `denied`, `spent` or `expired`. */
  status: string;
  user_id: string | null;
  requester_ip: string | null;
  approver_ip: string | null;
  interval_seconds: number;
  last_polled_at: Timestamp | null;
  decided_at: Timestamp | null;
  created_at: Timestamp;
  expires_at: Timestamp;
}

/**
 * The audit log (migration 0002_audit_log). Insert-only: metadata is JSON text, never secrets.
 * `actor_id` is null for the system or the command line.
 */
export interface AuditLogTable {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: string;
  ip_address: string | null;
  created_at: Timestamp;
  /** The request's ID, as its log lines have it (166); null outside a request and on older rows. */
  request_id: string | null;
  /** `web`, `api`, `scim`, `cli` or `system` (166); null on older rows. */
  via: string | null;
  /** The client's user agent, cut to 256 (166); personal data, cleared with `ip_address`. */
  user_agent: string | null;
  /** The workspace the event is about (166); no foreign key: an event outlives its workspace. */
  workspace_id: string | null;
  /** `success`, `failed` or `denied` (166), `success` by default and on older rows. */
  outcome: Generated<string>;
}

/**
 * Workspaces (migration 0019_workspaces, feature 090): the level above scopes. `global` is created by
 * the migration, with a fixed id, and is the only row with `is_global`.
 */
export interface WorkspaceTable {
  id: string;
  name: string;
  description: string;
  visibility: "public" | "private";
  is_global: DbBoolean;
  /** The user a personal workspace belongs to (114); null for `global` and shared ones. */
  owner_id: string | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/**
 * A user's role in a workspace (migration 0020_workspace_members, feature 091). Every user who
 * isn't root has a `global` row; a root's rows are ignored for permissions.
 */
export interface WorkspaceMemberTable {
  workspace_id: string;
  user_id: string;
  role: "admin" | "moderator" | "user";
  added_by: string | null;
  /** Null when set by hand; the identity provider's id when a group mapping gave it (106). */
  source: ColumnType<string | null, string | null | undefined, string | null>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/**
 * An identity provider root set up (migration 0026_identity_providers, feature 106). `config` is
 * the type's JSON without the client secret, which is `secret_enc` (encrypted); `domains` a JSON
 * array of the email domains the provider signs in (created on first sign-in, or linked by email).
 */
export interface IdentityProviderTable {
  id: string;
  type: string;
  preset: string;
  name: string;
  enabled: GeneratedDbBoolean;
  config: string;
  secret_enc: string | null;
  domains: string;
  link_by_email: GeneratedDbBoolean;
  /** Whether a first sign-in creates an account (migration 0047, feature 191); null (never written) reads as 106's rule: while `domains` isn't empty. */
  creates_accounts: ColumnType<
    boolean | number | null,
    boolean | number | null,
    boolean | number | null
  >;
  /** Whether it creates them for any domain, `domains` then unused for creating (0047, 191). */
  any_domain: GeneratedDbBoolean;
  /** Whether a new account waits for a root's approval (0047, 191). */
  needs_approval: GeneratedDbBoolean;
  groups_claim: string | null;
  tested_at: Timestamp | null;
  tested_by: string | null;
  last_signed_in_at: Timestamp | null;
  failures: Generated<number>;
  last_failure_at: Timestamp | null;
  last_failure_reason: string | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  /** When root turned SCIM on for it (0028, 108); null while it's off. */
  scim_enabled_at: ColumnType<
    Date | string | null,
    Date | string | null | undefined,
    Date | string | null
  >;
}

/** A group in a provider's claim that gives a role in a workspace (0026, 106). */
export interface ProviderGroupMappingTable {
  id: string;
  provider_id: string;
  group_name: string;
  /** Null once the workspace is deleted: the panel warns about it. */
  workspace_id: string | null;
  role: "admin" | "moderator" | "user";
  created_at: Timestamp;
}

/**
 * A provider's SCIM bearer token (migration 0028_scim, feature 108): only its SHA-256 hash. The
 * current one has no `expires_at`; a rotation gives the one before 24 hours.
 */
export interface ScimTokenTable {
  id: string;
  provider_id: string;
  token_hash: string;
  created_by: string | null;
  created_at: Timestamp;
  expires_at: Timestamp | null;
  revoked_at: Timestamp | null;
  last_used_at: Timestamp | null;
}

/** A provider's SCIM user linked to a Ronne account (0028, 108), with what it last sent. `id` is the SCIM id. */
export interface ScimUserTable {
  id: string;
  provider_id: string;
  user_id: string;
  external_id: string | null;
  /** The email, lowercased; null on a tombstone. */
  user_name: string | null;
  given_name: string | null;
  family_name: string | null;
  display_name: string | null;
  active: DbBoolean;
  created_at: Timestamp;
  updated_at: Timestamp;
  /** Set by a deprovisioning DELETE: a tombstone the provider can no longer see. */
  deleted_at: Timestamp | null;
}

/** A provider's SCIM group (0028, 108); its mappings (106) give its members workspace roles. */
export interface ScimGroupTable {
  id: string;
  provider_id: string;
  display_name: string;
  external_id: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** Who is in a SCIM group (0028, 108). */
export interface ScimGroupMemberTable {
  group_id: string;
  user_id: string;
  created_at: Timestamp;
}

/**
 * A request to join a workspace (migration 0021_workspace_access_requests, feature 094). At most
 * one `open` request per user and workspace, checked by the service. `workspace_id` is null for a
 * name no workspace has (yet).
 */
export interface WorkspaceAccessRequestTable {
  id: string;
  workspace_id: string | null;
  workspace_name: string;
  user_id: string;
  message: string | null;
  status: "open" | "approved" | "declined" | "cancelled";
  decided_by: string | null;
  /** Why it was declined, shown to the requester. */
  reason: string | null;
  created_at: Timestamp;
  decided_at: Timestamp | null;
}

/**
 * Moving a scope to another workspace (migration 0024_scope_moves, feature 115): open until
 * answered or cancelled; a move made at once is recorded approved. `new_name` is the scope's name
 * in the target.
 */
export interface ScopeMoveTable {
  id: string;
  scope_id: string;
  /** Null once the source workspace is deleted (only after its last scope left). */
  from_workspace_id: string | null;
  to_workspace_id: string;
  requested_by: string;
  new_name: string;
  message: string | null;
  status: "open" | "approved" | "declined" | "cancelled";
  decided_by: string | null;
  /** Why it was declined (shown to the asker), or why it was cancelled (`asker_lost_role`). */
  reason: string | null;
  created_at: Timestamp;
  decided_at: Timestamp | null;
}

/**
 * Scopes (migration 0004_scopes). `name` is stored without the `@`. Every scope belongs to one
 * workspace (0019_workspaces); an item's workspace is its scope's. Names are unique per workspace
 * (0022_workspace_in_names, feature 118), not across the instance.
 */
export interface ScopeTable {
  id: string;
  name: string;
  description: string;
  created_by: string | null;
  created_at: Timestamp;
  workspace_id: string;
}

/**
 * Drafts and submissions of items (migration 0005_submissions, feature 012). The manifest isn't a
 * column: it's the `ronne.yaml` row in submission_files.
 */
export interface SubmissionTable {
  id: string;
  author_id: string;
  scope_id: string;
  /** The item's name without the scope. */
  name: string;
  type: string;
  /** Null for a new item; 017 fills it for change proposals. */
  item_id: string | null;
  base_version_id: string | null;
  /** JSON: a proposal's open rebase conflicts, as paths (migration 0010, feature 017). */
  rebase_conflicts: string | null;
  status: string;
  created_at: Timestamp;
  updated_at: Timestamp;
  submitted_at: Timestamp | null;
}

/** A submission's files. `content` is UTF-8 text, or base64 when `encoding` is `base64`. */
export interface SubmissionFileTable {
  submission_id: string;
  path: string;
  encoding: "utf8" | "base64";
  content: string;
  /** Bytes of the file itself, not of its base64. */
  size: number;
  executable: DbBoolean;
  updated_at: Timestamp;
}

/** A snapshot of a submission's files, made on every submit and resubmit (migration 0006, 014). */
export interface SubmissionRevisionTable {
  id: string;
  submission_id: string;
  /** 1 for the first submit, then one more for each resubmit. */
  number: number;
  created_by: string;
  created_at: Timestamp;
}

/** A revision's files: the same shape as submission_files, without `updated_at`. */
export interface SubmissionRevisionFileTable {
  revision_id: string;
  path: string;
  encoding: "utf8" | "base64";
  content: string;
  size: number;
  executable: DbBoolean;
}

/** The review conversation: comments, decisions, submits and withdrawals (migration 0006, 014). */
export interface ReviewEventTable {
  id: string;
  submission_id: string;
  actor_id: string;
  kind: string;
  body: string | null;
  /** The revision the event is about, when there is one. */
  revision: number | null;
  created_at: Timestamp;
}

/** A published item (migration 0007_items, feature 015): created by its first release. */
export interface ItemTable {
  id: string;
  scope_id: string;
  name: string;
  type: string;
  description: string;
  /** The first author; informational (MVP §15). */
  owner_id: string | null;
  created_at: Timestamp;
  /** Artifact downloads, counted by the tarball endpoint (migration 0009, features 018 and 019). */
  download_count: Generated<number>;
  /** The version the catalogue shows: `latest`'s, else the newest (0009). */
  listed_version_id: string | null;
  /** Whether any version isn't yanked (0009). */
  installable: Generated<boolean | number>;
  /** When the newest version was released (0009). */
  last_published_at: Timestamp | null;
}

/** An immutable published version. `manifest` and `files` are JSON text. */
export interface ItemVersionTable {
  id: string;
  item_id: string;
  version: string;
  manifest: string;
  readme: string | null;
  /** JSON: `[{ path, size, executable }]`. */
  files: string;
  notes: string | null;
  artifact_path: string;
  sha256: string;
  size: number;
  published_by: string;
  published_at: Timestamp;
  deprecated_message: string | null;
  yanked_at: Timestamp | null;
  /** Why it was yanked (migration 0008, feature 016). */
  yank_reason: string | null;
  /** The submission it was released from. */
  submission_id: string | null;
  /** From the manifest, for search (migration 0009, feature 018). */
  description: Generated<string>;
  /** The manifest's keywords, space-separated, for search (0009). */
  keywords: Generated<string>;
  /** JSON: the version's risk flags (014), computed at release (0009). */
  risk_flags: string | null;
  /** The AI tools its manifest turns off, as ` id id `, for the `?tool=` filter (0011, 026). */
  disabled_targets: Generated<string>;
  /** False when released from a personal workspace without review (114, decision 3). */
  reviewed: ColumnType<boolean | number, boolean | number | undefined, boolean | number>;
  /**
   * Who approved moving it out of a personal workspace (115), which made a not-reviewed version
   * reviewed. Null otherwise.
   */
  reviewed_by: ColumnType<string | null, string | null | undefined, string | null>;
}

/** A movable pointer to a version, such as `latest` (MVP §3.4). */
export interface DistTagTable {
  item_id: string;
  tag: string;
  version_id: string;
}

/** A version's dependencies, from its manifest. */
export interface VersionDependencyTable {
  version_id: string;
  depends_on_item_id: string;
  range: string;
}

/** Daily usage totals reported by `rmk` (migration 0012, feature 046). Nothing per person or project. */
export interface UsageDailyTable {
  item_id: string;
  /** The UTC day, `YYYY-MM-DD`. */
  day: string;
  version: string;
  tool: string;
  /** `install`, `remove` or `run`. */
  event: string;
  /** A run's trigger; "" for installs and removals. */
  run_trigger: string;
  /** A run's outcome; "" for installs and removals. */
  outcome: string;
  count: number;
}

/** A setting root changes in the app (migration 0013); no row means the setting's default. */
export interface InstanceSettingTable {
  key: string;
  value: string;
  updated_by: string | null;
  updated_at: Timestamp;
}

/** One row (id 1): raised with every change that can change a plugin feed (079). */
export interface CatalogueRevisionTable {
  id: number;
  /** A random id for this database, so a cache can tell two databases' revisions apart. */
  instance: string;
  revision: number;
}

/** What each tool's marketplace measured when it was last built (079). */
export interface PluginFeedTable {
  tool: string;
  size_bytes: number;
  plugins: number;
  build_ms: number;
  revision: number;
  built_at: Timestamp;
  /** The revision the last warning was logged for, so it's logged once. */
  warned_revision: number | null;
}

/** A sign-up until its code is right (migration 0046, 190); nothing is in `user` before that. */
export interface PendingSignUpTable {
  id: string;
  email: string;
  name: string;
  /** Null for an address that already has an account: the same answer, and no code that works. */
  password_hash: string | null;
  locale: string;
  terms_version: string | null;
  terms_accepted_at: Timestamp | null;
  created_at: Timestamp;
  expires_at: Timestamp;
}

/** A one-time code by email (migration 0046, 190; 194 and 197 too): only HMACs are kept. */
export interface EmailCodeTable {
  id: string;
  /** `sign_up`, `password_reset` or `email_change`. */
  purpose: string;
  /** The pending sign-up or the user the code is for. */
  subject_id: string;
  email_hmac: string;
  code_hmac: string;
  attempts: Generated<number>;
  created_at: Timestamp;
  expires_at: Timestamp;
  consumed_at: Timestamp | null;
}

/**
 * The wrong codes typed for one address at sign-up and email change (migration 0057, feature 209):
 * `id` is the address's HMAC (`emailHmac`), `wrong_times` a JSON array of ISO times.
 */
export interface EmailCodePauseTable {
  id: string;
  wrong_times: string;
  expires_at: Timestamp;
}

/** When Have I Been Pwned last cleared an account's password (migration 0055_password_checks, feature 196). */
export interface PasswordCheckTable {
  user_id: string;
  checked_at: Timestamp;
}

/**
 * An account's one open email change (migration 0056_email_changes, feature 197). Its code is in
 * `email_codes` (purpose `email_change`, subject the change's id).
 */
export interface EmailChangeTable {
  id: string;
  user_id: string;
  new_email: string;
  created_at: Timestamp;
  expires_at: Timestamp;
}

/**
 * A forgotten-password reset in progress (migration 0048, 194): one per request, even for an
 * address that gets no code. Only a keyed HMAC of the browser's cookie is kept; no address, no IP.
 */
export interface PasswordResetFlowTable {
  id: string;
  token_hash: string;
  /** Null for an address that gets no code. */
  user_id: string | null;
  /** `code`, `two_factor` or `new_password`. */
  step: string;
  expires_at: Timestamp;
  /** When the two-factor step was passed; null when it wasn't (two-factor off, or not yet). */
  two_factor_at: Timestamp | null;
  created_at: Timestamp;
}

/** A proof-of-work answer already taken (migration 0046, 190), kept until it would expire. */
export interface ChallengeUsedTable {
  challenge_hmac: string;
  expires_at: Timestamp;
}

/** One acceptance of the terms (migration 0046, 190): never updated. */
export interface TermsAcceptanceTable {
  id: string;
  user_id: string;
  version: string;
  accepted_at: Timestamp;
}

/** A queued, sent or failed email (migration 0045, 189). The body is sealed, and gone once done. */
export interface MailOutboxTable {
  id: string;
  template: string;
  locale: string;
  /** HMAC-SHA256 of the lowercased address (`mail/models/outbox.ts`): never the address. */
  recipient_hmac: string;
  user_id: string | null;
  /** The address, subject and bodies, sealed; null once the message is sent, failed or dropped. */
  body_enc: string | null;
  /** `queued`, `sending`, `sent`, `failed` or `dropped`. */
  status: string;
  attempts: number;
  next_attempt_at: Timestamp;
  /** While `sending`: until when the claim holds, and whose it is. */
  claim_expires_at: Timestamp | null;
  claim_id: string | null;
  /** A code's email is dropped past this, never sent late. */
  expires_at: Timestamp | null;
  /** The reason category of the last error. */
  last_error: string | null;
  created_at: Timestamp;
  sent_at: Timestamp | null;
}

/** A rate limit's counter (migration 0044, 109): one limit and key, as a keyed hash. */
export interface RateLimitTable {
  /** HMAC-SHA256 of the limit's name and the key, hex (`rate-limit/key-hash.ts`). */
  key_hash: string;
  window_started_at: Timestamp;
  /** Attempts counted in the window. */
  hits: number;
  /** When the window ends: then the next attempt starts a new one, and the purge may delete it. */
  expires_at: Timestamp;
}

/** A scheduled job's row (102): its lease while a run holds it, and its last run. */
export interface JobTable {
  name: string;
  lease_holder: string | null;
  lease_ends_at: Timestamp | null;
  last_run_at: Timestamp | null;
  last_result: string | null;
}

/**
 * An item's old full name (migration 0022_workspace_in_names, feature 118): one it answered to before
 * a move or a rename, canonical (`@scope/name` in `global`). Reserved: no other item takes it.
 */
/**
 * An erasure whose audit log rewrite isn't done (migration 0031, feature 103): the old address the
 * rewrite looks for and the counts the `user.erased` event will record. Deleted when it's done.
 */
export interface UserErasureTable {
  user_id: string;
  email: string;
  /** JSON: the erasure's counts so far. */
  counts: string;
  /** Rows of the audit log rewritten so far, by every attempt. */
  events_rewritten: Generated<number>;
  actor_id: string | null;
  started_at: Timestamp;
}

/**
 * The Getting started checklist's state (migration 0034, feature 126): one row per person, theirs
 * alone. A null column is "not yet"; no row at all is every column null.
 */
export interface UserOnboardingTable {
  user_id: string;
  hidden_at: Timestamp | null;
  install_confirmed_at: Timestamp | null;
  completed_seen_at: Timestamp | null;
  updated_at: Timestamp;
}

/**
 * Feedback from a signed-in person to the instance's administrators (migration 0035, feature 127).
 * `message` is plain text; `page` is the path they were on, never a query; `version` is the app's.
 */
export interface FeedbackTable {
  id: string;
  user_id: string;
  /** `problem`, `idea`, `question` or `praise`. */
  kind: string;
  message: string;
  page: string | null;
  version: string;
  /** `new` or `handled`. */
  status: Generated<string>;
  handled_by: string | null;
  handled_at: Timestamp | null;
  created_at: Timestamp;
}

/**
 * One notification for one person (migration 0041, feature 139). `kind` and `params` (JSON text,
 * at most 2 KiB) say what happened; the sentence is a message in the reader's language. `read_at`
 * null is unread.
 */
export interface NotificationTable {
  id: string;
  user_id: string;
  kind: string;
  actor_id: string | null;
  subject_type: string;
  subject_id: string;
  params: string;
  created_at: Timestamp;
  read_at: Timestamp | null;
  /** JSON list of the workspace ids the subject lived in when written (migration 0042). */
  workspace_ids: string | null;
}

/** A person's favorite item (migration 0033, feature 125). Theirs alone. */
export interface ItemFavoriteTable {
  user_id: string;
  item_id: string;
  created_at: Timestamp;
}

/**
 * An item on a shelf (0033, 125): `workspace_id` null is the instance's "Start here" shelf. `shelf`
 * is that shelf as a key (the workspace's id, or `instance`), since a unique key can't hold a null.
 */
export interface ItemPinTable {
  id: string;
  workspace_id: string | null;
  shelf: string;
  item_id: string;
  /** 1, 2, 3… on a shelf; the repository keeps it dense. */
  position: number;
  created_by: string | null;
  created_at: Timestamp;
}

export interface ItemAliasTable {
  name: string;
  item_id: string;
  /** Why it's an old name: `migration`, `move` or `rename`. */
  reason: string;
  created_at: Timestamp;
}

/**
 * Moving an item to another scope of its workspace (migration 0037_item_moves, feature 134): open
 * until answered or cancelled; a move made at once is recorded approved.
 */
export interface ItemMoveTable {
  id: string;
  item_id: string;
  /** Null once the source scope is deleted (only after the item left it). */
  from_scope_id: string | null;
  to_scope_id: string;
  requested_by: string;
  message: string | null;
  status: "open" | "approved" | "declined" | "cancelled";
  decided_by: string | null;
  /** Why it was declined (shown to the asker), or why it was cancelled (`asker_lost_role`, `target_moved`). */
  reason: string | null;
  created_at: Timestamp;
  decided_at: Timestamp | null;
}

/** Every name change of an item, for its History tab (migration 0037_item_moves, feature 134). */
export interface ItemNameHistoryTable {
  id: string;
  item_id: string;
  old_name: string;
  new_name: string;
  reason: "move_item" | "move_scope" | "rename_workspace" | "migration";
  requested_by: string | null;
  decided_by: string | null;
  /** The `item_moves` or `scope_moves` row behind it, when there is one. */
  source_id: string | null;
  created_at: Timestamp;
}

/**
 * The security scan of a submission revision (migration 0038_content_scans, feature 135). The
 * result columns are null until it's done; `error` is set when it failed.
 */
export interface ContentScanTable {
  id: string;
  revision_id: string;
  scanner: "skillspector";
  scanner_version: string | null;
  status: "queued" | "running" | "done" | "failed";
  /** Times the job has started it: a stuck `running` scan is queued again once. */
  attempts: Generated<number>;
  score: number | null;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | null;
  recommendation: "SAFE" | "CAUTION" | "DO_NOT_INSTALL" | null;
  /** False when the scanner analysed only part of the files. */
  complete: DbBoolean | null;
  /** What ran: `semantic` only when the LLM analysis was asked for and ran (null until done). */
  analysis: "static" | "semantic" | null;
  /** `unavailable` when semantic analysis was asked for and the LLM didn't run. */
  llm_note: "unavailable" | null;
  /** The provider and model the operator set, for a semantic scan. */
  llm_provider: string | null;
  llm_model: string | null;
  /** JSON: `SkillScanFinding[]` from `@ronneai/core`. */
  findings: string | null;
  findings_omitted: Generated<number>;
  /** A short reason Ronne writes (`timeout`, `exit 2`, `invalid report`), never the scanner's output. */
  error: string | null;
  queued_at: Timestamp;
  started_at: Timestamp | null;
  finished_at: Timestamp | null;
}

/**
 * A finding a reviewer marked a false positive (migration 0039_scan_dismissals, feature 137): its
 * position in the scan's kept findings, once per scan.
 */
export interface ScanDismissalTable {
  id: string;
  scan_id: string;
  finding: number;
  user_id: string;
  /** Plain text, 1 to 500 characters. */
  reason: string;
  /** A false positive (the finding is wrong), or an accepted risk (real, known and fine), 0040. */
  kind: Generated<"false_positive" | "accepted">;
  created_at: Timestamp;
}

/** Kysely table types for the whole app. Each migration that adds a table adds its interface here. */
/**
 * A git repository root linked (migration 0049, 152): for 153's pushes and 154's imports. `url` as
 * checked; `token_enc` sealed to the row's id and the URL's origin, never returned to a page.
 */
export interface GitRepositoryTable {
  id: string;
  name: string;
  url: string;
  host_kind: string;
  branch: string;
  use: string;
  username: string | null;
  token_enc: string | null;
  visibility: Generated<string>;
  visibility_read_at: Timestamp | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/**
 * Where an imported draft came from (migration 0050_item_imports, feature 154): its source, commit
 * and licence, and root's permission note for an item without a licence on the list.
 */
export interface ItemImportTable {
  id: string;
  submission_id: string;
  version_id: string | null;
  source_url: string;
  source_path: string;
  ref: string | null;
  source_commit: string;
  /** The sha256 of the item's own files at that commit (migration 0052, feature 201); null before it. */
  source_fingerprint: string | null;
  license: string | null;
  license_sha256: string | null;
  /** JSON: the lines the licence match set aside (decision 8). */
  license_set_aside: string | null;
  imported_by: string | null;
  imported_at: Timestamp;
  permission_from: string | null;
  permission_how: string | null;
  permission_text: string | null;
  permission_url: string | null;
  permission_file_key: string | null;
  permission_by: string | null;
  permission_at: Timestamp | null;
  permission_withdrawn_at: Timestamp | null;
  push_allowed_at: Timestamp | null;
}

/**
 * The last listing of an import source (migration 0051_import_source_listings, feature 201): what a
 * `read` git repository held when it was last read, and the last read that failed.
 */
export interface ImportSourceListingTable {
  repository_id: string;
  source_commit: string | null;
  read_at: Timestamp | null;
  read_by: string | null;
  /** JSON: the items read, each with its licence as found (never whether it can be imported). */
  items: string | null;
  last_error: string | null;
  last_error_at: Timestamp | null;
}

/**
 * The text of a version's files for search (migration 0053_search_texts, feature 144): written at
 * publish, backfilled for older versions.
 */
export interface SearchTextTable {
  version_id: string;
  /** JSON: `{ path, text }` for each file kept, in path order, `ronne.yaml` and the body file first. */
  files: string;
  files_indexed: number;
  files_skipped: number;
  /** A file was cut at the cap. */
  truncated: DbBoolean;
  created_at: Timestamp;
}

/**
 * The shared search index's state (migration 0054_search_state, feature 205): one row, `id` = 1;
 * who updates an external index now (`holder`, until `lease_expires_at`) and what it holds.
 */
export interface SearchStateTable {
  id: number;
  /** `builtin`, `opensearch`, `elasticsearch` or `solr`: the engine `revision` was indexed into. */
  engine: string;
  index_name: string | null;
  /** The catalogue revision the external index holds; null before its first build. */
  revision: number | null;
  /** The process updating the external index, while `lease_expires_at` hasn't passed. */
  holder: string | null;
  lease_expires_at: Timestamp | null;
  /** The last failure's kind (never a response body) and when. */
  last_error_kind: string | null;
  last_error_at: Timestamp | null;
  updated_at: Timestamp;
}

export interface Database {
  user: UserTable;
  user_erasures: UserErasureTable;
  session: SessionTable;
  account: AccountTable;
  verification: VerificationTable;
  two_factor: TwoFactorTable;
  access_tokens: AccessTokenTable;
  device_grants: DeviceGrantTable;
  audit_log: AuditLogTable;
  jobs: JobTable;
  rate_limits: RateLimitTable;
  mail_outbox: MailOutboxTable;
  pending_sign_ups: PendingSignUpTable;
  email_codes: EmailCodeTable;
  email_code_pauses: EmailCodePauseTable;
  password_reset_flows: PasswordResetFlowTable;
  password_checks: PasswordCheckTable;
  email_changes: EmailChangeTable;
  git_repositories: GitRepositoryTable;
  item_imports: ItemImportTable;
  import_source_listings: ImportSourceListingTable;
  search_texts: SearchTextTable;
  search_state: SearchStateTable;
  challenges_used: ChallengeUsedTable;
  terms_acceptances: TermsAcceptanceTable;
  workspaces: WorkspaceTable;
  workspace_members: WorkspaceMemberTable;
  identity_providers: IdentityProviderTable;
  provider_group_mappings: ProviderGroupMappingTable;
  scim_tokens: ScimTokenTable;
  scim_users: ScimUserTable;
  scim_groups: ScimGroupTable;
  scim_group_members: ScimGroupMemberTable;
  workspace_access_requests: WorkspaceAccessRequestTable;
  scope_moves: ScopeMoveTable;
  scopes: ScopeTable;
  submissions: SubmissionTable;
  submission_files: SubmissionFileTable;
  submission_revisions: SubmissionRevisionTable;
  submission_revision_files: SubmissionRevisionFileTable;
  content_scans: ContentScanTable;
  scan_dismissals: ScanDismissalTable;
  review_events: ReviewEventTable;
  items: ItemTable;
  item_aliases: ItemAliasTable;
  item_moves: ItemMoveTable;
  item_name_history: ItemNameHistoryTable;
  item_favorites: ItemFavoriteTable;
  user_onboarding: UserOnboardingTable;
  feedback: FeedbackTable;
  notifications: NotificationTable;
  item_pins: ItemPinTable;
  item_versions: ItemVersionTable;
  dist_tags: DistTagTable;
  version_dependencies: VersionDependencyTable;
  usage_daily: UsageDailyTable;
  instance_settings: InstanceSettingTable;
  catalogue_revision: CatalogueRevisionTable;
  plugin_feeds: PluginFeedTable;
}
