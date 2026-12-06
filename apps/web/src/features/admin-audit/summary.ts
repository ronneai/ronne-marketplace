import { useTranslations } from "next-intl";
import type {
  AuditAction,
  AuditEvent,
  AuditMetadataValue,
} from "@/server/domains/audit/models/audit-event";
import { erasedName } from "@/server/domains/identity/models/user";

/**
 * One line in plain words for each audit event (feature 060), so the log reads as sentences rather
 * than ids and key-value pairs. Each action has one message (`admin.audit.sentences.actions`, in
 * the person's language, feature 132) with its names inside tags: `<name>` for a name (bold) and
 * `<code>` for a code (mono). The builders below only read what the event records (the metadata,
 * and a user target's email) into the message's values; the words, their order and their plurals
 * are the message's. Everything recorded is still in the details dialog.
 * A summary never throws: a missing key reads as nothing, and an unknown action falls back to its
 * name and target type.
 */
export type SummaryPart = string | { name: string } | { code: string };

/** What the sentences need of a translator: `useTranslations("admin.audit.sentences")` has both. */
export type Say = {
  markup: (key: string, values?: Record<string, unknown>) => string;
  has: (key: string) => boolean;
};

type Meta = AuditEvent["metadata"];
type Values = Record<string, string | number>;
type Build = (m: Meta, event: AuditEvent, h: Helpers) => Values;

const text = (value: AuditMetadataValue | undefined): string =>
  value === undefined || value === null
    ? ""
    : typeof value === "string"
      ? value
      : typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : JSON.stringify(value);

const num = (value: AuditMetadataValue | undefined): number =>
  typeof value === "number" ? value : Array.isArray(value) ? value.length : 0;

/** A flag for an ICU `select`: the message tells `true` from anything else. */
const flag = (value: boolean): string => String(value);

/** The steps that can refuse an email change (197), each with its own words. */
const EMAIL_CHANGE_FAILURES = [
  "wrong_password",
  "wrong_code",
  "used",
  "locked",
  "domain_blocked",
  "domain_not_allowed",
  "code_wrong",
  "code_expired",
  "code_used",
  "code_spent",
  "code_none",
  "taken",
];

/** The words the builders put into the values, in the person's language. */
const helpersOf = (say: Say) => {
  const part = (key: string, values?: Record<string, unknown>): string =>
    say.markup(`parts.${key}`, values);
  /** A recorded code that is a word of the table, never `__proto__` or `constructor`. */
  const known = (group: string, key: string): boolean =>
    key !== "" && !(key in Object.prototype) && say.has(`parts.${group}.${key}`);
  /** A recorded code in words, or the code itself when there are none for it. */
  const word = (group: string, key: string): string =>
    known(group, key) ? part(`${group}.${key}`) : key;
  const tryWord = (group: string, key: string): string | undefined =>
    known(group, key) ? part(`${group}.${key}`) : undefined;

  /** " (2 sessions ended, 1 token revoked)", or nothing when all are 0. */
  const ended = (m: Meta): string => {
    const list = [
      num(m.sessionsEnded) ? part("ended.sessions", { count: num(m.sessionsEnded) }) : "",
      num(m.tokensRevoked) ? part("ended.tokens", { count: num(m.tokensRevoked) }) : "",
      // Identity providers' SCIM tokens, with everyone's access (108).
      num(m.scimTokensRevoked) ? part("ended.scimTokens", { count: num(m.scimTokensRevoked) }) : "",
      // Their requests to join (094).
      num(m.requestsCancelled) ? part("ended.requests", { count: num(m.requestsCancelled) }) : "",
    ].filter(Boolean);
    return list.length ? ` (${list.join(", ")})` : "";
  };

  /** " from the command line", or nothing for the web. */
  const via = (m: Meta): string => {
    const how = known("via", text(m.via)) ? part(`via.${text(m.via)}`) : "";
    return how ? ` ${how}` : "";
  };

  /**
   * Who a user event is about (166): the target's name (an erased person's pseudonym), else their
   * email, else the one the event recorded.
   */
  const who = (m: Meta, event: AuditEvent): string =>
    event.targetName?.trim() || event.targetEmail || text(m.email) || part("fallback.user");
  const item = (m: Meta): string => text(m.name) || part("fallback.item");
  const itemVersion = (m: Meta): string =>
    m.version ? `${text(m.name)}@${text(m.version)}` : text(m.name) || part("fallback.version");
  const scope = (m: Meta): string => {
    const name = text(m.name);
    return name.startsWith("@") ? name : `@${name}`;
  };
  const workspace = (m: Meta): string => text(m.name) || part("fallback.workspace");
  /** A moved scope by its full name before the move (115). */
  const moving = (m: Meta): string => text(m.scope) || part("fallback.scope");
  const to = (m: Meta): string => text(m.to) || part("fallback.workspace");
  /** An item move's target scope (134). */
  const toScope = (m: Meta): string => text(m.to) || part("fallback.scope");
  const renamed = (m: Meta): Values => ({
    renamed: flag(Boolean(text(m.newName)) && text(m.newName) !== text(m.scope)),
    newName: text(m.newName),
  });
  const expiry = (m: Meta): string => {
    const at = text(m.expiresAt);
    return at ? part("expires", { date: at.slice(0, 10) }) : part("noExpiry");
  };
  /** The shelf a pin is on (125): a workspace's, or the instance's "Start here". */
  const shelf = (m: Meta): Values => ({
    shelf: text(m.workspace) ? "workspace" : "instance",
    workspace: text(m.workspace),
  });
  /** A membership a provider's group mapping changed: at sign-in (106) or through SCIM (108). */
  const bySso = (m: Meta): Values => ({
    via: m.via === "sso" ? "sso" : m.via === "scim" ? "scim" : "none",
    provider: text(m.provider),
  });
  return {
    say,
    part,
    word,
    tryWord,
    ended,
    via,
    who,
    item,
    itemVersion,
    scope,
    workspace,
    moving,
    to,
    toScope,
    renamed,
    expiry,
    shelf,
    bySso,
  };
};
type Helpers = ReturnType<typeof helpersOf>;

