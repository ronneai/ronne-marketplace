import type { JobsPanel } from "../../models/system-status";
import type { SystemRepository } from "../../repositories/system-repository";

/** Jobs (202): each scheduled job's last run, and whether RONNE_JOBS turned the scheduler off. */
export const readJobs = async (
  repo: Pick<SystemRepository, "jobStatus">,
  names: readonly string[],
  schedulerOff: boolean,
): Promise<JobsPanel> => ({
  schedulerOff,
  jobs: await Promise.all(
    names.map(async (name) => {
      const status = await repo.jobStatus(name);
      return {
        name,
        lastRunAt: status.lastRunAt?.toISOString() ?? null,
        lastResult: status.lastResult,
        running: status.running,
      };
    }),
  ),
});
