import { type ContentSnippet, foldTerm, SNIPPET_LENGTH, WORD } from "../models/search";
import type { SearchTextFile } from "../models/search-text";

/** Characters of context kept before the first match, when the text goes on before it. */
const BEFORE = 50;
const ELLIPSIS = "…";

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** Every word of `text`, where it starts and ends, the way the index reads words. */
const wordsOf = (text: string) =>
  [...text.matchAll(WORD)].map((match) => ({
    word: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));

/**
 * The snippet for a result that matched in its files (144): the first file, in the row's order
 * (`ronne.yaml`, the body file, then by path), with one of `terms` (the index's folded words), and
 * the text around the first one, cut between words where it can be, never inside a character.
 * Runs of white space become one space. Null when no file has any of them (the text changed since
 * the index read it).
 */
export const snippetOf = (
  files: readonly SearchTextFile[],
  terms: readonly string[],
): ContentSnippet | null => {
  const wanted = new Set(terms);
  if (wanted.size === 0) return null;
  for (const file of files) {
    const words = wordsOf(file.text);
    const first = words.find((word) => wanted.has(foldTerm(word.word)));
    if (!first) continue;
    const room = SNIPPET_LENGTH - 2 * ELLIPSIS.length;
    // A match longer than the room (a hash, a line of base64): its start, cut, and marked.
    if (first.end - first.start > room) {
      let end = first.start + room;
      if (isHighSurrogate(file.text.charCodeAt(end - 1))) end -= 1;
      const lead = first.start > 0 ? ELLIPSIS : "";
      const body = file.text.slice(first.start, end);
      return {
        path: file.path,
        text: `${lead}${body}${ELLIPSIS}`,
        marks: [[lead.length, lead.length + body.length]],
      };
    }
    let start = Math.max(0, first.start - BEFORE);
    // Start at a word, unless that would leave out the match.
    if (start > 0) {
      const next = words.find((word) => word.start >= start);
      if (next && next.start <= first.start) start = next.start;
    }
    let end = Math.min(file.text.length, start + room);
    // End after a word, unless the match itself is that long.
    if (end < file.text.length) {
      const last = words.filter((word) => word.end <= end).at(-1);
      if (last && last.end >= first.end) end = last.end;
    }
    if (start > 0 && isLowSurrogate(file.text.charCodeAt(start))) start += 1;
    if (end < file.text.length && isHighSurrogate(file.text.charCodeAt(end - 1))) end -= 1;
    const body = file.text.slice(start, end).replace(/\s+/g, " ").trim();
    const text = `${start > 0 ? ELLIPSIS : ""}${body}${end < file.text.length ? ELLIPSIS : ""}`;
    const marks = wordsOf(text)
      .filter((word) => wanted.has(foldTerm(word.word)))
      .map((word) => [word.start, word.end] as const);
    return { path: file.path, text, marks };
  }
  return null;
};
