/**
 * A version's text for search (feature 144): the text files the index reads, kept in
 * `search_texts` at publish so every process builds from the database, never from the artifacts.
 */
export type SearchTextFile = { path: string; text: string };

export type SearchText = {
  /** In order: `ronne.yaml`, the body file, then the rest by path. */
  files: SearchTextFile[];
  /** Files kept, a cut one included. */
  filesIndexed: number;
  /** Files left out: binaries, invalid UTF-8, NUL bytes, and whatever came after the cap. */
  filesSkipped: number;
  /** A file was cut at the cap. */
  truncated: boolean;
};

const KIB = 1024;
/** `RONNE_SEARCH_CONTENTS_MAX_KIB`'s default, lowest and highest (SPEC.md, Settings). */
export const CONTENTS_MAX_KIB = { default: 64, min: 8, max: 512 } as const;

export type ContentsSettings = {
  /** `RONNE_SEARCH_CONTENTS=off` keeps the index to names, keywords and descriptions. */
  indexed: boolean;
  /** The most text, in UTF-8 bytes, a version keeps for search. */
  maxBytes: number;
};

/**
 * The operator's settings, as `loadConfig` gives them: `off` (any case) turns contents off, and
 * anything else leaves them on; a cap that isn't a whole number of KiB from 8 to 512 is the default.
 */
export const contentsSettings = (config: {
  searchContents?: string;
  searchContentsMaxKib?: string;
}): ContentsSettings => {
  const kib = /^\d+$/.test(config.searchContentsMaxKib?.trim() ?? "")
    ? Number(config.searchContentsMaxKib)
    : Number.NaN;
  const valid = kib >= CONTENTS_MAX_KIB.min && kib <= CONTENTS_MAX_KIB.max;
  return {
    indexed: config.searchContents?.trim().toLowerCase() !== "off",
    maxBytes: (valid ? kib : CONTENTS_MAX_KIB.default) * KIB,
  };
};
