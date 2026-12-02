import type { SystemStatus } from "@/server/domains/operations/models/system-status";

/** What the page's refresh gets back: the status, or how long to wait when it read too often. */
export type SystemRead =
  | { ok: true; status: SystemStatus }
  | { ok: false; reason: "too_many"; retryAfterSeconds: number };
