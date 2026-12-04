// Every event the server logs (feature 100): its stable name, for searches and alerts, its level and
// its fixed message. The Documentation's events table is written from this list, so it can't drift.

export type LogLevel = "debug" | "info" | "warn" | "error";

export const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];

export type EventSpec = {
  /** The usual level; some events go up or down with what happened (http.request on a 5xx). */
  level: LogLevel;
  /** A short sentence for people, with no values in it. */
  msg: string;
  /** The event's own fields, besides the ones every line can carry. */
  fields: readonly string[];
  /**
   * Written whatever `LOG_LEVEL` says: a line the person starting the server can't do without
   * (`server.setup_code`, 161).
   */
  always?: true;
};

export const EVENTS = {
  "server.started": {
    level: "info",
    msg: "Server started",
    fields: ["version", "dialect", "setup", "runtime", "port"],
  },
  "server.setup_code": {
    level: "info",
    msg: "Setup code: open the address and enter it to set this instance up",
    fields: ["code", "url"],
    always: true,
  },
  "server.migrations_applied": {
    level: "info",
    msg: "Database migrations applied",
    fields: ["count", "latest"],
  },
  "setup.code_created": { level: "info", msg: "Setup code made", fields: [] },
  "setup.code_unwritable": {
    level: "error",
    msg: "The setup code couldn't be written or read in the data folder: set this instance up from the terminal",
    fields: ["err"],
  },
  "setup.code_invalid": {
    level: "error",
    msg: "The setup-code file in the data folder holds no code: run setup-code to replace it, or set this instance up from the terminal",
    fields: ["err"],
  },
  "setup.code_not_deleted": {
    level: "warn",
    msg: "Setup is finished, but the setup code couldn't be deleted from the data folder: it's no use any more, delete it by hand",
    fields: ["err"],
  },
  "setup.code_refused": {
    level: "warn",
    msg: "Setup code refused",
    fields: ["reason"],
  },
  "setup.code_rate_limited": {
    level: "warn",
    msg: "Setup code limit reached",
    fields: [],
  },
  "http.request": {
    level: "info",
    msg: "Request handled",
    fields: ["method", "route", "status", "ms", "userId"],
  },
  "http.error": { level: "error", msg: "Unexpected error", fields: ["err", "route"] },
  "auth.signed_in": { level: "info", msg: "Signed in", fields: ["userId"] },
  "auth.sign_in_failed": { level: "warn", msg: "Sign-in failed", fields: ["reason", "via"] },
  "auth.rate_limited": { level: "warn", msg: "Rate limit reached", fields: ["limit"] },
  "auth.breach_check_failed": {
    level: "warn",
    msg: "Have I Been Pwned's range check didn't answer: the offline password list decided alone",
    fields: ["reason"],
  },
  "auth.sso_signed_in": {
    level: "info",
    msg: "Signed in with an identity provider",
    fields: ["userId", "provider"],
  },
  "auth.sso_failed": {
    level: "warn",
    msg: "Sign-in with an identity provider failed",
    fields: ["provider", "reason", "detail"],
  },
  "auth.two_factor_started": {
    level: "info",
    msg: "Two-factor enrolment started",
    fields: ["userId"],
  },
  "auth.two_factor_enabled": { level: "info", msg: "Two-factor turned on", fields: ["userId"] },
  "auth.two_factor_disabled": { level: "info", msg: "Two-factor turned off", fields: ["userId"] },
  // 197: an account's email change, asked for, refused at a step, and made (by the person or root).
  "user.email_change_requested": {
    level: "info",
    msg: "Email change asked for",
    fields: ["userId"],
  },
  "user.email_change_failed": {
    level: "info",
    msg: "Email change refused",
    fields: ["userId", "reason"],
  },
  "user.email_changed": { level: "info", msg: "Email changed", fields: ["userId", "by"] },
  "auth.two_factor_failed": {
    level: "warn",
    msg: "Two-factor code refused",
    fields: ["reason"],
  },
  "scim.request_refused": {
    level: "warn",
    msg: "SCIM request refused",
    fields: ["reason", "provider"],
  },
  "token.exchanged": { level: "info", msg: "Access token issued", fields: ["userId"] },
  "token.rejected": { level: "warn", msg: "Access token rejected", fields: ["reason"] },
  "version.released": { level: "info", msg: "Released", fields: ["count", "userId"] },
  "version.yanked": { level: "info", msg: "Version yanked", fields: ["userId"] },
  "draft.uploaded": { level: "info", msg: "Draft uploaded", fields: ["files", "bytes"] },
  "draft.upload_refused": { level: "warn", msg: "Draft upload refused", fields: ["reason"] },
  "upload.rate_limited": { level: "warn", msg: "Upload rate limit reached", fields: ["limit"] },
  "usage.rate_limited": { level: "warn", msg: "Usage rate limit reached", fields: ["limit"] },
  "submission.checks_failed": {
    level: "warn",
    msg: "Submit's checks failed",
    fields: ["err"],
  },
  "feed.built": {
    level: "info",
    msg: "Feed built",
    fields: ["tool", "plugins", "ms", "bytes", "cached"],
  },
  "feed.size_warning": {
    level: "warn",
    msg: "Feed is near its size limit",
    fields: ["tool", "percent"],
  },
  "feed.plugin_skipped": {
    level: "warn",
    msg: "Plugin left out of a feed",
    fields: ["tool", "reason"],
  },
  "search.built": {
    level: "info",
    msg: "Search index built",
    fields: ["revision", "items", "ms"],
  },
  "search.updated": {
    level: "info",
    msg: "Search index updated",
    fields: ["revision", "changed", "removed", "ms"],
  },
  "search.update_failed": {
    level: "error",
    msg: "Search index couldn't be built or updated: searches use the index as it is, or the simple search",
    fields: ["err", "built"],
  },
  "search.shared_updated": {
    level: "info",
    msg: "External search index updated",
    fields: ["engine", "revision", "changed", "removed", "ms"],
  },
  "search.shared_failed": {
    level: "error",
    msg: "External search index couldn't be updated: the engine answering stays as it is",
    fields: ["engine", "kind"],
  },
  "search.build_cancelled": {
    level: "info",
    msg: "External search index build stopped: another engine was chosen",
    fields: ["engine"],
  },
  "search.switched": {
    level: "info",
    msg: "Search engine switched",
    fields: ["engine"],
  },
  "search.fallback": {
    level: "warn",
    msg: "External search engine didn't answer: the built-in index or the simple search answered",
    fields: ["engine", "reason", "to"],
  },
  "search.backfill_started": {
    level: "info",
    msg: "Keeping older versions' file text for search",
    fields: ["left"],
  },
  "search.backfill_progress": {
    level: "info",
    msg: "Still keeping older versions' file text for search",
    fields: ["done", "left"],
  },
  "search.backfill_finished": {
    level: "info",
    msg: "Kept older versions' file text for search",
    fields: ["done", "ms"],
  },
  "search.backfill_unreadable": {
    level: "warn",
    msg: "A version's package is missing or damaged: it's searched without its files",
    fields: ["versionId"],
  },
  "search.backfill_failed": {
    level: "error",
    msg: "Keeping older versions' file text for search stopped: it goes on at the next start",
    fields: ["err", "done"],
  },
  "db.unavailable": { level: "error", msg: "Database unavailable", fields: ["err"] },
  "storage.unavailable": { level: "error", msg: "Storage unavailable", fields: ["err"] },
  "telemetry.started": {
    level: "info",
    msg: "Telemetry started",
    fields: ["traces", "metrics"],
  },
  "telemetry.endpoint_invalid": {
    level: "warn",
    msg: "The OTLP endpoint isn't an http(s) URL: telemetry is off",
    fields: [],
  },
  "telemetry.failed": {
    level: "error",
    msg: "Telemetry couldn't start: it is off",
    fields: ["err"],
  },
  "telemetry.verbose_off": {
    level: "warn",
    msg: "NEXT_OTEL_VERBOSE is turned off: verbose spans would carry private names",
    fields: [],
  },
  "telemetry.export_failed": {
    level: "warn",
    msg: "Telemetry couldn't reach the collector (at most once a minute)",
    fields: ["signal"],
  },
  "job.started": { level: "info", msg: "Job started", fields: ["job"] },
  "job.finished": {
    level: "info",
    msg: "Job finished",
    fields: [
      "job",
      "ms",
      "ipsCleared",
      "emailsCleared",
      "sessionsDeleted",
      "grantsDeleted",
      "feedbackDeleted",
      "notificationsDeleted",
      "rateLimitsDeleted",
      "mailDeleted",
      "signUpsDeleted",
      "mailSent",
      "mailRetried",
      "mailFailed",
      "mailDropped",
      "erasuresFinished",
      "signUpsDeclined",
    ],
  },
  "job.skipped": { level: "debug", msg: "Job skipped", fields: ["job", "reason"] },
  // Outgoing email (189): the row, the template, the transport and why; never an address or body.
  "mail.sent": { level: "info", msg: "Email sent", fields: ["outboxId", "template", "transport"] },
  "mail.retry": {
    level: "warn",
    msg: "Email not sent yet, to be tried again",
    fields: ["outboxId", "template", "transport", "reason"],
  },
  "mail.failed": {
    level: "error",
    msg: "Email failed for good",
    fields: ["outboxId", "template", "transport", "reason"],
  },
  "mail.dropped": {
    level: "warn",
    msg: "Email dropped",
    fields: ["outboxId", "template", "reason"],
  },
  "job.failed": { level: "error", msg: "Job failed", fields: ["job", "ms", "err"] },
  "system.panel_failed": {
    level: "warn",
    msg: "A System panel could not be read",
    fields: ["panel", "code", "err"],
  },
  "system.probe_failed": {
    level: "warn",
    msg: "A service Ronne reaches did not answer",
    fields: ["kind", "code"],
  },
  "log.level_invalid": {
    level: "warn",
    msg: "LOG_LEVEL isn't one of debug, info, warn or error: using info",
    fields: [],
  },
} as const satisfies Record<string, EventSpec>;

export type EventName = keyof typeof EVENTS;
