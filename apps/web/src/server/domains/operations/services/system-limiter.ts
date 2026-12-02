import {
  createRateLimiter,
  type RateLimitDecision,
  type RateLimitStore,
} from "../../../rate-limit/rate-limiter";

export const SYSTEM_READS_PER_MINUTE = 30;

export type SystemLimiter = { consume: (userId: string) => Promise<RateLimitDecision> };

/**
 * Counts reads of Admin › System per person, 30 a minute, in the instance's database (109), so
 * every replica shares the count. Opening the page, Refresh and its slow refresh all count.
 */
export const createSystemLimiter = (store: RateLimitStore, now?: () => number): SystemLimiter => {
  const limiter = createRateLimiter({
    store,
    name: "system-status",
    max: SYSTEM_READS_PER_MINUTE,
    windowMs: 60_000,
    now,
  });
  return { consume: (userId) => limiter.consume([`system:${userId}`]) };
};
