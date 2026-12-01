/**
 * The words of a licence text, the way imports compare them (154): lower case, letters and digits
 * only (punctuation, quotes, bullets and markdown fall away), a few spellings made one ("licence"
 * and "license", "https" and "http"), and the lines above the text that only name it or its
 * holders left out (`MIT License`, `Version 2.0, January 2004`, a URL, an SPDX identifier,
 * `Copyright (c) 2026 Jane Doe`). Applied to a LICENSE file and to the licence it's compared with alike. No regular expression
 * runs over the text: a loop per character, linear in its length.
 */

const SAME: Readonly<Record<string, string>> = {
  licence: "license",
  licences: "licenses",
  licenced: "licensed",
  licencing: "licensing",
  https: "http",
  acknowledgement: "acknowledgment",
  acknowledgements: "acknowledgments",
};

/** A letter of the Latin alphabet, accented ones included (Basic Latin to Latin Extended Additional). */
export const isLatinLetter = (character: string): boolean => {
  const code = character.codePointAt(0) ?? 0;
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return true;
  const latin = (code >= 0xc0 && code <= 0x24f) || (code >= 0x1e00 && code <= 0x1eff);
  return latin && code !== 0xd7 && code !== 0xf7;
};

/**
 * Whether a text holds characters a person can't see or tell apart from Latin ones: format
 * characters (a zero-width space, a soft hyphen), marks nothing composes with (U+034F, a
 * variation selector) or letters of another script (a Cyrillic "о").
 * Licence texts are in Latin letters; such a file is read as unknown rather than matched.
 */
export const hasHiddenCharacters = (text: string): boolean => {
  // Composed, an accented letter is one character: any mark left is one nothing composes with.
  const body = (text.startsWith("\uFEFF") ? text.slice(1) : text).normalize("NFC");
  for (const character of body) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 128) continue;
    if (/\p{Cf}|\p{M}/u.test(character)) return true;
    // Blanks that aren't a space: the braille blank, and the wide and narrow spaces.
    if (code === 0x2800 || (code !== 0xa0 && /\p{Zs}/u.test(character))) return true;
    if (/\p{L}/u.test(character) && !isLatinLetter(character)) return true;
  }
  return false;
};

/** A combining mark: an accent split off by NFKD, or an invisible one (U+034F, a variation selector). */
const isMark = (character: string): boolean =>
  (character.codePointAt(0) ?? 0) >= 0x300 && /\p{M}/u.test(character);

