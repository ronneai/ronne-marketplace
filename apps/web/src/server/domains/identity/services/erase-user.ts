import { personalWorkspaceName } from "@ronneai/core";
import { retryOnDeadlock } from "../../../db/locks";
import { currentRequest, withRequestContext } from "../../../log";
import type { AuditMetadata } from "../../audit/models/audit-event";
import { renameLockedWorkspace } from "../../workspaces/services/workspaces";
import {
  CannotModifySelfError,
  EraseConfirmationError,
  ForbiddenError,
  LastRootError,
  UserErasedError,
  UserNotFoundError,
} from "../exceptions/errors";
import { requirePermission } from "../models/permissions";
import { erasedEmail, erasedName } from "../models/user";
import type { EraseRepository, PendingErasure } from "../repositories/erase-repository";
import type { Actor } from "./user-admin";

/**
 * Erasing a user (feature 103): the end of the account, which can't be undone. The person's email,
 * name and every credential go; what they did (items, versions, submitted submissions, reviews,
 * audit events) stays under the pseudonym `deleted-user-<id>`. One transaction with the user's
 * row locked (deadlocks retried, 113), then the audit log's rewrite of their email, inside the
 * transaction on PostgreSQL and SQLite and right after it on MySQL and MariaDB, where a long
 * rewrite would hold gap locks on `audit_log`; `user.erased` is recorded only once that's done.
 */
export type EraseDeps = {
  repo: EraseRepository;
  now?: () => Date;
  /** Rows per rewrite page, for tests; the default is kysely-audit-rewrite.ts's REWRITE_BATCH. */
  rewriteBatch?: number;
  /** Where the rewrite runs, for tests; the default is the repository's (the dialect's). */
  rewriteAfterCommit?: boolean;
};

/** What `user.erased` records: counts, and the personal workspace's fate; never the email or name. */
export type EraseCounts = {
  sessionsEnded: number;
  tokensDeleted: number;
  scimLinksDeleted: number;
  draftsDeleted: number;
  personalWorkspace: "renamed" | "deleted" | "none";
  requestsCancelled?: number;
  movesCancelled?: number;
  favoritesDeleted?: number;
  feedbackDeleted?: number;
  notificationsDeleted?: number;
  mailDeleted?: number;
};

export type EraseResult = EraseCounts & { eventsRewritten: number };

const now = (deps: Pick<EraseDeps, "now">) => (deps.now ?? (() => new Date()))();

/** The pseudonym's workspace name by 114's rule, the first one free. */
const freePersonalName = async (repo: EraseRepository, userId: string): Promise<string> => {
  for (let attempt = 0; ; attempt++) {
    const name = personalWorkspaceName(erasedEmail(userId), attempt);
    if (!(await repo.workspaces.findByName(name))) return name;
  }
};

/**
 * Records `user.erased` once the rewrite is done and the erasure's row is gone. Returns the count
 * the event recorded, or null when another finish got there first (a retry and the job can't both
 * record it).
 *
 * The event's actor is the root who started the erasure; the address and client (166) are
 * recorded only when that root finishes it too. Another root's Retry would otherwise put their
 * address and browser on the first root's event, and so in the first root's data download (104).
 */
const finish = async (
  repo: EraseRepository,
  erasure: Pick<PendingErasure, "userId" | "counts" | "actorId">,
  via: "web" | "retry" | "job",
  by: { id: string | null; ip: string | null },
  at: Date,
): Promise<number | null> => {
  const done = await repo.deleteErasure(erasure.userId);
  if (!done) return null;
  const metadata: AuditMetadata = {
    ...erasure.counts,
    eventsRewritten: done.eventsRewritten,
    ...(via === "web" ? {} : { via }),
  };
  const theirs = by.id !== null && by.id === erasure.actorId;
  const record = () =>
    repo.recordAudit(
      {
        actorId: erasure.actorId,
        action: "user.erased",
        target: { type: "user", id: erasure.userId },
        metadata,
        ipAddress: theirs ? by.ip : null,
      },
      at,
    );
  // The request's ID and channel stay: they say what recorded it, and aren't anyone's.
  const request = currentRequest();
  await (theirs || !request?.userAgent
    ? record()
    : withRequestContext({ ...request, userAgent: null }, record));
  return done.eventsRewritten;
};

