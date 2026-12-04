import type { PackageFile } from "@ronneai/core";
import type { Logger } from "../../../log";
import { bodyPathOf } from "../../items/models/body-path";
import type { SearchText } from "../models/search-text";
import type {
  SearchTextRepository,
  VersionWithoutText,
} from "../repositories/search-text-repository";
import { searchText } from "./search-text";

/** Versions per batch (SPEC.md): one short transaction each. */
export const BACKFILL_BATCH = 50;
/** A progress line every this many batches. */
const PROGRESS_EVERY = 20;

const EMPTY: SearchText = { files: [], filesIndexed: 0, filesSkipped: 0, truncated: false };

export type BackfillDeps = {
  texts: SearchTextRepository;
  /** The version's files from its package, checked against its sha256; null when missing or damaged. */
  files: (version: VersionWithoutText) => Promise<readonly PackageFile[] | null>;
  maxBytes: number;
  log: Logger;
  now: () => number;
  /** Lets other work run between batches. */
  pause: () => Promise<void>;
};

/**
 * Gives every version published before 144 its `search_texts` row, from its package (feature 144),
 * in batches of 50, each written with a catalogue revision raise so the index picks the contents
 * up. It always takes the versions still without a row, so a restart goes on where it stopped and
 * two processes at once only write some rows twice (an upsert, the same text). A package that's
 * missing or damaged gets an empty row and a warning, so it isn't tried forever. Returns how many
 * rows it wrote.
 */
export const backfillSearchTexts = async (deps: BackfillDeps): Promise<number> => {
  const left = await deps.texts.countWithoutText();
  if (left === 0) return 0;
  const started = deps.now();
  deps.log.event("search.backfill_started", { left });
  let done = 0;
  let batches = 0;
  try {
    for (;;) {
      const batch = await deps.texts.versionsWithoutText(BACKFILL_BATCH);
      if (batch.length === 0) break;
      const rows: { versionId: string; text: SearchText }[] = [];
      for (const version of batch) {
        const files = await deps.files(version).catch(() => null);
        if (!files) deps.log.event("search.backfill_unreadable", { versionId: version.id });
        rows.push({
          versionId: version.id,
          text: files
            ? searchText(files, bodyPathOf(version.manifest, version.type), deps.maxBytes)
            : EMPTY,
        });
      }
      await deps.texts.putBatch(rows, new Date(deps.now()));
      done += rows.length;
      batches += 1;
      if (batches % PROGRESS_EVERY === 0)
        deps.log.event("search.backfill_progress", { done, left: Math.max(left - done, 0) });
      await deps.pause();
    }
  } catch (error) {
    deps.log.event("search.backfill_failed", { err: error, done });
    return done;
  }
  deps.log.event("search.backfill_finished", { done, ms: deps.now() - started });
  return done;
};
