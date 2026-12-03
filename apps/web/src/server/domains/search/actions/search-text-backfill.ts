import { logger } from "../../../log";
import { getStorage, type StorageAdapter } from "../../../storage";
import { type AppAuth, getAppAuthIfConfigured } from "../../identity/repositories/auth-instance";
import { artifactFiles } from "../../items/services/artifact-files";
import { kyselySearchTextRepository } from "../repositories/kysely-search-text-repository";
import { backfillSearchTexts } from "../services/search-text-backfill";
import { searchContentsSettings } from "./contents-settings";

// One backfill at a time per database a process serves; another process may run its own.
const store = globalThis as typeof globalThis & {
  __ronneSearchBackfill?: WeakMap<AppAuth["db"], Promise<number>>;
};

/** Runs `app`'s backfill (144), or joins the one running; resolves to the rows written. */
export const runSearchBackfill = (
  app: AppAuth,
  storage: StorageAdapter = getStorage(),
): Promise<number> => {
  store.__ronneSearchBackfill ??= new WeakMap();
  const running = store.__ronneSearchBackfill.get(app.db);
  if (running) return running;
  const run = backfillSearchTexts({
    texts: kyselySearchTextRepository(app.db, app.dialect),
    files: (version) => artifactFiles({ storage }, version),
    maxBytes: searchContentsSettings().maxBytes,
    log: logger.child({ domain: "search" }),
    now: Date.now,
    pause: () => new Promise((resolve) => setImmediate(resolve)),
  }).finally(() => store.__ronneSearchBackfill?.delete(app.db));
  store.__ronneSearchBackfill.set(app.db, run);
  return run;
};

/** At start, once set up (144): in the background, after which nothing is left to do. */
export const startSearchBackfill = async (): Promise<void> => {
  const app = getAppAuthIfConfigured();
  if (app) await runSearchBackfill(app);
};
