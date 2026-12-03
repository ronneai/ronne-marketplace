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
// 8 KiB by default (owner, 2026-12-03, from the benchmark): at 10,000 items the index then holds
// about 370 MiB; 64 KiB held 2.3 GiB and took over two minutes to build.
export const CONTENTS_MAX_KIB = { default: 8, min: 8, max: 512 } as const;

/**
 * What a version's row keeps (144): the most the cap can be, so the operator's cap, applied when
 * the index reads a row (`capFiles`), can be raised or lowered for every version at any time.
 */
export const STORED_TEXT_MAX_BYTES = CONTENTS_MAX_KIB.max * 1024;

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

const utf8 = new TextEncoder();

/** The longest start of `text` that fits in `bytes` UTF-8 bytes, never splitting a character. */
export const cut = (text: string, bytes: number): string => {
  let used = 0;
  let end = 0;
  for (const char of text) {
    const size = utf8.encode(char).length;
    if (used + size > bytes) break;
    used += size;
    end += char.length;
  }
  return text.slice(0, end);
};

/**
 * A row's files kept to `maxBytes` of text in all, in their order (144): the cap as the operator
 * sets it now, so lowering it bounds the index's memory for rows written under a higher one too.
 */
export const capFiles = (files: readonly SearchTextFile[], maxBytes: number): SearchTextFile[] => {
  const kept: SearchTextFile[] = [];
  let left = maxBytes;
  for (const file of files) {
    if (left <= 0) break;
    const size = utf8.encode(file.text).length;
    if (size <= left) {
      kept.push(file);
      left -= size;
    } else {
      kept.push({ path: file.path, text: cut(file.text, left) });
      left = 0;
    }
  }
  return kept;
};
