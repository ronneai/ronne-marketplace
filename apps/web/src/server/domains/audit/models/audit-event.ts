import {
  AuditMetadataTooLargeError,
  SecretInAuditMetadataError,
  UnknownAuditActionError,
} from "../exceptions/errors";

/** Every action the app records (spec 007's catalogue). Later features add theirs here. */
export const AUDIT_ACTIONS = [
  "instance.root_created",
  "instance.access_revoked",
  "instance.secret_rotated",
  "instance.backup_made",
  "instance.restored",
  "instance.auth_provider_created",
  "instance.auth_provider_updated",
  "instance.auth_provider_deleted",
  "instance.auth_provider_enabled",
  "instance.auth_provider_disabled",
  "instance.scim_enabled",
  "instance.scim_disabled",
  "instance.scim_token_created",
  "instance.scim_token_rotated",
  "instance.scim_token_revoked",
  "scim.request_refused",
  "instance.password_sign_in_changed",
  "user.password_reset",
  "user.password_change_requested",
  "auth.signed_in",
  "auth.sign_in_failed",
  "auth.signed_out",
  "user.password_changed",
  "user.password_set",
  "user.password_found_breached",
  "user.email_change_requested",
  "user.email_change_failed",
  "user.email_changed",
  "auth.two_factor_enabled",
  "auth.two_factor_disabled",
  "auth.backup_codes_regenerated",
  "auth.two_factor_failed",
  "auth.sso_signed_in",
  "auth.sso_failed",
  "auth.provider_linked",
  "auth.provider_unlinked",
  "auth.sign_up_requested",
  "auth.sign_up_code_failed",
  "auth.device_started",
  "auth.device_approved",
  "auth.device_denied",
  "auth.device_expired",
  "user.two_factor_reset",
  "user.created",
  "user.signed_up",
  "user.approved",
  "user.declined",
  "user.terms_accepted",
  "user.updated",
  "user.scim_adopted",
  "user.sso_linked",
  "user.role_changed",
  "user.disabled",
  "user.enabled",
  "user.erased",
  "user.data_exported",
  "access_token.created",
  "access_token.revoked",
  "access_token.shortened",
  "workspace.created",
  "workspace.updated",
  "workspace.renamed",
  "workspace.deleted",
  "workspace.member_added",
  "workspace.member_role_changed",
  "workspace.member_removed",
  "workspace.access_requested",
  "workspace.access_approved",
  "workspace.access_declined",
  "workspace.access_cancelled",
  "scope.created",
  "scope.updated",
  "scope.move_requested",
  "scope.moved",
  "scope.move_declined",
  "scope.move_cancelled",
  "item.move_requested",
  "item.moved",
  "item.move_declined",
  "item.move_cancelled",
  "submission.draft_created",
  "submission.draft_updated",
  "submission.submitted",
  "submission.resubmitted",
  "submission.withdrawn",
  "submission.restored",
  "submission.deleted",
  "submission.approved",
  "submission.changes_requested",
  "submission.rejected",
  "submission.override_approved",
  "submission.scan_override_approved",
  "submission.rebased",
  "version.published",
  "version.deprecated",
  "version.undeprecated",
  "version.yanked",
  "version.unyanked",
  "dist_tag.moved",
  "dist_tag.removed",
  "settings.usage_policy",
  "settings.usage_minimum",
  "settings.two_factor_policy",
  "settings.token_policy",
  "settings.retention",
  "settings.notice",
  "settings.update_check",
  "settings.languages",
  "settings.skill_scan",
  "settings.search",
  "settings.search_index_rebuilt",
  "settings.search_index_deleted",
  "settings.mail",
  "settings.sign_up_changed",
  "settings.account_rules_changed",
  "settings.password_reset_changed",
  "settings.breach_check_changed",
  "settings.imports_changed",
  "item.imported",
  "item.import_permission",
  "item.import_permission_withdrawn",
  "item.import_push_allowed",
  "auth.password_reset_requested",
  "auth.password_reset_code_failed",
  "auth.password_reset_two_factor_failed",
  "user.password_reset_by_email",
  "scan.finding_dismissed",
  "scan.finding_restored",
  "pin.added",
  "pin.removed",
  "pin.reordered",
  "feedback.handled",
  "feedback.deleted",
  "mail.test_sent",
  "git_repository.created",
  "git_repository.updated",
  "git_repository.removed",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** The groups the audit page filters by: the part before the dot. */
export const AUDIT_ACTION_GROUPS = [
  "auth",
  "user",
  "access_token",
  "workspace",
  "scope",
  "item",
  "submission",
  "scan",
  "version",
  "dist_tag",
  "pin",
  "feedback",
  "settings",
  "mail",
  "git_repository",
  "instance",
  "scim",
] as const;
export type AuditActionGroup = (typeof AUDIT_ACTION_GROUPS)[number];

export const actionsInGroup = (group: AuditActionGroup): AuditAction[] => {
  return AUDIT_ACTIONS.filter((action) => action.startsWith(`${group}.`));
};

export type AuditTargetType =
  | "user"
  | "access_token"
  | "session"
  | "workspace"
  | "scope"
  | "submission"
  | "item"
  | "item_version"
  | "feedback"
  | "instance"
  | "none";

export type AuditMetadataValue =
  | string
  | number
  | boolean
  | null
  | AuditMetadataValue[]
  | { [key: string]: AuditMetadataValue };
export type AuditMetadata = { [key: string]: AuditMetadataValue };

/** What a service records. `actorId` is null for the system or the command line. */
export type NewAuditEvent = {
  actorId: string | null;
  action: AuditAction;
  target: { type: AuditTargetType; id?: string | null };
  metadata?: AuditMetadata;
  ipAddress?: string | null;
  /**
   * The workspace the event is about (166): set by the service, the only one that knows it, for
   * every action `inWorkspace` marks; null when there's none to name. No foreign key: the event
   * outlives the workspace.
   */
  workspaceId?: string | null;
};

/**
 * The actions about something in a workspace (166): a workspace itself, its members and requests,
 * its scopes and items (moves too: the target workspace), submissions, versions, dist-tags and scan
 * findings. A pin is one when it's on a workspace's shelf (not root's Start here).
 */
const IN_WORKSPACE_PREFIXES = [
  "workspace.",
  "scope.",
  "item.",
  "submission.",
  "version.",
  "dist_tag.",
  "scan.",
] as const;

export const inWorkspace = (event: Pick<NewAuditEvent, "action" | "target">): boolean =>
  IN_WORKSPACE_PREFIXES.some((prefix) => event.action.startsWith(prefix)) ||
  (event.action.startsWith("pin.") && event.target.type === "workspace");

/** What an event says happened (166): most are things done; some are attempts refused. */
export type AuditOutcome = "success" | "failed" | "denied";

/**
 * The actions that record an attempt that didn't go through (166): a sign-in, a second step, a
 * company sign-in or a device sign-in that failed, and a SCIM request refused. Every other action
 * is a `success`.
 */
const OUTCOMES: Partial<Record<AuditAction, Exclude<AuditOutcome, "success">>> = {
  "auth.sign_in_failed": "failed",
  "auth.two_factor_failed": "failed",
  "auth.sso_failed": "failed",
  "auth.sign_up_code_failed": "failed",
  "auth.device_denied": "failed",
  "auth.device_expired": "failed",
  "scim.request_refused": "denied",
};

export const outcomeOf = (action: AuditAction): AuditOutcome => OUTCOMES[action] ?? "success";

/** The most of a user agent an event keeps (166), in characters. */
export const USER_AGENT_MAX = 256;

/**
 * A client's `User-Agent` as the audit log keeps it (166): control, format and separator
 * characters out (a line break, a bidirectional mark, U+2028), surrounding space trimmed, cut to 256 characters without
 * splitting one; null when nothing is left.
 */
export const cleanUserAgent = (value: string | null | undefined): string | null => {
  if (typeof value !== "string") return null;
  const cleaned = [...value.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, "").trim()]
    .slice(0, USER_AGENT_MAX)
    .join("")
    .trim();
  return cleaned === "" ? null : cleaned;
};