/** A recorded object, such as `from` and `to` of a setting that changed. */
const record = (value: unknown): Record<string, AuditMetadataValue> =>
  typeof value === "object" && value && !Array.isArray(value)
    ? (value as Record<string, AuditMetadataValue>)
    : {};

export const SUMMARIES: Record<AuditAction, Build> = {
  "instance.root_created": (m) => ({
    email: text(m.email),
    where: m.via === "web" ? "web" : "cli",
  }),
  "instance.access_revoked": (m, e, h) => ({
    scope: m.scope === "user" ? "user" : "everyone",
    who: h.who(m, e),
    ended: h.ended(m) || ` (${h.part("ended.nothingLeft")})`,
    via: h.via(m),
  }),
  "instance.secret_rotated": (m, _e, h) => ({
    ended: h.ended(m),
    twoFactor: num(m.twoFactorCleared),
    via: h.via(m),
  }),
  "instance.backup_made": (m, _e, h) => ({
    rows: num(m.rows),
    tables: num(m.tables),
    files: num(m.files),
    settings: flag(m.settings === true),
    encrypted: flag(m.encrypted === true),
    via: h.via(m),
  }),
  "instance.restored": (m, _e, h) => {
    const from = record(m.from);
    return {
      version: text(from.version),
      time: text(from.time).slice(0, 16).replace("T", " "),
      rows: num(m.rows),
      files: num(m.files),
      via: h.via(m),
    };
  },
  "instance.auth_provider_created": (m) => ({ provider: text(m.provider) }),
  "instance.auth_provider_updated": (m) => ({
    provider: text(m.provider),
    hasChanged: flag(Array.isArray(m.changed) && m.changed.length > 0),
    changed: Array.isArray(m.changed) ? m.changed.map(text).join(", ") : "",
  }),
  "instance.auth_provider_deleted": (m) => ({
    provider: text(m.provider),
    memberships: num(m.membershipsRemoved),
  }),
  "instance.auth_provider_enabled": (m) => ({ provider: text(m.provider) }),
  "instance.auth_provider_disabled": (m) => ({
    provider: text(m.provider),
    retest: flag(m.reason === "retest"),
  }),
  "instance.scim_enabled": (m) => ({ provider: text(m.provider) }),
  "instance.scim_disabled": (m, _e, h) => ({ provider: text(m.provider), via: h.via(m) }),
  "instance.scim_token_created": (m) => ({ provider: text(m.provider) }),
  "instance.scim_token_rotated": (m) => ({ provider: text(m.provider) }),
  "instance.scim_token_revoked": (m) => ({
    provider: text(m.provider),
    many: flag(num(m.tokens) > 1),
  }),
  "scim.request_refused": (m, _e, h) => ({
    reason: h.word("scimRefusals", text(m.reason)),
    hasProvider: flag(Boolean(text(m.provider))),
    provider: text(m.provider),
  }),
  "instance.password_sign_in_changed": (m, _e, h) => ({
    from: h.word("passwordSaid", text(m.from)),
    to: h.word("passwordSaid", text(m.to)),
    via: h.via(m),
  }),
  "user.updated": (m, e, h) => ({
    changed:
      Array.isArray(m.changed) && m.changed.length
        ? m.changed.map(text).join(h.part("and"))
        : h.part("changedDetails"),
    who: h.who(m, e),
    relinked: flag(m.relinked === true),
    provider: text(m.provider),
  }),
  "user.scim_adopted": (m, e, h) => ({ who: h.who(m, e), provider: text(m.provider) }),
  "user.password_reset_by_email": (m) => ({
    // `{ sessionsEnded, tokensRevoked, twoFactor }` (194): the person reset it, with an emailed code.
    sessions: Number(m.sessionsEnded ?? 0),
    tokens: Number(m.tokensRevoked ?? 0),
    twoFactor: m.twoFactor === true ? "true" : "false",
  }),
  "user.password_reset": (m, e, h) => ({
    who: h.who(m, e),
    twoFactor: flag(m.twoFactorReset === true),
    change: flag(m.changeRequired === true),
    ended: h.ended(m),
    via: h.via(m),
  }),
  "user.password_change_requested": (m, e, h) => ({
    required: flag(m.changeRequired !== false),
    who: h.who(m, e),
    via: h.via(m),
  }),
  "user.two_factor_reset": (m, e, h) => ({
    who: h.who(m, e),
    ended: h.ended(m),
    via: h.via(m),
  }),
  "auth.signed_in": (m) => ({
    sso: flag(m.via === "sso"),
    provider: text(m.provider),
    remember: flag(Boolean(m.remember)),
  }),
  "auth.sso_signed_in": (m) => ({ provider: text(m.provider) }),
  "auth.provider_linked": (m) => ({ provider: text(m.provider) }),
  "user.password_set": () => ({}),
  "user.password_found_breached": (m) => ({
    // `{ source }` (196): where the blocklist found the password at sign-in, never the password.
    source: ["list", "context", "pattern", "hibp"].includes(text(m.source))
      ? text(m.source)
      : "other",
  }),
  "user.email_change_requested": () => ({}),
  "user.email_change_failed": (m) => ({
    // `{ reason }` (197): which step refused it.
    reason: EMAIL_CHANGE_FAILURES.includes(text(m.reason)) ? text(m.reason) : "other",
  }),
  "user.email_changed": (m, e, h) => ({
    // `{ by, from, to, reason?, oldNotice, newNotice, otherSessionsEnded? }` (197): the person, or root with a reason.
    by: text(m.by) === "root" ? "root" : "self",
    who: h.who(m, e),
    from: text(m.from) || h.part("fallback.address"),
    to: text(m.to) || h.part("fallback.address"),
    reasonGiven: flag(text(m.reason) !== ""),
    reason: text(m.reason),
    oldUnsent: flag(text(m.oldNotice) === "not_sent"),
    newUnsent: flag(text(m.newNotice) === "not_sent"),
    others: num(m.otherSessionsEnded),
  }),
  "auth.provider_unlinked": (m) => ({ provider: text(m.provider) }),
  "auth.sso_failed": (m, _e, h) => ({
    provider: text(m.provider),
    hasEmail: flag(Boolean(text(m.email))),
    email: text(m.email),
    why:
      h.tryWord("ssoNotAllowed", text(m.why)) ??
      h.tryWord("ssoReasons", text(m.reason)) ??
      text(m.reason),
  }),
  "auth.device_started": (m) => ({ label: text(m.name), clientId: text(m.clientId) }),
  "auth.device_approved": (m) => ({
    label: text(m.name),
    hasIp: flag(Boolean(text(m.requesterIp))),
    ip: text(m.requesterIp),
  }),
  "auth.device_denied": (m) => ({ label: text(m.name) }),
  "auth.device_expired": (m) => ({ label: text(m.name) }),
  "auth.sign_in_failed": (m, _e, h) => ({
    email: text(m.email) || h.part("fallback.unknownEmail"),
    reason: h.word("signInReasons", text(m.reason)),
    via: h.via(m),
  }),
  "auth.sign_up_requested": (m, _e, h) => ({
    // `{ email, outcome }` (190): the address typed, and what came of it.
    email: text(m.email) || h.part("fallback.unknownEmail"),
    outcome: h.word("signUpOutcomes", text(m.outcome) || "unknown"),
  }),
  "auth.sign_up_code_failed": (m, _e, h) => ({
    email: text(m.email) || h.part("fallback.unknownEmail"),
    reason: h.word("signUpCodeReasons", text(m.reason) || "unknown"),
  }),
  "auth.password_reset_requested": (m, e, h) => ({
    // `{ sent }` (194): what the request emailed the account, never the code.
    email: e.targetEmail || h.part("fallback.unknownEmail"),
    outcome:
      h.tryWord("resetRequestOutcomes", text(m.sent)) ?? h.word("resetRequestOutcomes", "unknown"),
  }),
  "auth.password_reset_code_failed": (m, e, h) => ({
    // `{ reason }` (194): why a reset code was refused, never the code.
    email: e.targetEmail || h.part("fallback.unknownEmail"),
    reason: h.tryWord("resetCodeReasons", text(m.reason)) ?? h.word("resetCodeReasons", "unknown"),
  }),
  "auth.password_reset_two_factor_failed": (m, e, h) => ({
    email: e.targetEmail || h.part("fallback.unknownEmail"),
    reason:
      h.tryWord("resetTwoFactorReasons", text(m.reason)) ??
      h.word("resetTwoFactorReasons", "unknown"),
  }),
  "auth.signed_out": () => ({}),
  "auth.two_factor_enabled": () => ({}),
  "auth.two_factor_disabled": () => ({}),
  "auth.backup_codes_regenerated": () => ({}),
  "auth.two_factor_failed": (m, _e, h) => ({ reason: h.word("twoFactorReasons", text(m.reason)) }),
  "user.password_changed": (m, _e, h) => {
    // " (1 other session ended, 2 tokens revoked)", or nothing (162 added the tokens).
    const list = [
      num(m.otherSessionsEnded)
        ? h.part("ended.otherSessions", { count: num(m.otherSessionsEnded) })
        : "",
      num(m.tokensRevoked) ? h.part("ended.tokens", { count: num(m.tokensRevoked) }) : "",
    ].filter(Boolean);
    return {
      required: flag(m.required === true),
      ended: list.length ? ` (${list.join(", ")})` : "",
    };
  },
  // The person by name (166), the `email` placeholder kept: `who` falls back to the address.
  "user.created": (m, e, h) => ({
    email: h.who(m, e),
    role: h.word("roles", text(m.role)),
    change: flag(m.changeRequired === true),
    sso: flag(m.via === "sso"),
    provider: text(m.provider),
  }),
  "user.signed_up": (m, e, h) => ({
    who: h.who(m, e),
    waiting: flag(m.approval === true),
  }),
  "user.terms_accepted": (m) => ({ version: text(m.version) || "?" }),
  // `{ email }`, and for a decline `{ by: root | retention }` (190).
  "user.approved": (m, _e, h) => ({ email: text(m.email) || h.part("fallback.unknownEmail") }),
  "user.declined": (m, _e, h) => ({
    email: text(m.email) || h.part("fallback.unknownEmail"),
    job: flag(m.by === "retention"),
  }),
  "user.sso_linked": (m, e, h) => ({ email: h.who(m, e), provider: text(m.provider) }),
  "user.role_changed": (m, e, h) => ({
    who: h.who(m, e),
    from: h.word("roles", text(m.from)),
    to: h.word("roles", text(m.to)),
  }),
  "user.disabled": (m, e, h) => ({ who: h.who(m, e), ended: h.ended(m) }),
  "user.enabled": (m, e, h) => ({ who: h.who(m, e) }),
  // 103: the pseudonym from the id, never the name or the email the person had.
  "user.erased": (_m, e, h) => ({
    who: e.targetId ? erasedName(e.targetId) : h.part("fallback.user"),
  }),
  "user.data_exported": (m, e, h) => ({ who: h.who(m, e), byRoot: flag(m.by === "root") }),
  "access_token.created": (m, _e, h) => ({
    label: text(m.name),
    expiry: h.expiry(m),
    how: m.via === "cli" ? "cli" : m.via === "device" ? "device" : "other",
  }),
  "access_token.revoked": (m) => ({ label: text(m.name), by: text(m.by) }),
  // `{ count, days, reviewersDays }`, the caps applied, null for no limit (162).
  "access_token.shortened": (m, _e, h) => {
    const cap = (value: AuditMetadataValue | undefined) =>
      typeof value === "number"
        ? h.part("tokenPolicy.days", { count: value })
        : h.part("tokenPolicy.noLimit");
    return { count: num(m.count), days: cap(m.days), reviewersDays: cap(m.reviewersDays) };
  },
  "workspace.created": (m, _e, h) => ({ label: h.workspace(m) }),
  "workspace.updated": (m, _e, h) => ({
    change: m.visibility === "private" ? "private" : m.visibility === "public" ? "public" : "other",
    label: h.workspace(m),
  }),
  // 113: "Renamed workspace acme to acme-platform".
  "workspace.renamed": (m, _e, h) => ({
    from: text(m.from) || h.part("fallback.workspace"),
    to: text(m.to) || h.part("fallback.anotherName"),
  }),
  "workspace.deleted": (m, _e, h) => ({
    label: h.workspace(m),
    details:
      m.members === undefined
        ? ""
        : ` (${[
            h.part("members", { count: num(m.members) }),
            // The open requests to move a scope into it (115), closed with it.
            num(m.scopeMoves) ? h.part("moveRequests", { count: num(m.scopeMoves) }) : "",
          ]
            .filter(Boolean)
            .join(", ")})`,
  }),
  "workspace.member_added": (m, e, h) => ({
    email: h.who(m, e),
    workspace: text(m.workspace),
    role: h.word("roles", text(m.role)),
    ...h.bySso(m),
  }),
  "workspace.member_role_changed": (m, e, h) => ({
    email: h.who(m, e),
    workspace: text(m.workspace),
    from: h.word("roles", text(m.from)),
    to: h.word("roles", text(m.to)),
    ...h.bySso(m),
  }),
  "workspace.member_removed": (m, e, h) => ({
    email: h.who(m, e),
    workspace: text(m.workspace),
    ...h.bySso(m),
  }),
  // Requests to join (094): the event is on the requester.
  "workspace.access_requested": (m, e, h) => ({ who: h.who(m, e), workspace: text(m.workspace) }),
  "workspace.access_approved": (m, e, h) => ({
    direct: flag(Boolean(m.direct)),
    who: h.who(m, e),
    workspace: text(m.workspace),
    hasRole: flag(Boolean(m.role)),
    role: h.word("roles", text(m.role)),
  }),
  "workspace.access_declined": (m, e, h) => ({ who: h.who(m, e), workspace: text(m.workspace) }),
  "workspace.access_cancelled": (m, e, h) => ({ who: h.who(m, e), workspace: text(m.workspace) }),
  "scope.created": (m, _e, h) => ({ scope: h.scope(m) }),
  "scope.updated": (m, _e, h) => ({ scope: h.scope(m) }),
  // 115: "Asked to move @infra to acme, as @acme/infra-tools".
  "scope.move_requested": (m, _e, h) => ({
    scope: h.moving(m),
    to: h.to(m),
    ...h.renamed(m),
  }),
  "scope.moved": (m, _e, h) => ({
    direct: flag(m.direct !== false),
    scope: h.moving(m),
    to: h.to(m),
    ...h.renamed(m),
    counts: [
      h.part("items", { count: num(m.items) }),
      num(m.reviewed) ? h.part("versionsReviewed", { count: num(m.reviewed) }) : "",
    ]
      .filter(Boolean)
      .join(", "),
  }),
  "scope.move_declined": (m, _e, h) => ({ scope: h.moving(m), to: h.to(m) }),
  "scope.move_cancelled": (m, _e, h) => ({
    scope: h.moving(m),
    to: h.to(m),
    lost: flag(text(m.reason) === "asker_lost_role"),
  }),
  // 134: "Moved @acme/infra/deploy to @acme/devops, as @acme/devops/deploy".
  "item.move_requested": (m, _e, h) => ({ item: h.item(m), to: h.toScope(m) }),
  "item.moved": (m, _e, h) => ({
    direct: flag(m.direct !== false),
    item: h.item(m),
    to: h.toScope(m),
    hasNewName: flag(Boolean(text(m.newName))),
    newName: text(m.newName),
  }),
  "item.move_declined": (m, _e, h) => ({ item: h.item(m), to: h.toScope(m) }),
  "item.move_cancelled": (m, _e, h) => ({
    item: h.item(m),
    to: h.toScope(m),
    why:
      text(m.reason) === "asker_lost_role" || text(m.reason) === "target_moved"
        ? text(m.reason)
        : "other",
  }),
  "submission.draft_created": (m, _e, h) => ({
    item: h.item(m),
    details: [text(m.type), m.files === undefined ? "" : h.part("files", { count: num(m.files) })]
      .filter(Boolean)
      .join(", "),
    via: h.via(m),
  }),
  "submission.draft_updated": (m, _e, h) => ({ item: h.item(m), via: h.via(m) }),
  "submission.submitted": (m, _e, h) => ({
    item: h.item(m),
    hasRevision: flag(m.revision !== undefined),
    revision: text(m.revision),
  }),
  "submission.resubmitted": (m, _e, h) => ({
    item: h.item(m),
    hasRevision: flag(m.revision !== undefined),
    revision: text(m.revision),
  }),
  "submission.withdrawn": (m, _e, h) => ({ item: h.item(m) }),
  "submission.restored": (m, _e, h) => ({ item: h.item(m) }),
  "submission.deleted": (m, _e, h) => ({ item: h.item(m) }),
  "submission.approved": (m, _e, h) => ({ item: h.item(m) }),
  "submission.changes_requested": (m, _e, h) => ({ item: h.item(m) }),
  "submission.rejected": (m, _e, h) => ({ item: h.item(m) }),
  "submission.override_approved": (m, _e, h) => ({ item: h.item(m) }),
  "submission.scan_override_approved": (m, _e, h) => ({ item: h.item(m) }),
  "submission.rebased": (m, _e, h) => ({
    item: h.item(m),
    from: text(m.from),
    to: text(m.to),
    conflicts: num(m.conflicts),
  }),
  "version.published": (m, _e, h) => ({
    item: h.itemVersion(m),
    hasTag: flag(Boolean(m.tag)),
    tag: text(m.tag),
  }),
  "version.deprecated": (m, _e, h) => ({ item: h.itemVersion(m) }),
  "version.undeprecated": (m, _e, h) => ({ item: h.itemVersion(m) }),
  "version.yanked": (m, _e, h) => ({ item: h.itemVersion(m) }),
  "version.unyanked": (m, _e, h) => ({ item: h.itemVersion(m) }),
  "dist_tag.moved": (m, _e, h) => ({
    tag: text(m.tag),
    item: h.item(m),
    hasFrom: flag(Boolean(m.from)),
    from: text(m.from),
    to: text(m.to),
  }),
  "dist_tag.removed": (m, _e, h) => ({ tag: text(m.tag), item: h.item(m) }),
  // 125: a pin names the item and its shelf, the instance's "Start here" or a workspace's.
  "pin.added": (m, _e, h) => ({ item: h.item(m), ...h.shelf(m) }),
  "pin.removed": (m, _e, h) => ({ item: h.item(m), ...h.shelf(m) }),
  "pin.reordered": (m, _e, h) => ({
    item: h.item(m),
    direction: text(m.direction),
    ...h.shelf(m),
  }),
  // 127: ids only, never the text of a message.
  "feedback.handled": () => ({}),
  "feedback.deleted": () => ({}),
  "settings.two_factor_policy": (m, _e, h) => ({
    from: h.word("twoFactorPolicies", text(m.from)),
    to: h.word("twoFactorPolicies", text(m.to)),
  }),
  "settings.token_policy": (m, _e, h) => {
    // `{ from: { maxDays, reviewersMaxDays }, to: { … } }`, days or null for no limit (162).
    const from = record(m.from);
    const to = record(m.to);
    const cap = (value: AuditMetadataValue | undefined) =>
      typeof value === "number"
        ? h.part("tokenPolicy.days", { count: value })
        : h.part("tokenPolicy.noLimit");
    const changes = (
      [
        ["maxDays", "everyone"],
        ["reviewersMaxDays", "reviewers"],
      ] as const
    )
      .filter(([key]) => key in from && key in to && text(from[key]) !== text(to[key]))
      .map(([key, who]) =>
        h.part(`tokenPolicy.${who}`, { from: cap(from[key]), to: cap(to[key]) }),
      );
    return { changes: changes.join(", ") || h.part("tokenPolicy.nothing") };
  },
  "settings.usage_policy": (m, _e, h) => ({
    from: h.word("policies", text(m.from)),
    to: h.word("policies", text(m.to)),
  }),
  "settings.usage_minimum": (m) => ({ from: text(m.from), to: text(m.to) }),
  "settings.retention": (m, _e, h) => {
    // Only what changed, in days: `{ from: { ipDays, sessionsDays, feedbackDays }, to: { … } }` (102, 127).
    const from = record(m.from);
    const to = record(m.to);
    const changes = (
      [
        ["ipDays", "ip"],
        ["sessionsDays", "sessions"],
        ["feedbackDays", "feedback"],
      ] as const
    )
      .filter(([key]) => text(from[key]) !== text(to[key]))
      .map(([key, what]) =>
        h.part(`retention.${what}`, { from: text(from[key]), to: text(to[key]) }),
      );
    return { changes: changes.join(", ") || h.part("retention.nothing") };
  },
  "settings.mail": (m, _e, h) => {
    // `{ setup: { from, to }, credentialChange? }` (189): the transport, the sender, and the secret.
    const setup = record(m.setup);
    const from = record(setup.from);
    const to = record(setup.to);
    const changes = [
      text(from.transport) !== text(to.transport)
        ? h.part("mail.transport", { to: h.word("mailTransports", text(to.transport) || "none") })
        : null,
      text(from.from) !== text(to.from) ? h.part("mail.sender", { to: text(to.from) }) : null,
      text(from.fromName) !== text(to.fromName) ? h.part("mail.fromName") : null,
      text(from.replyTo) !== text(to.replyTo)
        ? h.part("mail.replyTo", { to: text(to.replyTo) })
        : null,
      text(from.contact) !== text(to.contact) ? h.part("mail.contact") : null,
      ["smtpHost", "smtpPort", "smtpTls"].some((k) => text(from[k]) !== text(to[k])) &&
      text(to.smtpHost)
        ? h.part("mail.smtp", {
            to: `${text(to.smtpHost)}:${text(to.smtpPort)} (${text(to.smtpTls)})`,
          })
        : null,
      text(from.region) !== text(to.region) && text(to.region)
        ? h.part("mail.region", { to: text(to.region) })
        : null,
      text(from.domain) !== text(to.domain) && text(to.domain)
        ? h.part("mail.domain", { to: text(to.domain) })
        : null,
      h.tryWord("mailSecrets", text(m.credentialChange)) ?? null,
    ].filter((part): part is string => part !== null);
    return { changes: changes.join(", ") || h.part("mail.nothing") };
  },
  "settings.search": (m, _e, h) => {
    // `{ setup: { from, to }, credentialsChange? }` (205): the engine, the address's host, the
    // index name, and what happened to the credentials, never them.
    const setup = record(m.setup);
    const from = record(setup.from);
    const to = record(setup.to);
    const changes = [
      text(from.engine) !== text(to.engine)
        ? h.part("search.engine", { to: h.word("searchEngines", text(to.engine) || "builtin") })
        : null,
      text(from.host) !== text(to.host) && text(to.host)
        ? h.part("search.host", { to: text(to.host) })
        : null,
      setup.pathChanged === true ? h.part("search.path") : null,
      text(from.index) !== text(to.index)
        ? h.part("search.index", {
            to: text(to.index),
            // Apart from the name, so an index root names `default` reads as that name.
            which: text(to.index) ? "named" : "default",
          })
        : null,
      h.tryWord("searchSecrets", text(m.credentialsChange)) ?? null,
    ].filter((part): part is string => part !== null);
    return { changes: changes.join(", ") || h.part("search.nothing") };
  },
  // `{ engine }` (210): the external engine whose index root rebuilt or deleted.
  "settings.search_index_rebuilt": (m, _e, h) => ({
    engine: text(m.engine) ? h.word("searchEngines", text(m.engine)) : "none",
  }),
  "settings.search_index_deleted": (m, _e, h) => ({
    engine: text(m.engine) ? h.word("searchEngines", text(m.engine)) : "none",
  }),
  "mail.test_sent": (m, _e, h) => ({
    // `{ result: sent | retry | failed, reason? }` (189): never the address or the answer.
    result: ["sent", "retry", "failed"].includes(text(m.result)) ? text(m.result) : "other",
    reason: h.word("mailReasons", text(m.reason)),
  }),
  // `{ name, host, branch, use, tokenChange? }` (152): never the token, and of the URL only its host.
  "git_repository.created": (m) => ({
    repository: text(m.name),
    host: text(m.host),
    token: text(m.tokenChange) === "set" ? "set" : "other",
  }),
  "git_repository.updated": (m) => ({
    repository: text(m.name),
    token: ["set", "replaced", "removed"].includes(text(m.tokenChange))
      ? text(m.tokenChange)
      : "other",
  }),
  "git_repository.removed": (m) => ({
    repository: text(m.name),
    token: text(m.tokenChange) === "removed" ? "removed" : "other",
  }),
  "settings.skill_scan": (m, _e, h) => {
    // `{ from: { enabled, types, analysis }, to: { … } }` (135): only what changed.
    const from = record(m.from);
    const to = record(m.to);
    const list = (value: AuditMetadataValue | undefined) =>
      Array.isArray(value) ? value.map(String).join(", ") : text(value);
    const changes = [
      text(from.enabled) !== text(to.enabled)
        ? h.part(to.enabled === true ? "skillScan.on" : "skillScan.off")
        : null,
      list(from.types) !== list(to.types)
        ? h.part("skillScan.types", { from: list(from.types), to: list(to.types) })
        : null,
      text(from.analysis) !== text(to.analysis)
        ? h.part("skillScan.analysis", { from: text(from.analysis), to: text(to.analysis) })
        : null,
      // `blockScore: { from, to }`, only when the threshold changed (137); null is none.
      m.blockScore !== undefined
        ? h.part("skillScan.blockScore", {
            from: text(record(m.blockScore).from) || "none",
            to: text(record(m.blockScore).to) || "none",
          })
        : null,
    ].filter((c) => c !== null);
    return { changes: changes.join(", ") || h.part("skillScan.nothing") };
  },
  // `kind` since 0040 (137): an accepted risk, or a false positive, as every mark was before.
  "scan.finding_dismissed": (m, _e, h) => ({
    item: h.item(m),
    rule: text(m.rule),
    kind: text(m.kind) === "accepted" ? "accepted" : "false_positive",
  }),
  "scan.finding_restored": (m, _e, h) => ({ item: h.item(m), rule: text(m.rule) }),
  // `{ from, to }` as booleans: the switch of the upgrade check (140).
  "settings.update_check": (m) => ({
    state: m.to === true ? "on" : m.to === false ? "off" : "changed",
  }),
  "settings.languages": (m, _e, h) => {
    // `{ from: { default, choice, offered }, to: { … } }` (141): only what changed.
    const from = record(m.from);
    const to = record(m.to);
    const list = (value: AuditMetadataValue | undefined) =>
      Array.isArray(value) ? value.map(text).join(", ") : text(value);
    const changes = [
      text(from.default) !== text(to.default)
        ? h.part("languages.default", { from: text(from.default), to: text(to.default) })
        : null,
      text(from.choice) !== text(to.choice)
        ? h.part(to.choice === true ? "languages.choiceOn" : "languages.choiceOff")
        : null,
      list(from.offered) !== list(to.offered)
        ? h.part("languages.offered", { list: list(to.offered) })
        : null,
    ].filter((c) => c !== null);
    return { changes: changes.join(", ") || h.part("languages.nothing") };
  },
  "settings.sign_up_changed": (m, _e, h) => {
    // `{ from: {…}, to: {…} }` (190): every setting, only what changed is said.
    const from = record(m.from);
    const to = record(m.to);
    const list = (value: AuditMetadataValue | undefined) =>
      Array.isArray(value) ? value.map(text).join(", ") : text(value);
    const flag = (key: string, onPart: string, offPart: string) =>
      text(from[key]) !== text(to[key]) ? h.part(to[key] === true ? onPart : offPart) : null;
    const changes = [
      flag("enabled", "signUp.on", "signUp.off"),
      list(from.domains) !== list(to.domains)
        ? to.domains === "any"
          ? h.part("signUp.anyDomain")
          : h.part("signUp.domains", { list: list(to.domains) })
        : null,
      flag("approval", "signUp.approvalOn", "signUp.approvalOff"),
      flag("blockThrowaway", "signUp.throwawayOn", "signUp.throwawayOff"),
      text(from.codeMinutes) !== text(to.codeMinutes)
        ? h.part("signUp.minutes", { to: text(to.codeMinutes) })
        : null,
      flag("challenge", "signUp.challengeOn", "signUp.challengeOff"),
      text(from.termsUrl) !== text(to.termsUrl) || text(from.termsVersion) !== text(to.termsVersion)
        ? text(to.termsUrl)
          ? h.part("signUp.terms", { version: text(to.termsVersion) })
          : h.part("signUp.termsOff")
        : null,
      text(from.termsRequiredVersion) !== text(to.termsRequiredVersion) &&
      text(to.termsRequiredVersion)
        ? h.part("signUp.askAgain", { version: text(to.termsRequiredVersion) })
        : null,
    ].filter((c) => c !== null);
    return { changes: changes.join(", ") || h.part("signUp.nothing") };
  },
  "item.imported": (m, _e, h) => ({
    // `{ name, type, host, path, commit, license, updated }` (154).
    item: h.item(m),
    host: text(m.host),
    path: text(m.path),
    commit: text(m.commit).slice(0, 7),
    license: text(m.license),
    updated: m.updated === true ? "yes" : "no",
  }),
  "item.import_permission": (m, _e, h) => ({
    // `{ name, from, how, link, proof, commit }` (154).
    item: h.item(m),
    from: text(m.from),
    how: ["email", "agreement", "statement"].includes(text(m.how)) ? text(m.how) : "other",
    proof: m.proof === true ? "yes" : "no",
  }),
  "item.import_permission_withdrawn": (m) => ({ from: text(m.from), path: text(m.path) }),
  "item.import_push_allowed": (m) => ({ from: text(m.from), path: text(m.path) }),
  "settings.imports_changed": (m, _e, h) => {
    // `{ from: {…}, to: {…} }` (154): every setting; the lists say what was added and removed.
    const from = record(m.from);
    const to = record(m.to);
    const items = (value: AuditMetadataValue | undefined) =>
      Array.isArray(value) ? value.map(text) : [];
    const flag = (key: string, onPart: string, offPart: string) =>
      text(from[key]) !== text(to[key]) ? h.part(to[key] === true ? onPart : offPart) : null;
    const listed = (key: string, addedPart: string, removedPart: string) => {
      const before = items(from[key]);
      const after = items(to[key]);
      const added = after.filter((entry) => !before.includes(entry));
      const removed = before.filter((entry) => !after.includes(entry));
      return [
        added.length > 0 ? h.part(addedPart, { list: added.join(", ") }) : null,
        removed.length > 0 ? h.part(removedPart, { list: removed.join(", ") }) : null,
      ];
    };
    const changes = [
      flag("enabled", "imports.on", "imports.off"),
      text(from.who) !== text(to.who) ? h.part("imports.who", { who: text(to.who) }) : null,
      ...listed("hosts", "imports.hostsAdded", "imports.hostsRemoved"),
      ...listed("licences", "imports.licencesAdded", "imports.licencesRemoved"),
      flag("permissionNotes", "imports.notesOn", "imports.notesOff"),
    ].filter((c) => c !== null);
    return { changes: changes.join(", ") || h.part("imports.nothing") };
  },
  "settings.account_rules_changed": (m, _e, h) => {
    // `{ from: { blockedDomains, blockThrowaway }, to: {…} }` (191): what was added and removed.
    const from = record(m.from);
    const to = record(m.to);
    const domains = (value: AuditMetadataValue | undefined) =>
      Array.isArray(value) ? value.map(text) : [];
    const before = domains(from.blockedDomains);
    const after = domains(to.blockedDomains);
    const added = after.filter((d) => !before.includes(d));
    const removed = before.filter((d) => !after.includes(d));
    const changes = [
      added.length > 0 ? h.part("accountRules.blocked", { list: added.join(", ") }) : null,
      removed.length > 0 ? h.part("accountRules.unblocked", { list: removed.join(", ") }) : null,
      text(from.blockThrowaway) !== text(to.blockThrowaway)
        ? h.part(
            to.blockThrowaway === true ? "accountRules.throwawayOn" : "accountRules.throwawayOff",
          )
        : null,
    ].filter((c) => c !== null);
    return { changes: changes.join(", ") || h.part("accountRules.nothing") };
  },
  "settings.breach_check_changed": (m) => ({
    // `{ from, to }` (196): Have I Been Pwned's range check for new passwords, on or off.
    state: m.to === true ? "on" : m.to === false ? "off" : "changed",
  }),
  "settings.password_reset_changed": (m) => ({
    // `{ from, to, reason? }` (194): on or off, and why when the contact was cleared.
    state: m.to === true ? "on" : m.to === false ? "off" : "changed",
    reason: m.reason === "contact_cleared" ? "contact_cleared" : "none",
  }),
  "settings.notice": (m, _e, h) => {
    // `{ from: { tone, shown }, to: { tone, shown }, revision }`: never the text (124).
    const from = record(m.from);
    const to = record(m.to);
    const changes = [
      text(from.shown) !== text(to.shown)
        ? to.shown === true
          ? h.part("notice.shown")
          : h.part("notice.hidden")
        : null,
      text(from.tone) !== text(to.tone)
        ? h.part("notice.tone", { from: text(from.tone), to: text(to.tone) })
        : null,
    ].filter((c) => c !== null);
    return { changes: changes.join(", ") || h.part("notice.words") };
  },
};

