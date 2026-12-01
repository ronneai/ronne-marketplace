import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

/** The folder under the data directory where imports fetch, one subfolder per run (154). */
export const IMPORTS_FOLDER = "imports-tmp";

/** A run takes minutes at most: a folder older than this is one a crash or a restart left. */
export const IMPORT_FOLDER_MAX_AGE_MS = 60 * 60_000;

/**
 * Removes what imports left behind (154): a run deletes its own git folder whatever happens, so a
 * folder under `<dataDir>/imports-tmp` older than an hour is from a run a crash or a restart cut
 * short. Run at start and before each fetch, so every runtime cleans, and a younger folder (another
 * replica's run, sharing the data folder) is left alone. Only node's file system: the start script
 * loads it without the rest of the app.
 */
export const cleanImportFolders = async (
  dataDir: string,
  now: number = Date.now(),
): Promise<number> => {
  const root = join(dataDir, IMPORTS_FOLDER);
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    const path = join(root, name);
    try {
      if (now - (await stat(path)).mtimeMs < IMPORT_FOLDER_MAX_AGE_MS) continue;
    } catch {
      continue;
    }
    await rm(path, { recursive: true, force: true });
    removed += 1;
  }
  return removed;
};