/**
 * One attempt at the rewrite, its progress kept on the erasure's row page by page: the account's
 * current address in every event, then each earlier one (197) in the events up to when it left the
 * account. The earlier ones are read again on each attempt from the `user.email_changed` events
 * still naming them, so an attempt that stopped halfway resumes with the addresses left.
 */
const rewrite = async (
  deps: EraseDeps,
  repo: EraseRepository,
  erasure: Pick<PendingErasure, "userId" | "email">,
): Promise<void> => {
  const replacement = erasedEmail(erasure.userId);
  const one = async (email: string, until?: Date | string) => {
    let kept = 0;
    await repo.rewriteEmail(
      { userId: erasure.userId, email, replacement, ...(until === undefined ? {} : { until }) },
      {
        batch: deps.rewriteBatch,
        onBatch: async (done) => {
          await repo.addRewritten(erasure.userId, done - kept);
          kept = done;
        },
      },
    );
  };
  await one(erasure.email);
  for (const earlier of await repo.earlierEmails(erasure.userId, erasure.email))
    await one(earlier.email, earlier.leftAt);
};

/**
 * Erases the account: root only (`users.manage`), never the actor's own, never the last enabled
 * root, never twice. The transaction holds the roots' rows and the actor's (059), then the
 * target's, and checks the actor is still a root and the target still erasable. The dialog's
 * typed email (`confirm`) must be the account's, compared with the locked row, so a request with
 * a stale or forged id erases nothing.
 */