/** A stored event, as the audit page reads it. */
export type AuditEvent = {
  id: string;
  actorId: string | null;
  /** The actor's email, when the user still exists. */
  actorEmail: string | null;
  /** The actor's name now (166): an erased person's pseudonym; null without an actor or a row. */
  actorName: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  /** A user target's email, when the user still exists, so the log can say who (060). */
  targetEmail: string | null;
  /** A user target's name now (166), as `actorName`. */
  targetName: string | null;
  metadata: AuditMetadata;
  ipAddress: string | null;
  createdAt: Date;
  /** The request it came from, as its log lines have it (166); null outside a request. */
  requestId: string | null;
  /** Where it came from (166); null on events from before 166. */
  via: AuditChannel | null;
  /** The client, cut and cleaned (166). */
  userAgent: string | null;
  /** The workspace it's about (166). */
  workspaceId: string | null;
  outcome: AuditOutcome;
};

export const AUDIT_CHANNELS = ["web", "api", "scim", "cli", "system"] as const;
export type AuditChannel = (typeof AUDIT_CHANNELS)[number];
export const isChannel = (value: unknown): value is AuditChannel =>
  (AUDIT_CHANNELS as readonly unknown[]).includes(value);
export const isOutcome = (value: unknown): value is AuditOutcome =>
  value === "success" || value === "failed" || value === "denied";

/**
 * 32 KB of JSON (4 KB until 163): room for a review message's 5,000 characters, the longest one a
 * person writes into an event, even when every character is escaped (`\u0001`, six bytes). MySQL's
 * `text`, which holds the column, stops at 64 KB.
 */
export const AUDIT_METADATA_MAX_BYTES = 32 * 1024;

/** Words that mark a key as a secret, wherever they appear in it. */
const SECRET_WORDS = new Set(["password", "passwd", "secret", "hash", "salt", "cookie"]);
/** Words that mark a key as a secret only as its last word: `token` is, `tokensRevoked` isn't. */
const SECRET_LAST_WORDS = new Set(["token", "key", "credential", "credentials"]);

/** Splits camelCase, snake_case and kebab-case keys into lowercase words. */
const words = (key: string): string[] => {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_\-.]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
};

export const isSecretKey = (key: string): boolean => {
  const parts = words(key);
  return parts.some((w) => SECRET_WORDS.has(w)) || SECRET_LAST_WORDS.has(parts.at(-1) ?? "");
};

const checkKeys = (value: AuditMetadataValue): void => {
  if (Array.isArray(value)) {
    for (const item of value) checkKeys(item);
  } else if (value !== null && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      if (isSecretKey(key)) throw new SecretInAuditMetadataError(key);
      checkKeys(nested);
    }
  }
};

/**
 * Checks an event before it's stored: a known action, no secret-looking keys at any depth, and at
 * most 32 KB of metadata. Returns the metadata as JSON text.
 */
export const validateAuditEvent = (event: NewAuditEvent): string => {
  if (!(AUDIT_ACTIONS as readonly string[]).includes(event.action))
    throw new UnknownAuditActionError(event.action);
  const metadata = event.metadata ?? {};
  checkKeys(metadata);
  const json = JSON.stringify(metadata);
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes > AUDIT_METADATA_MAX_BYTES)
    throw new AuditMetadataTooLargeError(bytes, AUDIT_METADATA_MAX_BYTES);
  return json;
};
