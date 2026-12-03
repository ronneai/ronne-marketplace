import type { MailLastStatus } from "../../../mail/models/mail-settings";

const HOUR_MS = 60 * 60 * 1000;

/** What the API mail providers show instead of a probe (203): their APIs need a key. */
export type MailApiState = {
  queued: number;
  failedLastHour: number;
  /** The last test's or delivery's result: a category and a time, never an address. */
  last: MailLastStatus | null;
  /** No failures in the last hour. */
  ok: boolean;
};

export type MailApiReaders = {
  outbox: { health: (since: Date) => Promise<{ queued: number; failedSince: number }> };
  lastStatus: () => Promise<MailLastStatus | null>;
  now?: () => Date;
};

/** The outbox as it is now, from the database alone: no network and no secret is touched. */
export const readMailApi = async ({
  outbox,
  lastStatus,
  now = () => new Date(),
}: MailApiReaders): Promise<MailApiState> => {
  const [counts, last] = await Promise.all([
    outbox.health(new Date(now().getTime() - HOUR_MS)),
    lastStatus(),
  ]);
  return {
    queued: counts.queued,
    failedLastHour: counts.failedSince,
    last,
    ok: counts.failedSince === 0,
  };
};
