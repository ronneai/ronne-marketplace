import { loadConfig } from "../../../config";
import { jobsOff, SCHEDULED_JOBS } from "../../../jobs/scheduler";
import { getStorage } from "../../../storage";
import { getCurrentUser } from "../../identity/actions/session";
import { type AppAuth, getAppAuth } from "../../identity/repositories/auth-instance";
import { kyselySystemRepository } from "../repositories/kysely-system-repository";
import { readDatabase } from "../services/readers/database";
import { readHost } from "../services/readers/host";
import { readInstance } from "../services/readers/instance";
import { readJobs } from "../services/readers/jobs";
import { readStorage } from "../services/readers/storage";
import { createSystemLimiter } from "../services/system-limiter";
import * as service from "../services/system-status";

export type { SystemStatus } from "../models/system-status";

/**
 * Admin › System (202), for root: the page's data, read now. Thin: the service checks the
 * permission and the limit, and reads each panel through its reader.
 */
export const systemStatus = async (headers: Headers, app: AppAuth = getAppAuth()) => {
  const repo = kyselySystemRepository(app.db, app.dialect);
  const config = loadConfig();
  return service.systemStatus(
    {
      readers: {
        instance: () => readInstance(),
        host: () => readHost(),
        database: () => readDatabase(repo),
        storage: () => readStorage(getStorage(), repo, config.storagePath),
        jobs: () => readJobs(repo, SCHEDULED_JOBS, jobsOff(config.jobs)),
      },
      limiter: createSystemLimiter(app.rateLimits),
    },
    { user: await getCurrentUser(headers, app) },
  );
};
