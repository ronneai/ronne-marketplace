import { describeServer } from "../../../../setup/server-name";
import type { DatabasePanel } from "../../models/system-status";
import type { SystemRepository } from "../../repositories/system-repository";

/**
 * Database (202): the server and its version, one round trip's latency (the version query, timed),
 * the migrations applied, and the size when the database tells it. Never the URL or its credentials.
 */
export const readDatabase = async (
  repo: SystemRepository,
  clock: () => number = () => performance.now(),
): Promise<DatabasePanel> => {
  const started = clock();
  const version = await repo.serverVersion();
  const latencyMs = Math.max(0, clock() - started);
  const [migrations, sizeBytes] = await Promise.all([
    repo.migrations(),
    // A refused size query isn't a failed panel: the size is "Not reported".
    repo.size().catch(() => null),
  ]);
  return {
    dialect: repo.dialect,
    server:
      repo.dialect === "sqlite"
        ? `${describeServer({ dialect: "sqlite", serverVersion: version })} ${version}`.trim()
        : describeServer({ dialect: repo.dialect, serverVersion: version }),
    latencyMs,
    migrations,
    sizeBytes,
  };
};
