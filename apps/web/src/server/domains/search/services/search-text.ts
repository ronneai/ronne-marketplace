import type { PackageFile } from "@ronneai/core";
import type { SearchText, SearchTextFile } from "../models/search-text";

/** The manifest's path in every item (MVP §5). */
const MANIFEST_PATH = "ronne.yaml";

const utf8 = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();

/** The file's text, or null for a binary: invalid UTF-8, or a NUL byte anywhere. */
const textOf = (bytes: Uint8Array): string | null => {
  if (bytes.includes(0)) return null;
  try {
    return utf8.decode(bytes);
  } catch {
    return null;
  }
};

/** The longest start of `text` that fits in `bytes` UTF-8 bytes, never splitting a character. */
const cut = (text: string, bytes: number): string => {
  let used = 0;
  let end = 0;
  for (const char of text) {
    const size = encoder.encode(char).length;
    if (used + size > bytes) break;
    used += size;
    end += char.length;
  }
  return text.slice(0, end);
};

const byPath = (a: PackageFile, b: PackageFile) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * What a version keeps for search (feature 144): its text files, `ronne.yaml` and the body file
 * first, the rest in path order, at most `maxBytes` of UTF-8 text in all. A binary (invalid UTF-8,
 * or a NUL byte) is skipped; the file that crosses the cap is cut there, and those after it are
 * skipped. Never throws on content: a file it can't read is one more skipped.
 */
export const searchText = (
  files: readonly PackageFile[],
  bodyPath: string | null,
  maxBytes: number,
): SearchText => {
  const first = [MANIFEST_PATH, ...(bodyPath && bodyPath !== MANIFEST_PATH ? [bodyPath] : [])];
  const ordered = [
    ...first.flatMap((path) => files.filter((file) => file.path === path)),
    ...files.filter((file) => !first.includes(file.path)).sort(byPath),
  ];
  const kept: SearchTextFile[] = [];
  let left = maxBytes;
  let skipped = 0;
  let truncated = false;
  for (const file of ordered) {
    const text = left > 0 ? textOf(file.bytes) : null;
    if (text === null) {
      skipped += 1;
      continue;
    }
    if (file.bytes.length <= left) {
      kept.push({ path: file.path, text });
      left -= file.bytes.length;
      continue;
    }
    kept.push({ path: file.path, text: cut(text, left) });
    left = 0;
    truncated = true;
  }
  return { files: kept, filesIndexed: kept.length, filesSkipped: skipped, truncated };
};
