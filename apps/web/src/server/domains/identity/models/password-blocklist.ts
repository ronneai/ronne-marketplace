import { COMMON_PASSWORDS } from "../lists/common-passwords";

/**
 * The offline blocklist (196, NIST SP 800-63B-4 §3.1.1.2): common and breached passwords from the
 * bundled list, words from the context (the instance, the address, the person's name) and
 * patterns (repeats, runs, keyboard walks). Everything compares after Unicode NFKC and in lower
 * case, as the length rule counts characters after NFKC.
 */

export type BlocklistMatch = "list" | "context" | "pattern";

/** Who the password is for, and where: each part optional (the terminal knows less). */
export type PasswordContext = {
  /** The instance's host name, from its public address (`acme.ronne.dev`). */
  host?: string | null;
  email?: string | null;
  name?: string | null;
};

/** Fewer entries than this isn't the real list: a broken build (SPEC, edge cases). */
export const MIN_LIST_ENTRIES = 10_000;
const LIST_FILE = "apps/web/src/server/domains/identity/lists/common-passwords.ts";

let common: Set<string> | undefined;

/**
 * The bundled list as a set, built the first time it's needed. Throws, naming the file, when it
 * holds too few entries to be the real list: a password check must never be skipped silently.
 */
export const commonPasswords = (): Set<string> => {
  if (common) return common;
  const set = new Set(COMMON_PASSWORDS.split("\n").filter((line) => line !== ""));
  if (set.size < MIN_LIST_ENTRIES)
    throw new Error(
      `The common-passwords list (${LIST_FILE}) holds ${set.size} entries: the build is broken.`,
    );
  common = set;
  return set;
};

/** How a password and the list compare: NFKC, then lower case (the list was written this way). */
export const passwordKey = (text: string): string => text.normalize("NFKC").toLowerCase();

/**
 * What a typed password is compared as: its key, without invisible format characters (a
 * zero-width space, a soft hyphen) and spaces at either end, which would otherwise slip a listed
 * password past the list (`password\u200b1234`, ` password1234`).
 */
const typedKey = (typed: string): string => passwordKey(typed.replace(/\p{Cf}/gu, "")).trim();

/** Only letters and digits, in any script. */
/**
 * Only letters (with their combining marks: `अमित`, the `i̇` of a lower-cased `İ`) and digits, in
 * any script.
 */
const alphanumeric = (text: string): string => text.replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

/** Words of fewer than 3 characters say too little to refuse a password for. */
const MIN_WORD = 3;

/** The service's own words (NIST: "the name of the service"). */
const SERVICE_WORDS = ["ronne", "ronneai", "rmk", "marketplace"];

/** A domain's labels without its last (top-level) one, joined and one by one. */
const domainWords = (domain: string): string[] => {
  const labels = passwordKey(domain)
    .split(".")
    .filter((label) => label !== "");
  if (labels.length === 0) return [];
  // An address (127.0.0.1, [::1]) says nothing about the instance.
  if (labels.every((label) => /^[\d[\]:]+$/.test(label))) return [];
  const named = labels.length > 1 ? labels.slice(0, -1) : labels;
  return [named.join(""), ...named];
};

/** A host without its `:port` (`localhost:3000`); a bracketed IPv6 address keeps its colons. */
const withoutPort = (host: string): string => {
  const colon = host.lastIndexOf(":");
  return colon > host.lastIndexOf("]") && /^\d+$/.test(host.slice(colon + 1))
    ? host.slice(0, colon)
    : host;
};

/** The context words for a person and an instance, letters and digits only, 3 characters or more. */
export const contextWords = (context: PasswordContext): string[] => {
  const words: string[] = [...SERVICE_WORDS];
  if (context.host) words.push(...domainWords(withoutPort(context.host)));
  const email = context.email ? passwordKey(context.email) : "";
  const at = email.lastIndexOf("@");
  if (at > 0) {
    words.push(email.slice(0, at));
    words.push(...domainWords(email.slice(at + 1)));
  }
  // The whole name joined (`bealima`), and each part of it.
  if (context.name)
    words.push(
      passwordKey(context.name),
      ...passwordKey(context.name).split(/[^\p{L}\p{M}\p{N}]+/u),
    );
  return [...new Set(words.map(alphanumeric).filter((word) => [...word].length >= MIN_WORD))];
};

const LETTER = /[\p{L}\p{M}]/u;

/**
 * `text` without what isn't a letter (or a letter's mark: `शर्मा` ends in one) at either end: a loop from both ends, not an unanchored
 * `x+$` pattern, which CodeQL flags as slow (docs/knowledge/codeql-regex.md).
 */
const trimNonLetters = (text: string): string => {
  const chars = [...text];
  let start = 0;
  let end = chars.length;
  while (start < end && !LETTER.test(chars[start] ?? "")) start++;
  while (end > start && !LETTER.test(chars[end - 1] ?? "")) end--;
  return chars.slice(start, end).join("");
};

/** True when `text` is `word`, or `word` repeated. */
const isRepeatOf = (text: string, word: string): boolean =>
  text.length > 0 &&
  text.length % word.length === 0 &&
  word.repeat(text.length / word.length) === text;

/**
 * A context word, or one repeated, once digits and punctuation are taken off both ends (and
 * separators inside ignored): `acmeronne2026` for `acme.ronne.dev`, `Frank!Frank!` for Frank.
 */
const matchesContext = (key: string, words: string[]): boolean => {
  const whole = alphanumeric(key);
  const core = alphanumeric(trimNonLetters(key));
  return words.some((word) => isRepeatOf(core, word) || isRepeatOf(whole, word));
};

/** Sequences a run or a keyboard walk follows, with the end wrapping to the start. */
const SEQUENCES = [
  "0123456789",
  "abcdefghijklmnopqrstuvwxyz",
  // A US keyboard's rows, one after the other (`qwertyuiopas`), and the shifted digits.
  "qwertyuiopasdfghjklzxcvbnm",
  "1234567890",
  "!@#$%^&*()",
];

/** True when `text` follows `sequence` (forward or backward, wrapping) from end to end. */
const followsSequence = (text: string, sequence: string): boolean => {
  const length = [...text].length;
  const looped = sequence.repeat(Math.ceil(length / sequence.length) + 2);
  return looped.includes(text) || [...looped].reverse().join("").includes(text);
};

/** The longest unit that, repeated, makes a pattern: `aaaa…`, `abab…`, `abcdabcd…`. */
const MAX_UNIT = 4;

/** One short unit repeated, a straight run up or down, or a walk along the keyboard. */
const matchesPattern = (key: string): boolean => {
  const chars = [...key];
  for (let unit = 1; unit <= MAX_UNIT; unit++)
    if (chars.length > unit && isRepeatOf(key, chars.slice(0, unit).join(""))) return true;
  return SEQUENCES.some((sequence) => followsSequence(key, sequence));
};

/**
 * What the offline blocklist finds in a new password, or null when it's fine. The length rule
 * runs first (`validatePassword`), so the password is 12 to 128 characters.
 */
export const blocklistMatch = (
  password: string,
  context: PasswordContext = {},
): BlocklistMatch | null => {
  const key = typedKey(password);
  if (commonPasswords().has(key)) return "list";
  if (matchesPattern(key)) return "pattern";
  if (matchesContext(key, contextWords(context))) return "context";
  return null;
};
