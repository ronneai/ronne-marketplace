import { loadConfig } from "../../../config";
import { type ContentsSettings, contentsSettings } from "../models/search-text";

let read: ContentsSettings | null = null;

/**
 * `RONNE_SEARCH_CONTENTS` and `RONNE_SEARCH_CONTENTS_MAX_KIB` (feature 144), read once per process:
 * like the operator's other settings, a change takes a restart.
 */
export const searchContentsSettings = (): ContentsSettings => {
  read ??= contentsSettings(loadConfig());
  return read;
};