const isWordCharacter = (character: string): boolean => {
  const code = character.codePointAt(0) ?? 0;
  if (code < 128)
    return (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || (code >= 65 && code <= 90);
  return /\p{L}|\p{N}/u.test(character);
};

/** The words of one line or text, in order. */
export const words = (text: string): string[] => {
  const out: string[] = [];
  let current = "";
  const flush = () => {
    if (current === "") return;
    out.push(SAME[current] ?? current);
    current = "";
  };
  // Accents set aside (`PÉRSONAL` is `personal`): NFKD splits them off as marks, which are skipped.
  for (const character of text.normalize("NFKD").toLowerCase()) {
    if (isMark(character)) continue;
    if (character === "&") {
      flush();
      out.push("and");
    } else if (isWordCharacter(character)) current += character;
    else flush();
  }
  flush();
  return out;
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august"];
const MONTHS_2 = ["september", "october", "november", "december"];

/** Words a title line may hold: a licence's name and version, and nothing that says more. */
const TITLE_WORDS = new Set([
  ...["the", "mit", "x11", "expat", "license", "licenses", "bsd", "clause", "zero", "new"],
  ...["simplified", "revised", "modified", "isc", "apache", "version", "v", "gnu", "general"],
  ...["public", "lesser", "library", "affero", "mozilla", "boost", "software", "unlicense"],
  ...["creative", "commons", "legal", "code", "attribution", "sharealike", "noncommercial"],
  ...["noderivatives", "international", "universal", "cc0", "cc", "by", "sa", "nc", "nd"],
  ...["zlib", "libpng", "mpl", "gpl", "lgpl", "agpl", "spdx", "identifier", "only", "or", "later"],
  ...["deed", "no"],
  ...MONTHS,
  ...MONTHS_2,
]);

const isNumber = (word: string): boolean => {
  for (const character of word) if (character < "0" || character > "9") return false;
  return word !== "";
};

/** A line above the text that only names it: its title, version, date, address or identifier. */
/** The words a title line names, without its addresses; null when the line isn't a title. */
const titleWords = (line: string): string[] | null => {
  const trimmed = line.trim();
  const lower = trimmed.toLowerCase();
  // Addresses on a title line (`Version 2.0, January 2004 http://www.apache.org/licenses/`).
  const named = trimmed
    .split(" ")
    .filter((part) => {
      const lower = part.toLowerCase();
      return !(
        lower.startsWith("http://") ||
        lower.startsWith("https://") ||
        lower.startsWith("<http")
      );
    })
    .join(" ");
  const lineWords = words(named);
  // `SPDX-License-Identifier: MIT` names the licence by its id.
  if (lower.startsWith("spdx-license-identifier:")) return lineWords;
  return lineWords.length <= 12 &&
    lineWords.every((word) => TITLE_WORDS.has(word) || isNumber(word))
    ? lineWords
    : null;
};

/**
 * Words that limit what may be done: none may stand where a licence leaves words open (a holder's
 * name, a blank in an appendix), nor on a copyright line above the text. `IN NO EVENT SHALL THE
 * AUTHORS (WHO FORBID COMMERCIAL USE) BE LIABLE` is then no licence's text.
 */
export const RESTRICTING_WORDS: ReadonlySet<string> = new Set([
  ...["may", "must", "shall", "not", "no", "never", "only", "unless", "except", "without"],
  ...["use", "used", "using", "commercial", "noncommercial", "personal", "internal", "private"],
  ...["prohibit", "prohibits", "prohibited", "forbid", "forbids", "forbidden", "restrict"],
  ...["restricts", "restricted", "restriction", "restrictions", "exclusively", "solely"],
  ...["proprietary", "confidential", "military", "evaluation", "trial", "academic"],
  ...["educational", "nonprofit", "staff", "employees", "permission", "permitted", "allowed"],
  // The words a clause needs: a holder's name doesn't say "whose consent is required".
  ...["is", "are", "be", "been", "was", "were", "who", "whose", "whom", "which", "that", "if"],
  ...["when", "where", "requires", "required", "require", "consent", "approval", "approved"],
  ...["paying", "paid", "customers", "subscribers", "resale", "resell", "nc", "nd", "purposes"],
]);

/** Words that end in a full stop without ending the sentence: `Acme Inc. and contributors`. */
const ABBREVIATIONS = new Set([
  "inc",
  "ltd",
  "corp",
  "co",
  "llc",
  "jr",
  "sr",
  "st",
  "dr",
  "mr",
  "ms",
]);

/** Lower-case words a holder's name may hold: the rest of a name is capitalised. */
const NAME_FILLERS = new Set([
  ...["and", "the", "its", "their", "contributors", "authors", "others", "of", "de", "da", "do"],
  ...["dos", "das", "del", "van", "von", "der", "den", "la", "le", "du", "et", "al", "y", "e"],
  ...["inc", "llc", "ltd", "co", "corp", "gmbh", "bv", "ag", "sa", "srl", "ab", "oy", "plc"],
]);

const isDigit = (character: string): boolean => character >= "0" && character <= "9";
const isUpper = (character: string): boolean =>
  character !== character.toLowerCase() && character === character.toUpperCase();

/** One word of a holder's name: capitalised (`Acme`, `O'Brien`), a filler, a year, or an address. */
const isNameToken = (token: string): boolean => {
  if (token === "") return true;
  if (token.includes("@") || token.startsWith("<") || token.toLowerCase().startsWith("http")) {
    for (const character of token)
      if (!(isLatinLetter(character) || isDigit(character) || "@<>.:/_+-~".includes(character)))
        return false;
    return true;
  }
  for (const character of token)
    if (!(isLatinLetter(character) || isDigit(character) || "'’&.-–".includes(character)))
      return false;
  const first = token[0] ?? "";
  if (isDigit(first)) return [...token].every((c) => isDigit(c) || c === "-" || c === "–");
  return isUpper(first) || NAME_FILLERS.has(token.replaceAll(".", "").toLowerCase());
};

/** The words a licence's own blanks hold (`<year>`, `[name of copyright owner]`). */
const PLACEHOLDER_WORDS = new Set(["year", "yyyy", "name", "of", "author", "authors", "copyright"]);
for (const word of ["owner", "owners", "holder", "holders", "fullname", "the", "program"])
  PLACEHOLDER_WORDS.add(word);

/** The line with a licence's unfilled blanks taken out: `Copyright (C) <year> <name of author>`. */
const withoutPlaceholders = (line: string): string => {
  let out = "";
  let at = 0;
  while (at < line.length) {
    const character = line[at] ?? "";
    const closing = character === "<" ? ">" : character === "[" ? "]" : null;
    const end = closing ? line.indexOf(closing, at) : -1;
    const inner = end > at ? line.slice(at + 1, end) : "";
    const placeholder =
      end > at &&
      end - at <= 60 &&
      words(inner).length > 0 &&
      words(inner).every((w) => PLACEHOLDER_WORDS.has(w));
    if (placeholder) {
      out += " ";
      at = end + 1;
    } else {
      out += character;
      at += 1;
    }
  }
  return out;
};

/**
 * Whether a line further down the text opens like a copyright notice (`Copyright 2026 …`,
 * `Copyright (C) <year> …`, `© 2026 …`): such a line, in an appendix a person filled in, must be a notice too.
 */
export const opensLikeNotice = (line: string): boolean => {
  const lower = line.trim().toLowerCase();
  // `(c)` alone is a lettered clause too (Apache's "(c) You must retain…"): a year must follow it.
  for (const mark of ["©", "(c)"])
    if (lower.startsWith(mark)) return isDigit(lower.slice(mark.length).trimStart()[0] ?? "");
  if (!lower.startsWith("copyright")) return false;
  let after = lower.slice("copyright".length).trimStart();
  for (const mark of ["©", "(c)"])
    if (after.startsWith(mark)) after = after.slice(mark.length).trimStart();
  const next = after[0] ?? "";
  return isDigit(next) || next === "<" || next === "[";
};

/** A token without the commas, full stops and colons around it (a loop: no `x+$` pattern). */
const trimPunctuation = (token: string): string => {
  let start = 0;
  let end = token.length;
  while (start < end && ",.:".includes(token[start] ?? "")) start += 1;
  while (end > start && ",.:".includes(token[end - 1] ?? "")) end -= 1;
  return token.slice(start, end);
};

/**
 * A copyright notice: `Copyright`, `©` or `(c)`, years and the holders' names, and "All rights
 * reserved." It is a name, never a clause: a lower-case word that isn't a name's filler
 * (`for paying customers`), clause punctuation (`;`, `—`, quotes, brackets) or a word that
 * restricts means the line is more than a notice, and it stays in the text (which then matches
 * no licence).
 */
/** Whether a notice holds only a licence's unfilled blanks: `Copyright (C) <year> <name of author>`. */
export const isBlankNotice = (line: string): boolean => {
  let rest = withoutPlaceholders(line.trim());
  for (const marker of ["Copyright", "COPYRIGHT", "copyright", "(c)", "(C)", "©"])
    rest = rest.replaceAll(marker, " ");
  return words(rest).length === 0;
};

export const isCopyrightLine = (line: string): boolean => {
  const trimmed = withoutPlaceholders(line.trim());
  const lower = trimmed.toLowerCase();
  const notice = lower.startsWith("copyright") || lower.startsWith("©") || lower.startsWith("(c)");
  if (!notice) return false;
  let rest = trimmed;
  for (const marker of ["Copyright", "COPYRIGHT", "copyright", "(c)", "(C)", "©"])
    rest = rest.replaceAll(marker, " ");
  const reservedAt = rest.toLowerCase().lastIndexOf("all rights reserved");
  if (reservedAt >= 0) {
    const after = rest.slice(reservedAt + "all rights reserved".length).trim();
    if (after !== "" && after !== ".") return false;
    rest = rest.slice(0, reservedAt);
  }
  for (const character of rest) if (';—!?"“”()[]{}*'.includes(character)) return false;
  // One sentence: a full stop ends the notice, but for an initial (`J. R. Doe`) or a company's
  // abbreviation that the notice goes on from in lower case (`Acme Inc. and contributors`).
  const parts = rest.trim().split(". ");
  for (let i = 0; i < parts.length - 1; i += 1) {
    const last = (parts[i] ?? "").trim().split(" ").pop() ?? "";
    const next = (parts[i + 1] ?? "").trimStart()[0] ?? "";
    const initial = last.length === 1 && isUpper(last);
    const abbreviation = ABBREVIATIONS.has(last.toLowerCase()) && !isUpper(next);
    if (!initial && !abbreviation) return false;
  }
  const tokens = rest
    .split(/\s+/)
    .map(trimPunctuation)
    .filter((token) => token !== "");
  if (tokens.length > 20) return false;
  return tokens.every(isNameToken) && !words(rest).some((word) => RESTRICTING_WORDS.has(word));
};

/**
 * A line above the text that says nothing of its terms: "All rights reserved.", an address in
 * angle brackets, or the Free Software Foundation's postal addresses under its copyright line.
 */
const POSTAL = new Set([
  "51 franklin street fifth floor boston ma 02110 1301 usa",
  "59 temple place suite 330 boston ma 02111 1307 usa",
  "675 mass ave cambridge ma 02139 usa",
]);
const isReservedLine = (line: string): boolean => {
  const trimmed = line.trim().toLowerCase();
  if (trimmed.startsWith("<http") && trimmed.endsWith(">") && !trimmed.includes(" ")) return true;
  const said = words(line).join(" ");
  return said === "all rights reserved" || POSTAL.has(said);
};

/**
 * The text without the lines above it that only name it or its holders: its title, version,
 * address, identifier and copyright notices. Lines further down stay, even one that starts with
 * "copyright" (a wrapped "copyright notice that is included…").
 */
export const licenceParts = (
  text: string,
): { body: string; titles: string[][]; above: string[] } => {
  const lines = text.split("\n");
  const titles: string[][] = [];
  const above: string[] = [];
  let first = 0;
  for (; first < lines.length; first += 1) {
    const line = lines[first] ?? "";
    if (words(line).length === 0) continue;
    if (isCopyrightLine(line) || isReservedLine(line)) {
      above.push(line.trim());
      continue;
    }
    const title = titleWords(line);
    if (title === null) break;
    // A title is checked to name only the licence it's above, so it isn't shown.
    titles.push(title);
  }
  return { body: lines.slice(first).join("\n"), titles, above };
};
/** The text without the lines above it (see `licenceParts`). */
export const licenceBody = (text: string): string => licenceParts(text).body;

/** Every line end, Windows' and old Macs' included, as `\n`. */
export const plainLines = (text: string): string =>
  text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
