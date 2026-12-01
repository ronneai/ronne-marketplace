import { licenceBody, RESTRICTING_WORDS, words } from "./words";

/**
 * A licence as a template of words (154), matched against a LICENSE file's words. The markup:
 * `{{any:1-12:THE AUTHORS}}` is 1 to 12 words of anything, the licence's usual ones after the
 * second colon (a holder's name); `{{bullet}}` is a list's number or letter, or none;
 * `{{opt}}…{{/opt}}` may be left out; `{{one:a b|c}}` is one of its choices. Matching keeps, for
 * each place in the file the template so far can end at, one way of getting there, so a text costs
 * its length times the few places kept: no backtracking, and no regular expression over the file.
 * The way kept says what each open slot held, so a person can see the words that took the place
 * of the usual ones (owner, 2026-12-01: shown on the import and review pages).
 */
type Node =
  | { kind: "words"; words: string[] }
  | { kind: "any"; min: number; max: number; usual: string[] | null }
  | { kind: "bullet" }
  | { kind: "opt"; nodes: Node[] }
  | { kind: "one"; choices: string[][] };

export type Template = { nodes: Node[] };

const parseRange = (range: string): { min: number; max: number } => {
  const [min = Number.NaN, max = Number.NaN] = range.split("-").map(Number);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min || max > 200)
    throw new Error(`Not a word range: ${range}`);
  return { min, max };
};

const parseAny = (tag: string): Node => {
  const rest = tag.slice(4);
  const colon = rest.indexOf(":");
  const range = colon < 0 ? rest : rest.slice(0, colon);
  const usual = colon < 0 ? null : words(rest.slice(colon + 1));
  return { kind: "any", ...parseRange(range), usual };
};

/** The template a marked-up licence compiles to, its words read as `licenceBody` reads a file. */
export const compileTemplate = (markup: string): Template => {
  const body = licenceBody(markup);
  const stack: Node[][] = [[]];
  let at = 0;
  /** The list the next node goes in: the innermost {{opt}}'s, or the template's. */
  const current = (): Node[] => {
    const top = stack[stack.length - 1];
    if (!top) throw new Error("A {{/opt}} without its {{opt}}");
    return top;
  };
  const literal = (text: string) => {
    const found = words(text);
    if (found.length > 0) current().push({ kind: "words", words: found });
  };
  while (at < body.length) {
    const open = body.indexOf("{{", at);
    if (open < 0) {
      literal(body.slice(at));
      break;
    }
    literal(body.slice(at, open));
    const close = body.indexOf("}}", open);
    if (close < 0) throw new Error("An unclosed {{ in a licence template");
    const tag = body.slice(open + 2, close);
    if (tag === "opt") stack.push([]);
    else if (tag === "/opt") {
      const nodes = stack.pop();
      if (!nodes || stack.length === 0) throw new Error("A {{/opt}} without its {{opt}}");
      current().push({ kind: "opt", nodes });
    } else if (tag.startsWith("any:")) current().push(parseAny(tag));
    else if (tag === "bullet") current().push({ kind: "bullet" });
    else if (tag.startsWith("one:"))
      current().push({ kind: "one", choices: tag.slice(4).split("|").map(words) });
    else throw new Error(`An unknown tag {{${tag}}} in a licence template`);
    at = close + 2;
  }
  if (stack.length !== 1) throw new Error("An {{opt}} without its {{/opt}}");
  return { nodes: current() };
};

const wordsAt = (text: readonly string[], at: number, expected: readonly string[]): boolean => {
  if (at + expected.length > text.length) return false;
  for (let i = 0; i < expected.length; i += 1) if (text[at + i] !== expected[i]) return false;
  return true;
};

/**
 * The file's words with, at each place, how many restricting words come before it: an open slot
 * may cover the words from `a` to `b` only when the two counts are equal.
 */
type Text = { words: readonly string[]; restricting: Int32Array };

/** The slots a way through the template filled differently from the licence, last first. */
type Trail = { words: readonly string[]; previous: Trail | null; count: number } | null;

const changes = (trail: Trail): number => trail?.count ?? 0;

const ROMAN = new Set(["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]);

/** A list's bullet: a number (`1`), a letter (`a`) or a Roman numeral (`iv`). */
const isBullet = (word: string): boolean =>
  ROMAN.has(word) ||
  (word.length === 1 && word >= "a" && word <= "z") ||
  (word.length <= 3 && [...word].every((c) => c >= "0" && c <= "9"));

const sameWords = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((word, i) => word === b[i]);

const advance = (
  nodes: readonly Node[],
  text: Text,
  from: Map<number, Trail>,
): Map<number, Trail> => {
  const length = text.words.length;
  let places = from;
  for (const node of nodes) {
    if (places.size === 0) return places;
    const next = new Map<number, Trail>();
    // Of two ways to the same place, the one with fewer changed slots: two blanks side by side
    // (`<year> <name of author>`) each hold their own words, not one both.
    const add = (at: number, trail: Trail) => {
      if (!next.has(at) || changes(trail) < changes(next.get(at) ?? null)) next.set(at, trail);
    };
    if (node.kind === "words") {
      for (const [at, trail] of places)
        if (wordsAt(text.words, at, node.words)) add(at + node.words.length, trail);
    } else if (node.kind === "any") {
      for (const [at, trail] of places)
        for (let skip = node.min; skip <= node.max && at + skip <= length; skip += 1) {
          if (text.restricting[at + skip] !== text.restricting[at]) break;
          const held = text.words.slice(at, at + skip);
          const changed = node.usual !== null && !sameWords(held, node.usual);
          add(
            at + skip,
            changed ? { words: held, previous: trail, count: changes(trail) + 1 } : trail,
          );
        }
    } else if (node.kind === "bullet") {
      for (const [at, trail] of places) {
        add(at, trail);
        if (at < length && isBullet(text.words[at] ?? "")) add(at + 1, trail);
      }
    } else if (node.kind === "opt") {
      for (const [at, trail] of places) add(at, trail);
      for (const [at, trail] of advance(node.nodes, text, places)) add(at, trail);
    } else {
      for (const [at, trail] of places)
        for (const choice of node.choices)
          if (wordsAt(text.words, at, choice)) add(at + choice.length, trail);
    }
    places = next;
  }
  return places;
};

/**
 * Whether the words are exactly the template's, every word of the file accounted for and no open
 * slot covering a word that restricts; if so, the words open slots held in place of the usual ones.
 */
export const matchTemplate = (
  template: Template,
  text: readonly string[],
): { changed: string[] } | null => {
  const restricting = new Int32Array(text.length + 1);
  for (let i = 0; i < text.length; i += 1)
    restricting[i + 1] = (restricting[i] ?? 0) + (RESTRICTING_WORDS.has(text[i] ?? "") ? 1 : 0);
  const ends = advance(template.nodes, { words: text, restricting }, new Map([[0, null]]));
  if (!ends.has(text.length)) return null;
  const changed: string[] = [];
  for (let trail = ends.get(text.length) ?? null; trail; trail = trail.previous)
    if (trail.words.length > 0) changed.unshift(trail.words.join(" "));
  return { changed };
};

/** Whether the words are exactly the template's (see `matchTemplate`). */
export const matchesTemplate = (template: Template, text: readonly string[]): boolean =>
  matchTemplate(template, text) !== null;
