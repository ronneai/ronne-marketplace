import { licenceTemplates, namesOnly } from "./catalogue";
import {
  allOf,
  allowedBy,
  formatLicenceExpression,
  type LicenceExpression,
  licenceIds,
  parseLicenceExpression,
} from "./expression";
import { matchTemplate } from "./template";
import {
  hasHiddenCharacters,
  isBlankNotice,
  isCopyrightLine,
  licenceParts,
  opensLikeNotice,
  plainLines,
  words,
} from "./words";

/**
 * Which licence an item comes under, and whether this instance may import it (154's rules):
 * - the item's own say first: its `license:` and the licence files in its folder; only when it
 *   has neither does the repository's licence file decide (an item's own wins);
 * - a `license:` is an SPDX expression; one that only names a file in the item's folder
 *   (`Complete terms in LICENSE.txt`) means that file;
 * - a file is the licence its text matches, word for word but for whitespace, punctuation,
 *   copyright and title lines; anything else is unknown, never a guess;
 * - when the `license:` and the files say different things, all of them apply (the stricter
 *   reading): the item comes in only if every one is on the list.
 */

/** The file names a licence is looked for under, next to the item or at the repository's root. */
export const LICENCE_FILE_NAMES: readonly string[] = [
  "LICENSE",
  "LICENSE.md",
  "LICENSE.txt",
  "COPYING",
];

/** A LICENSE file longer than this isn't one of the licences on the list (the longest is ~35 KB). */
const MAX_LICENCE_FILE = 200_000;

export type LicenceFile = { path: string; text: string };

export type LicenceSources = {
  /** The item's `license:`, if it has one. */
  statement: string | null;
  /** The files directly in the item's folder (paths relative to it). */
  itemFiles: readonly LicenceFile[];
  /** The files at the repository's root. */
  repositoryFiles: readonly LicenceFile[];
};

export type LicenceFinding = {
  /** Whose say it is: the item's, the repository's, or nobody's. */
  from: "item" | "repository" | null;
  /** What applies, every part joined; null when nothing was found or nothing could be read. */
  expression: LicenceExpression | null;
  /** What couldn't be read: a `license:` that isn't an expression, a file that matches no licence. */
  unknown: readonly ({ kind: "statement"; text: string } | { kind: "file"; path: string })[];
  /** The licence files the draft keeps (154: the notice travels with the item). */
  files: readonly LicenceFile[];
};

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

const isLicenceFile = (file: LicenceFile): boolean => {
  const name = baseName(file.path).toLowerCase();
  return LICENCE_FILE_NAMES.some((known) => known.toLowerCase() === name);
};

/**
 * The licence a file's text is, by its SPDX id, and what the match set aside for a person to read
 * (owner, 2026-12-01): the lines above the text (title, copyright), notices further down (an
 * appendix filled in), and the words open slots held in place of the licence's usual ones. Null
 * when the text is none of the catalogue's.
 */
export const readLicenceText = (text: string): { id: string; setAside: string[] } | null => {
  if (text.length > MAX_LICENCE_FILE || hasHiddenCharacters(text)) return null;
  const { body, titles, above } = licenceParts(plainLines(text));
  const notices: string[] = [];
  // A notice further down (Apache's appendix filled in) is held to the same rule as one above.
  for (const line of body.split("\n")) {
    if (!opensLikeNotice(line)) continue;
    if (!isCopyrightLine(line)) return null;
    if (!isBlankNotice(line)) notices.push(line.trim());
  }
  const fileWords = words(body);
  if (fileWords.length === 0) return null;
  const found: { id: string; changed: string[] }[] = [];
  for (const [id, template] of licenceTemplates()) {
    const match = matchTemplate(template, fileWords);
    if (match) found.push({ id, changed: match.changed });
  }
  const only = found.length === 1 ? found[0] : undefined;
  // The lines above it must only name this licence: a title can say "Noncommercial" too.
  if (!only || !namesOnly(only.id, titles)) return null;
  // A blank filled in on a notice line (Apache's `[yyyy] [name of copyright owner]`) is already shown
  // with its line.
  const shown = ` ${[...above, ...notices].map((line) => words(line).join(" ")).join(" ")} `;
  const changed = only.changed.filter((run) => !shown.includes(` ${run} `));
  return { id: only.id, setAside: [...above, ...notices, ...changed] };
};

