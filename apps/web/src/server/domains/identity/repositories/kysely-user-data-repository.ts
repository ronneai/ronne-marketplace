import { formatItemName } from "@ronneai/core";
import type { Kysely } from "kysely";
import { fromDbDate, toDbDate } from "../../../db/dates";
import { decodeJson } from "../../../db/json";
import { forUpdate, readCommittedTransaction } from "../../../db/locks";
import type { Database } from "../../../db/schema";
import type { DatabaseDialect } from "../../../db/url";
import { recordAudit } from "../../audit/actions/audit";
import type { AuditMetadata } from "../../audit/models/audit-event";
import { decodeParams } from "../../notifications/models/notification";
import { isLocale } from "../models/locale";
import { createdVia } from "../models/user";
import type { UserDataItem, UserDataSignInMethod, UserDataVersion } from "../models/user-data";
import { kyselyIdentityRepository } from "./kysely-identity-repository";
import type { UserDataRepository } from "./user-data-repository";

const DELETED_PROVIDER = "(deleted provider)";
/** Ids per `in (…)` list, under the databases' parameter limits. */
const CHUNK = 500;

const chunks = <T>(values: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += CHUNK) out.push(values.slice(i, i + CHUNK));
  return out;
};

export const kyselyUserDataRepository = (
  db: Kysely<Database>,
  dialect: DatabaseDialect,
): UserDataRepository => {
  const providerNames = async (): Promise<Map<string, string>> =>
    new Map(
      (await db.selectFrom("identity_providers").select(["id", "name"]).execute()).map((row) => [
        row.id,
        row.name,
      ]),
    );

  return {
    transaction: (work) =>
      readCommittedTransaction(db, dialect).execute((trx) =>
        work(kyselyUserDataRepository(trx, dialect)),
      ),

    async lockUser(userId) {
      await forUpdate(
        db.selectFrom("user").select("id").where("id", "=", userId),
        dialect,
      ).execute();
      return kyselyIdentityRepository(db, dialect).findUser(userId);
    },

    async exportedSince(userId, since) {
      const row = await db
        .selectFrom("audit_log")
        .select("created_at")
        .where("action", "=", "user.data_exported")
        .where("target_type", "=", "user")
        .where("target_id", "=", userId)
        .where("created_at", ">", toDbDate(since, dialect))
        .orderBy("created_at", "desc")
        .limit(1)
        .executeTakeFirst();
      return row ? fromDbDate(row.created_at) : null;
    },

    async lastExported(userId) {
      const row = await db
        .selectFrom("audit_log")
        .select("created_at")
        .where("action", "=", "user.data_exported")
        .where("target_type", "=", "user")
        .where("target_id", "=", userId)
        .orderBy("created_at", "desc")
        .limit(1)
        .executeTakeFirst();
      return row ? fromDbDate(row.created_at) : null;
    },

    async account(userId) {
      const user = await db
        .selectFrom("user")
        .select([
          "id",
          "name",
          "email",
          "role",
          "created_at",
          "disabled_at",
          "two_factor_enabled",
          "locale",
          "signed_up_at",
          "approval_pending_at",
          "created_via",
        ])
        .where("id", "=", userId)
        .executeTakeFirst();
      if (!user) return null;
      const terms = await db
        .selectFrom("terms_acceptances")
        .select(["version", "accepted_at"])
        .where("user_id", "=", userId)
        .orderBy("accepted_at")
        .orderBy("id")
        .execute();
      // The forgot-password resets still kept (194), open or not yet purged: the step and its end.
      const resets = await db
        .selectFrom("password_reset_flows")
        .select(["step", "expires_at"])
        .where("user_id", "=", userId)
        .orderBy("created_at")
        .orderBy("id")
        .execute();
      // An open email change (197), or one not yet purged.
      const change = await db
        .selectFrom("email_changes")
        .select(["new_email", "expires_at"])
        .where("user_id", "=", userId)
        .executeTakeFirst();
      const names = await providerNames();
      // `password` is never selected: whether there is one is what the file says.
      const accounts = await db
        .selectFrom("account")
        .select(["provider_id", "created_at", "password"])
        .where("user_id", "=", userId)
        .orderBy("created_at")
        .orderBy("id")
        .execute();
      const signInMethods: UserDataSignInMethod[] = [];
      for (const row of accounts) {
        if (row.provider_id !== "credential")
          signInMethods.push({
            provider: names.get(row.provider_id) ?? DELETED_PROVIDER,
            linkedAt: fromDbDate(row.created_at),
          });
        else if (row.password) signInMethods.push("password");
      }
      const scim = await db
        .selectFrom("scim_users")
        .select(["provider_id", "external_id", "active"])
        .where("user_id", "=", userId)
        .where("deleted_at", "is", null)
        .orderBy("created_at")
        .limit(1)
        .executeTakeFirst();
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        createdAt: fromDbDate(user.created_at),
        disabledAt: user.disabled_at ? fromDbDate(user.disabled_at) : null,
        twoFactorEnabled: Boolean(user.two_factor_enabled),
        locale: isLocale(user.locale) ? user.locale : null,
        createdVia: createdVia(user.created_via),
        signedUpAt: user.signed_up_at ? fromDbDate(user.signed_up_at) : null,
        approvalPendingAt: user.approval_pending_at ? fromDbDate(user.approval_pending_at) : null,
        termsAcceptances: terms.map((row) => ({
          version: row.version,
          acceptedAt: fromDbDate(row.accepted_at),
        })),
        passwordResets: resets.map((row) => ({
          step: row.step,
          expiresAt: fromDbDate(row.expires_at),
        })),
        emailChange: change
          ? { newEmail: change.new_email, expiresAt: fromDbDate(change.expires_at) }
          : null,
        signInMethods,
        scim: scim
          ? {
              provider: names.get(scim.provider_id) ?? DELETED_PROVIDER,
              externalId: scim.external_id,
              active: Boolean(scim.active),
            }
          : null,
      };
    },

    async sessions(userId, limit) {
      const rows = await db
        .selectFrom("session")
        .select(["created_at", "expires_at", "ip_address", "user_agent"])
        .where("user_id", "=", userId)
        .orderBy("created_at")
        .orderBy("id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        createdAt: fromDbDate(row.created_at),
        expiresAt: fromDbDate(row.expires_at),
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
      }));
    },

    async accessTokens(userId, limit) {
      const rows = await db
        .selectFrom("access_tokens")
        .select([
          "name",
          "token_prefix",
          "created_at",
          "created_via",
          "last_used_at",
          "expires_at",
          "revoked_at",
        ])
        .where("user_id", "=", userId)
        .orderBy("created_at")
        .orderBy("id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        name: row.name,
        prefix: row.token_prefix,
        createdAt: fromDbDate(row.created_at),
        createdVia: row.created_via,
        lastUsedAt: row.last_used_at ? fromDbDate(row.last_used_at) : null,
        expiresAt: row.expires_at ? fromDbDate(row.expires_at) : null,
        revokedAt: row.revoked_at ? fromDbDate(row.revoked_at) : null,
      }));
    },

    async deviceGrants(userId, limit) {
      const rows = await db
        .selectFrom("device_grants")
        .select(["name", "status", "created_at", "decided_at"])
        .where("user_id", "=", userId)
        .orderBy("created_at")
        .orderBy("id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        name: row.name,
        status: row.status,
        createdAt: fromDbDate(row.created_at),
        decidedAt: row.decided_at ? fromDbDate(row.decided_at) : null,
      }));
    },

    async workspaces(userId, limit) {
      const names = await providerNames();
      const rows = await db
        .selectFrom("workspace_members")
        .innerJoin("workspaces", "workspaces.id", "workspace_members.workspace_id")
        .select([
          "workspaces.name as name",
          "workspace_members.role as role",
          "workspace_members.created_at as since",
          "workspace_members.source as source",
        ])
        .where("workspace_members.user_id", "=", userId)
        .orderBy("workspace_members.created_at")
        .orderBy("workspaces.name")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        name: row.name,
        role: row.role,
        since: fromDbDate(row.since),
        source: row.source ? (names.get(row.source) ?? DELETED_PROVIDER) : null,
      }));
    },

    async accessRequests(userId, limit) {
      const rows = await db
        .selectFrom("workspace_access_requests")
        .select(["workspace_name", "status", "message", "created_at"])
        .where("user_id", "=", userId)
        .orderBy("created_at")
        .orderBy("id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        workspace: row.workspace_name,
        status: row.status,
        message: row.message,
        createdAt: fromDbDate(row.created_at),
      }));
    },

    async scopes(userId, limit) {
      const rows = await db
        .selectFrom("scopes")
        .innerJoin("workspaces", "workspaces.id", "scopes.workspace_id")
        .select(["scopes.name as name", "workspaces.name as workspace", "scopes.created_at as at"])
        .where("scopes.created_by", "=", userId)
        .orderBy("scopes.created_at")
        .orderBy("scopes.id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        name: `@${row.name}`,
        workspace: row.workspace,
        createdAt: fromDbDate(row.at),
      }));
    },

    async favorites(userId, limit) {
      const rows = await db
        .selectFrom("item_favorites")
        .innerJoin("items", "items.id", "item_favorites.item_id")
        .innerJoin("scopes", "scopes.id", "items.scope_id")
        .innerJoin("workspaces", "workspaces.id", "scopes.workspace_id")
        .select([
          "items.name as name",
          "scopes.name as scope",
          "workspaces.name as workspace",
          "item_favorites.created_at as at",
        ])
        .where("item_favorites.user_id", "=", userId)
        .orderBy("item_favorites.created_at")
        .orderBy("item_favorites.item_id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        item: formatItemName({ workspace: row.workspace, scope: row.scope, name: row.name }),
        addedAt: fromDbDate(row.at),
      }));
    },

    async feedback(userId, limit) {
      const rows = await db
        .selectFrom("feedback")
        .select(["kind", "message", "page", "version", "status", "created_at", "handled_at", "id"])
        .where("user_id", "=", userId)
        .orderBy("id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        kind: row.kind,
        message: row.message,
        page: row.page,
        version: row.version,
        status: row.status,
        sentAt: fromDbDate(row.created_at),
        handledAt: row.handled_at ? fromDbDate(row.handled_at) : null,
      }));
    },

    async notifications(userId, limit) {
      const rows = await db
        .selectFrom("notifications")
        .select(["id", "kind", "subject_type", "subject_id", "params", "created_at", "read_at"])
        .where("user_id", "=", userId)
        .orderBy("id")
        .limit(limit)
        .execute();
      // The one who caused each (`actor_id`) is not read at all: another person's data.
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        subjectType: row.subject_type,
        subjectId: row.subject_id,
        params: decodeParams(row.params),
        createdAt: fromDbDate(row.created_at),
        readAt: row.read_at ? fromDbDate(row.read_at) : null,
      }));
    },

    async emails(userId, limit) {
      const rows = await db
        .selectFrom("mail_outbox")
        .select(["template", "status", "created_at", "sent_at"])
        .where("user_id", "=", userId)
        .orderBy("id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        template: row.template,
        status: row.status,
        queuedAt: fromDbDate(row.created_at),
        sentAt: row.sent_at ? fromDbDate(row.sent_at) : null,
      }));
    },

    async onboarding(userId) {
      const row = await db
        .selectFrom("user_onboarding")
        .select(["hidden_at", "install_confirmed_at", "completed_seen_at"])
        .where("user_id", "=", userId)
        .executeTakeFirst();
      if (!row) return null;
      return {
        hiddenAt: row.hidden_at ? fromDbDate(row.hidden_at) : null,
        installConfirmedAt: row.install_confirmed_at ? fromDbDate(row.install_confirmed_at) : null,
        completedSeenAt: row.completed_seen_at ? fromDbDate(row.completed_seen_at) : null,
      };
    },

    async items(userId, limit) {
      // One row per version the person published, or of an item they own (a version's author may
      // be someone else): the versions are what's bounded, items are their groups.
      const rows = await db
        .selectFrom("item_versions")
        .innerJoin("items", "items.id", "item_versions.item_id")
        .innerJoin("scopes", "scopes.id", "items.scope_id")
        .innerJoin("workspaces", "workspaces.id", "scopes.workspace_id")
        .select([
          "items.id as itemId",
          "items.name as name",
          "items.type as type",
          "items.owner_id as ownerId",
          "scopes.name as scope",
          "workspaces.name as workspace",
          "item_versions.version as version",
          "item_versions.published_at as publishedAt",
          "item_versions.published_by as publishedBy",
        ])
        .where((eb) =>
          eb.or([eb("items.owner_id", "=", userId), eb("item_versions.published_by", "=", userId)]),
        )
        .orderBy("item_versions.published_at")
        .orderBy("item_versions.id")
        .limit(limit)
        .execute();
      const items = new Map<string, UserDataItem>();
      for (const row of rows) {
        const version: UserDataVersion = {
          version: row.version,
          publishedAt: fromDbDate(row.publishedAt),
          publishedByMe: row.publishedBy === userId,
        };
        const item = items.get(row.itemId);
        if (item) item.versions.push(version);
        else
          items.set(row.itemId, {
            name: `@${row.scope}/${row.name}`,
            workspace: row.workspace,
            type: row.type,
            owner: row.ownerId === userId,
            versions: [version],
          });
      }
      return { items: [...items.values()], versions: rows.length };
    },

    async submissions(userId, limit) {
      const rows = await db
        .selectFrom("submissions")
        .innerJoin("scopes", "scopes.id", "submissions.scope_id")
        .innerJoin("workspaces", "workspaces.id", "scopes.workspace_id")
        .select([
          "submissions.id as id",
          "submissions.name as name",
          "scopes.name as scope",
          "workspaces.name as workspace",
          "submissions.status as status",
          "submissions.created_at as createdAt",
          "submissions.submitted_at as submittedAt",
        ])
        .where("submissions.author_id", "=", userId)
        .orderBy("submissions.created_at")
        .orderBy("submissions.id")
        .limit(limit)
        .execute();
      const files = new Map<string, string[]>();
      const revisions = new Map<string, number>();
      for (const ids of chunks(rows.map((row) => row.id))) {
        const paths = await db
          .selectFrom("submission_files")
          .select(["submission_id", "path"])
          .where("submission_id", "in", ids)
          .orderBy("path")
          .execute();
        for (const { submission_id, path } of paths)
          files.set(submission_id, [...(files.get(submission_id) ?? []), path]);
        const numbers = await db
          .selectFrom("submission_revisions")
          .select(["submission_id", "number"])
          .where("submission_id", "in", ids)
          .execute();
        for (const { submission_id, number } of numbers)
          revisions.set(submission_id, Math.max(revisions.get(submission_id) ?? 0, number));
      }
      return rows.map((row) => ({
        name: `@${row.scope}/${row.name}`,
        workspace: row.workspace,
        status: row.status,
        createdAt: fromDbDate(row.createdAt),
        submittedAt: row.submittedAt ? fromDbDate(row.submittedAt) : null,
        revisions: revisions.get(row.id) ?? 0,
        files: files.get(row.id) ?? [],
      }));
    },

    async comments(userId, limit) {
      const rows = await db
        .selectFrom("review_events")
        .innerJoin("submissions", "submissions.id", "review_events.submission_id")
        .innerJoin("scopes", "scopes.id", "submissions.scope_id")
        .innerJoin("workspaces", "workspaces.id", "scopes.workspace_id")
        .select([
          "submissions.name as name",
          "scopes.name as scope",
          "workspaces.name as workspace",
          "review_events.kind as kind",
          "review_events.body as body",
          "review_events.created_at as at",
        ])
        .where("review_events.actor_id", "=", userId)
        .where("review_events.body", "is not", null)
        .orderBy("review_events.created_at")
        .orderBy("review_events.id")
        .limit(limit)
        .execute();
      // The reasons they gave for marking scan findings false positives (137), as `false_positive`.
      const dismissals = await db
        .selectFrom("scan_dismissals")
        .innerJoin("content_scans", "content_scans.id", "scan_dismissals.scan_id")
        .innerJoin("submission_revisions", "submission_revisions.id", "content_scans.revision_id")
        .innerJoin("submissions", "submissions.id", "submission_revisions.submission_id")
        .innerJoin("scopes", "scopes.id", "submissions.scope_id")
        .innerJoin("workspaces", "workspaces.id", "scopes.workspace_id")
        .select([
          "submissions.name as name",
          "scopes.name as scope",
          "workspaces.name as workspace",
          "scan_dismissals.reason as body",
          "scan_dismissals.kind as kind",
          "scan_dismissals.created_at as at",
          "scan_dismissals.id as id",
        ])
        .where("scan_dismissals.user_id", "=", userId)
        .orderBy("scan_dismissals.created_at")
        .orderBy("scan_dismissals.id")
        .limit(limit)
        .execute();
      return [
        ...rows.map((row) => ({
          submission: `@${row.scope}/${row.name}`,
          workspace: row.workspace,
          kind: row.kind as string,
          body: row.body,
          createdAt: fromDbDate(row.at),
        })),
        ...dismissals.map((row) => ({
          submission: `@${row.scope}/${row.name}`,
          workspace: row.workspace,
          kind: row.kind === "accepted" ? "accepted_risk" : "false_positive",
          body: row.body as string | null,
          createdAt: fromDbDate(row.at),
        })),
      ]
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .slice(0, limit);
    },

    async auditEvents(userId, limit) {
      const rows = await db
        .selectFrom("audit_log")
        .select([
          "created_at",
          "action",
          "actor_id",
          "target_type",
          "target_id",
          "ip_address",
          "request_id",
          "via",
          "user_agent",
          "workspace_id",
          "outcome",
          "metadata",
        ])
        .where((eb) =>
          eb.or([
            eb("actor_id", "=", userId),
            eb.and([eb("target_type", "=", "user"), eb("target_id", "=", userId)]),
          ]),
        )
        .orderBy("created_at")
        .orderBy("id")
        .limit(limit)
        .execute();
      return rows.map((row) => ({
        at: fromDbDate(row.created_at),
        action: row.action,
        as: row.actor_id === userId ? ("actor" as const) : ("target" as const),
        target: { type: row.target_type, id: row.target_id },
        // The address and client of whoever else acted on the person are theirs, not the person's.
        ipAddress: row.actor_id === userId ? row.ip_address : null,
        requestId: row.request_id,
        via: row.via,
        userAgent: row.actor_id === userId ? row.user_agent : null,
        workspaceId: row.workspace_id,
        outcome: row.outcome,
        metadata: decodeJson<AuditMetadata>(row.metadata),
      }));
    },

    async recordAudit(event, now) {
      await recordAudit(db, dialect, event, now);
    },
  };
};
