import { SystemStatusLimitError } from "@/server/domains/operations/exceptions/errors";
import type { SystemStatus } from "@/server/domains/operations/models/system-status";
import type { SystemRead } from "./types";

/**
 * What Refresh gets back (202): the status, or for reading too often how long to wait, as an answer
 * the page turns into words. The permission's refusal and any other error go on as errors.
 */
export const toSystemRead = async (read: () => Promise<SystemStatus>): Promise<SystemRead> => {
  try {
    return { ok: true, status: await read() };
  } catch (error) {
    if (error instanceof SystemStatusLimitError)
      return { ok: false, reason: "too_many", retryAfterSeconds: error.retryAfterSeconds };
    throw error;
  }
};