/** The licence a file's text is, by its SPDX id; null when it's none of the catalogue's. */
export const matchLicenceText = (text: string): string | null =>
  readLicenceText(text)?.id ??
  null; /** The file a `license:` that isn't an expression points at, among the item's licence files. */
const referencedFile = (statement: string, files: readonly LicenceFile[]): LicenceFile | null => {
  const named = new Set(
    statement
      .split(/[\s,;:()]+/)
      .map((part) => part.replace(/\.$/, "").toLowerCase())
      .filter(Boolean),
  );
  return files.find((file) => named.has(baseName(file.path).toLowerCase())) ?? null;
};

const readFiles = (files: readonly LicenceFile[]) => {
  const expressions: LicenceExpression[] = [];
  const unknown: LicenceFinding["unknown"][number][] = [];
  for (const file of files) {
    const id = matchLicenceText(file.text);
    if (id) expressions.push({ kind: "id", id });
    else unknown.push({ kind: "file", path: file.path });
  }
  return { expressions, unknown };
};

export const findLicence = (sources: LicenceSources): LicenceFinding => {
  const itemFiles = sources.itemFiles.filter(isLicenceFile);
  const statement = sources.statement?.trim() || null;
  if (statement !== null || itemFiles.length > 0) {
    const parsed = statement === null ? null : parseLicenceExpression(statement);
    const files = readFiles(itemFiles);
    const unknown = [...files.unknown];
    // A `license:` that only names one of the item's licence files says what that file says.
    if (statement !== null && parsed === null && referencedFile(statement, itemFiles) === null)
      unknown.unshift({ kind: "statement", text: statement });
    const expressions = parsed ? [parsed, ...files.expressions] : files.expressions;
    let kept = itemFiles;
    if (itemFiles.length === 0 && parsed) {
      // No file of its own: the repository's travels with the item when it's the same licence.
      const said = new Set(licenceIds(parsed));
      kept = sources.repositoryFiles.filter((file) => {
        const id = isLicenceFile(file) ? matchLicenceText(file.text) : null;
        return id !== null && said.has(id);
      });
    }
    return { from: "item", expression: allOf(expressions), unknown, files: kept };
  }
  const repositoryFiles = sources.repositoryFiles.filter(isLicenceFile);
  if (repositoryFiles.length === 0) return { from: null, expression: null, unknown: [], files: [] };
  const files = readFiles(repositoryFiles);
  return {
    from: "repository",
    expression: allOf(files.expressions),
    unknown: files.unknown,
    files: repositoryFiles,
  };
};

/** What matching set aside in each licence file, for a person to read beside the licence. */
export type SetAside = readonly { path: string; lines: readonly string[] }[];

/** Each kept file's set-aside lines, for the files that have any. */
export const setAsideOf = (files: readonly LicenceFile[]): SetAside =>
  files
    .map((file) => ({ path: file.path, lines: readLicenceText(file.text)?.setAside ?? [] }))
    .filter((file) => file.lines.length > 0);

export type LicenceVerdict =
  | { importable: true; license: string; files: readonly LicenceFile[]; setAside: SetAside }
  | { importable: false; reason: "none" }
  | { importable: false; reason: "unknown"; unknown: LicenceFinding["unknown"] }
  | {
      importable: false;
      reason: "not-listed";
      license: string;
      missing: readonly string[];
      setAside: SetAside;
    };

/** Whether the instance's list lets the finding in, and if not, why (the import page's reason). */
export const licenceVerdict = (
  finding: LicenceFinding,
  listed: readonly string[],
): LicenceVerdict => {
  if (finding.from === null) return { importable: false, reason: "none" };
  if (finding.unknown.length > 0 || finding.expression === null)
    return { importable: false, reason: "unknown", unknown: finding.unknown };
  const license = formatLicenceExpression(finding.expression);
  const { allowed, missing } = allowedBy(finding.expression, listed);
  const setAside = setAsideOf(finding.files);
  if (!allowed) return { importable: false, reason: "not-listed", license, missing, setAside };
  return { importable: true, license, files: finding.files, setAside };
};
