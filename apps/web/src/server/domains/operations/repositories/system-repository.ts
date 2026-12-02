import type { DatabaseDialect } from "../../../db/url";
import type { JobStatus } from "../../../jobs/run-job";

/** What Admin › System reads from the database (202). */
export interface SystemRepository {
  readonly dialect: DatabaseDialect;
  /** The server's version string (`serverVersion`); also the round trip the panel times. */
  serverVersion(): Promise<string>;
  /** Bytes, or null when the database won't say. */
  size(): Promise<number | null>;
  /** How many migrations ran, and the newest one's name. */
  migrations(): Promise<{ applied: number; latest: string | null }>;
  /** Published versions: how many, and the bytes recorded for their artifacts. */
  publishedVersions(): Promise<{ versions: number; bytes: number }>;
  /** A scheduled job's last run (`jobStatus`). */
  jobStatus(name: string): Promise<JobStatus>;
}
