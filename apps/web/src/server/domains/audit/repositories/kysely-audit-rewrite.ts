import { type Expression, type ExpressionBuilder, type Kysely, type SqlBool, sql } from "kysely";
import { fromDbDate } from "../../../db/dates";
import { decodeJson, encodeJson } from "../../../db/json";
import type { Database } from "../../../db/schema";
import { escapeLike, LIKE_ESCAPE } from "../../../db/search";
import type { DatabaseDialect } from "../../../db/url";
import type { AuditMetadataValue } from "../models/audit-event";

/**
 * The one kind of change an erasure (feature 103) makes to the audit log, which is otherwise
 * insert-only (007; this file is on the guard test's allowlist): the events stay, but the person
 * leaves them. Their IP address and client (the user agent, 166) go from every event they acted in
 * or were the target of, now rather than at the retention's age (102), and their email, wherever an event's metadata holds
 * it as a value (`user.created`, `user.updated`'s relink, `auth.sign_in_failed`, SCIM's), becomes
 * the pseudonym's. Nothing else in a row changes, and no row is ever deleted.
 */
export const REWRITE_BATCH = 500;

/**
 * One address's time on the account (197): the events after `after` (exclusive) and up to `until`
 * (inclusive) that name it are the account's. Left out, a bound is open.
 */
export type AddressStay = { email: string; after?: Date; until?: Date };

export type EmailRewrite = {
  userId: string;
  /** Every address the account had, with when; the current one last. Stored normalised. */
  stays: AddressStay[];
  /** The pseudonym's address that takes their place. */
  replacement: string;
};

export type RewriteOptions = {
  /** Rows per page; the default is REWRITE_BATCH. */
  batch?: number;
  /**
   * Runs one page's read and writes: in the caller's transaction (an identity function), or in
   * a short transaction of its own on MySQL after the main one committed (103's edge case).
   */
  inBatch: <T>(work: (db: Kysely<Database>) => Promise<T>) => Promise<T>;
  /** Called after every page that changed rows, with the rows changed so far. */
  onBatch?: (done: number) => Promise<void> | void;
};

type Db = Kysely<Database>;

/**
 * Clears `ip_address` and `user_agent` (166) on every event the user acted in or was the target
 * of. Returns how many rows changed.
 */
export const clearAuditIpsOf = async (db: Db, userId: string): Promise<number> => {
  const result = await db
    .updateTable("audit_log")
    .set({ ip_address: null, user_agent: null })
    .where((eb) => eb.or([eb("ip_address", "is not", null), eb("user_agent", "is not", null)]))
    .where((eb) =>
      eb.or([
        eb("actor_id", "=", userId),
        eb.and([eb("target_type", "=", "user"), eb("target_id", "=", userId)]),
      ]),
    )
    .executeTakeFirst();
  return Number(result.numUpdatedRows);
};

/** Every string equal to one of the addresses (any case, as the databases match it), at any depth, replaced. */
const replaced = (
  value: AuditMetadataValue,
  emails: ReadonlySet<string>,
  replacement: string,
): { value: AuditMetadataValue; changed: boolean } => {
  if (typeof value === "string")
    return emails.has(value.toLowerCase())
      ? { value: replacement, changed: true }
      : { value, changed: false };
  if (Array.isArray(value)) {
    let changed = false;
    const items = value.map((item) => {
      const r = replaced(item, emails, replacement);
      changed ||= r.changed;
      return r.value;
    });
    return { value: items, changed };
  }
  if (value !== null && typeof value === "object") {
    let changed = false;
    const entries = Object.entries(value).map(([key, nested]) => {
      const r = replaced(nested, emails, replacement);
      changed ||= r.changed;
      return [key, r.value] as const;
    });
    return { value: Object.fromEntries(entries), changed };
  }
  return { value, changed: false };
};

/** The last row a page read, so the next page starts after it (`created_at`, then `id`). */
type Cursor = { createdAt: Date | string; id: string };

/**
 * Rewrites the account's addresses in the metadata of the events that hold them, each row once:
 *
 * 1. The events found by a LIKE for any of the addresses as a JSON string value (`"<address>"`, so
 *    a longer address that contains one never matches), and those whose target is the user. An
 *    event about the user loses all of its addresses; any other event, an address only when the
 *    event falls in that address's stay, so another account that had it before or after keeps it
 *    in its own events (197).
 * 2. Then the account's own `user.email_changed` events, which say when each address came and
 *    went: kept readable until last, so an erasure stopped halfway finds the same stays again.
 *
 * Each page walks a keyset past every row read, changed or not. Returns how many rows changed.
 * Idempotent: once rewritten, nothing matches.
 */
