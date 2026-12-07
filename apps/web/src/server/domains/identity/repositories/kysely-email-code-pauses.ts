import type { Db } from "../../../db/create-db";
import { toDbDate } from "../../../db/dates";
import { forUpdate, retryOnDeadlock, writeTransaction } from "../../../db/locks";
import type { DatabaseDialect } from "../../../db/url";
import { EMAIL_CODE_PAUSE_KEEP_MS, emailCodePausedUntil, emailHmac } from "../models/email-code";

/** A guess counted as wrong until it's known to be right (`release`). */
export type CodeGuess = { addressHmac: string; at: string };

export type CodeGuessClaim = { ok: true; guess: CodeGuess } | { ok: false; until: Date };

/**
 * The wrong codes typed for one address at sign-up and email change (209). Every guess is counted
 * as wrong before its code is checked (`claim`, under the address's row lock, so guesses at once
 * are counted one after another and none passes the 20th), and taken back once it proves right or
 * never reached a code (`release`). Only the address's HMAC is kept, as `email_codes` keeps it.
 * Each method runs its own transaction: call them outside any other.
 */
export interface EmailCodePauses {
  /** When codes to the address are paused until, or null: what a send checks. */
  pausedUntil(email: string, now: Date): Promise<Date | null>;
  /** Counts a guess for the address as wrong, unless codes to it are paused. */
  claim(email: string, now: Date): Promise<CodeGuessClaim>;
  /** Takes a claimed guess back: it was right, or it was never checked against a code. */
  release(guess: CodeGuess, now: Date): Promise<void>;
}

/** The kept times, oldest first, without those older than two days before `now`. */
const recent = (stored: string | null | undefined, now: Date): string[] => {
  let times: unknown;
  try {
    times = JSON.parse(stored ?? "[]");
  } catch {
    times = [];
  }
  if (!Array.isArray(times)) return [];
  const since = now.getTime() - EMAIL_CODE_PAUSE_KEEP_MS;
  return times
    .filter((t): t is string => typeof t === "string" && Date.parse(t) > since)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
};

const pausedAt = (times: readonly string[], now: Date) =>
  emailCodePausedUntil(
    times.map((t) => new Date(t)),
    now,
  );

/** The latest time plus two days: the purge deletes the row a day after that. */
const expiry = (times: readonly string[], now: Date) =>
  new Date(Math.max(now.getTime(), ...times.map((t) => Date.parse(t))) + EMAIL_CODE_PAUSE_KEEP_MS);

/** How many times a claim makes the row and locks it again: only the purge deletes one meanwhile. */
const ROW_ATTEMPTS = 5;

export const kyselyEmailCodePauses = (
  db: Db,
  dialect: DatabaseDialect,
  authSecret: string,
): EmailCodePauses => {
  const at = (date: Date) => toDbDate(date, dialect);

  /** Runs `work` on the address's locked row, making it first when it's missing. */
  const locked = async <T>(
    addressHmac: string,
    now: Date,
    work: (trx: Db, times: string[]) => Promise<T>,
    missing?: T,
  ): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      const result = await retryOnDeadlock(() =>
        writeTransaction(db, dialect, async (trx) => {
          const row = await forUpdate(
            trx
              .selectFrom("email_code_pauses")
              .select(["wrong_times"])
              .where("id", "=", addressHmac),
            dialect,
          ).executeTakeFirst();
          if (!row) return MISSING;
          return work(trx, recent(row.wrong_times, now));
        }),
      );
      if (result !== MISSING) return result as T;
      // Nothing to take back from a row the purge deleted.
      if (missing !== undefined) return missing;
      if (attempt >= ROW_ATTEMPTS)
        throw new Error(
          "The address's code pause row kept disappearing before it could be locked.",
        );
      // In its own statement, before the transaction: a row that doesn't exist can't be locked.
      // MariaDB can end the insert as a deadlock against a claim holding the row; it's one
      // statement that changed nothing, so it runs again.
      await retryOnDeadlock(() => {
        const insert = db.insertInto("email_code_pauses").values({
          id: addressHmac,
          wrong_times: "[]",
          expires_at: at(new Date(now.getTime() + EMAIL_CODE_PAUSE_KEEP_MS)),
        });
        return (
          dialect === "mysql"
            ? insert.ignore()
            : insert.onConflict((oc) => oc.column("id").doNothing())
        ).execute();
      });
    }
  };

  const write = (trx: Db, addressHmac: string, times: string[], now: Date) =>
    trx
      .updateTable("email_code_pauses")
      .set({ wrong_times: JSON.stringify(times), expires_at: at(expiry(times, now)) })
      .where("id", "=", addressHmac)
      .execute();

  return {
    async pausedUntil(email, now) {
      const row = await db
        .selectFrom("email_code_pauses")
        .select(["wrong_times"])
        .where("id", "=", emailHmac(authSecret, email))
        .executeTakeFirst();
      return row ? pausedAt(recent(row.wrong_times, now), now) : null;
    },

    async claim(email, now) {
      const addressHmac = emailHmac(authSecret, email);
      return locked(addressHmac, now, async (trx, times): Promise<CodeGuessClaim> => {
        const until = pausedAt(times, now);
        if (until) return { ok: false, until };
        const guess = { addressHmac, at: now.toISOString() };
        await write(trx, addressHmac, [...times, guess.at], now);
        return { ok: true, guess };
      });
    },

    async release(guess, now) {
      await locked(
        guess.addressHmac,
        now,
        async (trx, times) => {
          const index = times.lastIndexOf(guess.at);
          if (index < 0) return false;
          await write(
            trx,
            guess.addressHmac,
            times.filter((_, i) => i !== index),
            now,
          );
          return true;
        },
        false,
      );
    },
  };
};

const MISSING = Symbol("missing row");