export const eraseUser = async (
  deps: EraseDeps,
  actor: Actor,
  userId: string,
  options: { confirm?: string } = {},
): Promise<EraseResult> => {
  requirePermission(actor.user, "users.manage");
  if (userId === actor.user?.id) throw new CannotModifySelfError();
  const confirm = options.confirm === undefined ? undefined : options.confirm.trim().toLowerCase();
  const at = now(deps);
  const afterCommit = deps.rewriteAfterCommit ?? deps.repo.rewritesAfterCommit;

  const erasure = await retryOnDeadlock(() =>
    deps.repo.transaction(async (repo): Promise<PendingErasure & { rewritten: number | null }> => {
      const actorId = actor.user?.id;
      if (!actorId) throw new ForbiddenError("users.manage");
      await repo.identity.lockRoots(actorId);
      requirePermission(await repo.identity.findActiveUser(actorId), "users.manage");
      const target = await repo.lockUser(userId);
      if (!target) throw new UserNotFoundError();
      if (target.erasedAt) throw new UserErasedError();
      if (confirm !== undefined && confirm !== target.email) throw new EraseConfirmationError();

      const pseudonym = { email: erasedEmail(userId), name: erasedName(userId) };
      await repo.anonymizeUser(userId, pseudonym, at);
      // A root's role went with the row: the instance must still have an enabled root (059).
      if (target.role === "root" && (await repo.identity.countActiveRoots()) === 0)
        throw new LastRootError();
      await repo.deleteCredentials(userId, target.email);
      const sessionsEnded = await repo.identity.deleteSessions(userId);
      const tokensDeleted = await repo.deleteAccessTokens(userId);
      await repo.deleteDeviceGrants(userId);
      const scimLinksDeleted = await repo.deleteScimRows(userId);
      await repo.deleteMemberships(userId);
      const favoritesDeleted = await repo.deleteFavorites(userId);
      await repo.deleteOnboarding(userId);
      // Self-registration's rows (190): terms accepted, codes, a sign-up waiting at the address.
      await repo.deleteSignUpData(userId, target.email);
      const feedbackDeleted = await repo.deleteFeedback(userId);
      const notificationsDeleted = await repo.deleteNotifications(userId);
      // Their emails (189), queued or not: nothing is sent once the account is erased.
      const mailDeleted = await repo.deleteMail(userId);
      const requestsCancelled = await repo.identity.cancelAccessRequests(userId, at);
      // Their scope moves (115) and item moves (134): one count of move requests.
      const movesCancelled =
        (await repo.cancelScopeMoves(userId, at)) + (await repo.cancelItemMoves(userId, at));
      const draftsDeleted = await repo.deleteDrafts(userId);

      let personalWorkspace: EraseCounts["personalWorkspace"] = "none";
      const personal = await repo.personalWorkspace(userId);
      if (personal) {
        await repo.workspaces.lockWorkspace(personal.id);
        if (await repo.holdsRecord(personal.id)) {
          const workspace = await repo.workspaces.findById(personal.id);
          if (workspace) {
            await repo.workspaces.lockOpenWorkIn(workspace.id);
            await repo.workspaces.lockItemsIn(workspace.id);
            const to = await freePersonalName(repo, userId);
            await renameLockedWorkspace(repo.workspaces, actor, workspace, to, at);
          }
          personalWorkspace = "renamed";
        } else {
          await repo.deleteEmptyWorkspace(personal.id);
          personalWorkspace = "deleted";
        }
      }
      await repo.clearAuditIps(userId);

      const counts: EraseCounts = {
        sessionsEnded,
        tokensDeleted,
        scimLinksDeleted,
        draftsDeleted,
        personalWorkspace,
        ...(requestsCancelled > 0 ? { requestsCancelled } : {}),
        ...(movesCancelled > 0 ? { movesCancelled } : {}),
        ...(favoritesDeleted > 0 ? { favoritesDeleted } : {}),
        ...(feedbackDeleted > 0 ? { feedbackDeleted } : {}),
        ...(notificationsDeleted > 0 ? { notificationsDeleted } : {}),
        ...(mailDeleted > 0 ? { mailDeleted } : {}),
      };
      const row: PendingErasure = {
        userId,
        email: target.email,
        counts,
        eventsRewritten: 0,
        actorId,
        startedAt: at,
      };
      await repo.insertErasure(row);
      if (afterCommit) return { ...row, rewritten: null };
      await rewrite(deps, repo, row);
      return {
        ...row,
        rewritten: await finish(repo, row, "web", { id: actor.user?.id ?? null, ip: actor.ip }, at),
      };
    }),
  );

  const counts = erasure.counts as EraseCounts;
  if (erasure.rewritten !== null) return { ...counts, eventsRewritten: erasure.rewritten };
  // MySQL and MariaDB: the rewrite in short transactions of its own, then the event. A failure
  // here leaves the row for the Privacy tab's Retry and the retention job.
  await rewrite(deps, deps.repo, erasure);
  const rewritten = await deps.repo.transaction((repo) =>
    finish(repo, erasure, "web", { id: actor.user?.id ?? null, ip: actor.ip }, now(deps)),
  );
  return { ...counts, eventsRewritten: rewritten ?? 0 };
};

/** The erasures whose rewrite isn't done, for the Privacy tab (root only). */
export const pendingErasures = async (
  deps: Pick<EraseDeps, "repo">,
  actor: Actor,
): Promise<{ userId: string; startedAt: Date }[]> => {
  requirePermission(actor.user, "users.manage");
  return (await deps.repo.pendingErasures()).map(({ userId, startedAt }) => ({
    userId,
    startedAt,
  }));
};

/**
 * Finishes every pending erasure: the rewrite, then `user.erased` (with `via`). From the Privacy
 * tab's Retry (`actor` a root) or the retention job (102; no actor). Returns how many finished.
 */
export const finishErasures = async (
  deps: EraseDeps,
  via: { actor: Actor } | { job: true },
): Promise<number> => {
  if ("actor" in via) requirePermission(via.actor.user, "users.manage");
  let finished = 0;
  for (const erasure of await deps.repo.pendingErasures()) {
    await rewrite(deps, deps.repo, erasure);
    const done = await deps.repo.transaction((repo) =>
      finish(
        repo,
        erasure,
        "actor" in via ? "retry" : "job",
        "actor" in via
          ? { id: via.actor.user?.id ?? null, ip: via.actor.ip }
          : { id: null, ip: null },
        now(deps),
      ),
    );
    if (done !== null) finished++;
  }
  return finished;
};