export const rewriteErasedEmail = async (
  job: EmailRewrite,
  options: RewriteOptions,
): Promise<number> => {
  const batch = options.batch ?? REWRITE_BATCH;
  const stays = job.stays.map((stay) => ({ ...stay, email: stay.email.toLowerCase() }));
  const emails = new Set(stays.map((stay) => stay.email));
  if (emails.size === 0) return 0;
  // Each address as JSON text, so the match is a whole string value; `!` escapes LIKE's wildcards
  // (`_` is one, and an address may hold it), and the query says so.
  const holds = [...emails].map(
    (email) =>
      sql<SqlBool>`${sql.ref("metadata")} like ${`%${escapeLike(encodeJson(email))}%`} escape ${sql.lit(LIKE_ESCAPE)}`,
  );
  const ownChange = (eb: ExpressionBuilder<Database, "audit_log">) =>
    eb.and([
      eb("action", "=", "user.email_changed"),
      eb("target_type", "=", "user"),
      eb("target_id", "=", job.userId),
    ]);
  const aboutUser = (target: string | null, targetId: string | null) =>
    target === "user" && targetId === job.userId;
  /** The addresses an event loses: all of them when it's about the user, else those it fell in. */
  const toReplace = (row: {
    created_at: Date | string;
    target_type: string | null;
    target_id: string | null;
  }) => {
    if (aboutUser(row.target_type, row.target_id)) return emails;
    const at = (fromDbDate(row.created_at) as Date).getTime();
    return new Set(
      stays
        .filter(
          (stay) =>
            (stay.after === undefined || at > stay.after.getTime()) &&
            (stay.until === undefined || at <= stay.until.getTime()),
        )
        .map((stay) => stay.email),
    );
  };
  let total = 0;
  const walk = async (
    which: (eb: ExpressionBuilder<Database, "audit_log">) => Expression<SqlBool>,
  ) => {
    let after: Cursor | null = null;
    for (;;) {
      const { changed, read, last } = await options.inBatch(async (trx) => {
        let query = trx
          .selectFrom("audit_log")
          .select(["id", "metadata", "created_at", "target_type", "target_id"])
          .where(which);
        if (after) {
          const from: Cursor = after;
          query = query.where((eb) =>
            eb.or([
              eb("created_at", ">", from.createdAt),
              eb.and([eb("created_at", "=", from.createdAt), eb("id", ">", from.id)]),
            ]),
          );
        }
        const rows = await query.orderBy("created_at").orderBy("id").limit(batch).execute();
        let changed = 0;
        for (const row of rows) {
          const set = toReplace(row);
          if (set.size === 0) continue;
          const r = replaced(decodeJson<AuditMetadataValue>(row.metadata), set, job.replacement);
          if (!r.changed) continue;
          await trx
            .updateTable("audit_log")
            .set({ metadata: encodeJson(r.value) })
            .where("id", "=", row.id)
            .execute();
          changed++;
        }
        const lastRow = rows.at(-1);
        return {
          changed,
          read: rows.length,
          last: lastRow ? { createdAt: lastRow.created_at, id: lastRow.id } : undefined,
        };
      });
      total += changed;
      if (changed > 0) await options.onBatch?.(total);
      if (read < batch || !last) return;
      // A page that ends where the last one did would be read for ever: a bug, not a state.
      if (after && last.id === after.id && String(last.createdAt) === String(after.createdAt))
        throw new Error("The erasure's rewrite page didn't advance past its last row");
      after = last;
    }
  };
  await walk((eb) =>
    eb.and([
      eb.or([...holds, eb.and([eb("target_type", "=", "user"), eb("target_id", "=", job.userId)])]),
      eb.not(ownChange(eb)),
    ]),
  );
  await walk(ownChange);
  return total;
};

/** Whether `dialect` runs the rewrite after the main transaction (103's MySQL edge case). */
export const rewritesAfterCommit = (dialect: DatabaseDialect): boolean => dialect === "mysql";