const isKnown = (action: string): action is AuditAction => Object.hasOwn(SUMMARIES, action);

// A name and a code travel through the message as marked text, then come back as parts. The marks
// are control characters no recorded value can carry (they are taken out of the values).
const OPEN = "\u0001";
const CLOSE = "\u0002";
const MARKED = new RegExp(`${OPEN}([NC])([\\s\\S]*?)${CLOSE}`, "g");
const clean = (value: string | number): string | number =>
  typeof value === "number" ? value : value.replaceAll(OPEN, "").replaceAll(CLOSE, "");

const toParts = (marked: string): SummaryPart[] => {
  const parts: SummaryPart[] = [];
  let at = 0;
  for (const match of marked.matchAll(MARKED)) {
    if (match.index > at) parts.push(marked.slice(at, match.index));
    const value = match[2] ?? "";
    parts.push(match[1] === "N" ? { name: value } : { code: value });
    at = match.index + match[0].length;
  }
  if (at < marked.length) parts.push(marked.slice(at));
  return parts;
};

/** The event's summary, as parts to render: text, names (bold) and codes (mono). */
export const summarize = (event: AuditEvent, say: Say): SummaryPart[] => {
  const fallback = [`${event.action} (${event.targetType})`];
  if (!isKnown(event.action)) return fallback;
  try {
    const values = SUMMARIES[event.action](event.metadata, event, helpersOf(say));
    const marked = say.markup(`actions.${event.action}`, {
      ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, clean(value)])),
      name: (chunks: string) => `${OPEN}N${chunks}${CLOSE}`,
      code: (chunks: string) => `${OPEN}C${chunks}${CLOSE}`,
    });
    return toParts(marked).filter((part) => part !== "");
  } catch {
    return fallback;
  }
};

/** `summarize` in the language of the screen it is called from. */
export const useSummarize = (): ((event: AuditEvent) => SummaryPart[]) => {
  const t = useTranslations("admin.audit.sentences");
  const say = t as unknown as Say;
  return (event) => summarize(event, say);
};

/** The summary as plain text, for a tooltip or a screen-reader label. */
export const summaryText = (parts: SummaryPart[]): string =>
  parts
    .map((part) => (typeof part === "string" ? part : "name" in part ? part.name : part.code))
    .join("");
