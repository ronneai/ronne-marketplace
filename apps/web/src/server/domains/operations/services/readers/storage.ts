import type { StorageAdapter } from "../../../../storage";
import type { StoragePanel } from "../../models/system-status";
import type { SystemRepository } from "../../repositories/system-repository";

/**
 * Storage (202): whether it takes writes (`check()`, as the health endpoint asks), the space left
 * on its disk when the adapter reports it, and what the published versions take, from the database
 * (never a walk of the disk).
 */
export const readStorage = async (
  storage: StorageAdapter,
  repo: Pick<SystemRepository, "publishedVersions">,
  path: string,
): Promise<StoragePanel> => {
  const [writable, space, published] = await Promise.all([
    storage.check().then(
      () => true,
      () => false,
    ),
    storage.usage ? storage.usage().catch(() => null) : Promise.resolve(null),
    repo.publishedVersions(),
  ]);
  return { kind: "local", path, writable, space, published };
};
