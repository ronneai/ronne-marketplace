import { isNotALicence, licenceFor, spdxSpelling } from "./catalogue";

/**
 * An SPDX licence expression (154): what an item's `license:` says, or what imports record from it
 * and its files. `MIT OR Apache-2.0` is fine when either is on the list, `MIT AND CC-BY-4.0` only
 * when both are (dependencies.md's rule for dual licences); `GPL-2.0-only WITH Classpath-exception-2.0`
 * needs its licence, the exception only granting more. Ids keep the form the author wrote, in
 * SPDX's spelling (`gpl-3.0-or-later` → `GPL-3.0-or-later`: recording `-only` would narrow their
 * grant); the list counts `GPL-3.0`, `-only`, `-or-later` and `+` as one entry. An id the catalogue
 * doesn't know stays as written and is on the list only when root listed that very id.
 */
export type LicenceExpression =
  | { kind: "id"; id: string; exception?: string }
  | { kind: "and" | "or"; parts: LicenceExpression[] };

const MAX_LENGTH = 500;

const isIdCharacter = (character: string): boolean =>
  (character >= "a" && character <= "z") ||
  (character >= "A" && character <= "Z") ||
  (character >= "0" && character <= "9") ||
  character === "-" ||
  character === "." ||
  character === ":" ||
  character === "+";

const tokens = (text: string): string[] | null => {
  const out: string[] = [];
  let current = "";
  for (const character of text) {
    if (character === "(" || character === ")" || character === " " || character === "\t") {
      if (current) out.push(current);
      current = "";
      if (character === "(" || character === ")") out.push(character);
    } else if (isIdCharacter(character)) current += character;
    else return null;
  }
  if (current) out.push(current);
  return out;
};

const canonical = (id: string): string => licenceFor(id)?.id ?? id;

/** The expression `license:` holds, or null when it isn't one (prose, a file's name, nothing). */
export const parseLicenceExpression = (text: string): LicenceExpression | null => {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.length > MAX_LENGTH) return null;
  const list = tokens(trimmed);
  if (!list || list.length === 0) return null;
  let at = 0;
  const isOperator = (token: string | undefined, name: string) => token?.toUpperCase() === name;
  const isId = (token: string | undefined): token is string =>
    token !== undefined &&
    token !== "(" &&
    token !== ")" &&
    !["AND", "OR", "WITH"].includes(token.toUpperCase()) &&
    /^[A-Za-z0-9][A-Za-z0-9.:+-]{0,99}$/.test(token) &&
    // A `+` ("or later") only once, at the end, as SPDX writes it.
    !token.slice(0, -1).includes("+");

  const parseOr = (): LicenceExpression | null => {
    const parts = [parseAnd()];
    while (isOperator(list[at], "OR")) {
      at += 1;
      parts.push(parseAnd());
    }
    const read = parts.filter((part): part is LicenceExpression => part !== null);
    if (read.length !== parts.length) return null;
    return read.length === 1 ? (read[0] ?? null) : { kind: "or", parts: read };
  };
  const parseAnd = (): LicenceExpression | null => {
    const parts = [parseOne()];
    while (isOperator(list[at], "AND")) {
      at += 1;
      parts.push(parseOne());
    }
    const read = parts.filter((part): part is LicenceExpression => part !== null);
    if (read.length !== parts.length) return null;
    return read.length === 1 ? (read[0] ?? null) : { kind: "and", parts: read };
  };
  const parseOne = (): LicenceExpression | null => {
    const token = list[at];
    if (token === "(") {
      at += 1;
      const inner = parseOr();
      if (list[at] !== ")") return null;
      at += 1;
      return inner;
    }
    if (!isId(token)) return null;
    at += 1;
    if (isOperator(list[at], "WITH")) {
      const exception = list[at + 1];
      if (!isId(exception)) return null;
      at += 2;
      return { kind: "id", id: spdxSpelling(token), exception };
    }
    return { kind: "id", id: spdxSpelling(token) };
  };

  const expression = parseOr();
  return expression && at === list.length ? expression : null;
};

/** Every licence id the expression names. */
export const licenceIds = (expression: LicenceExpression): string[] =>
  expression.kind === "id" ? [expression.id] : expression.parts.flatMap(licenceIds);

/** The expression written out, as the manifest's `license` records it. */
export const formatLicenceExpression = (expression: LicenceExpression, inner = false): string => {
  if (expression.kind === "id")
    return expression.exception ? `${expression.id} WITH ${expression.exception}` : expression.id;
  const text = expression.parts
    .map((part) => formatLicenceExpression(part, true))
    .join(expression.kind === "and" ? " AND " : " OR ");
  return inner ? `(${text})` : text;
};

/** Every licence both must hold: the expressions joined by AND, each id once. */
export const allOf = (expressions: readonly LicenceExpression[]): LicenceExpression | null => {
  const seen = new Set<string>();
  const parts: LicenceExpression[] = [];
  for (const expression of expressions) {
    const flat = expression.kind === "and" ? expression.parts : [expression];
    for (const part of flat) {
      const key = formatLicenceExpression(part);
      if (seen.has(key)) continue;
      seen.add(key);
      parts.push(part);
    }
  }
  if (parts.length === 0) return null;
  return parts.length === 1 ? (parts[0] ?? null) : { kind: "and", parts };
};

/**
 * Whether the instance's list allows the expression, and if not, the ids that stand in the way:
 * for AND every one not listed, for OR the ones of every choice (none of them works).
 */
export const allowedBy = (
  expression: LicenceExpression,
  listed: readonly string[],
): { allowed: boolean; missing: string[] } => {
  const set = new Set(listed.map((id) => canonical(id).toLowerCase()));
  const walk = (node: LicenceExpression): { allowed: boolean; missing: string[] } => {
    if (node.kind === "id")
      // `NONE`, `NOASSERTION` and exceptions are never a licence that allows reuse, listed or not.
      return set.has(canonical(node.id).toLowerCase()) && !isNotALicence(node.id)
        ? { allowed: true, missing: [] }
        : { allowed: false, missing: [node.id] };
    const results = node.parts.map(walk);
    if (node.kind === "and") {
      const missing = results.flatMap((result) => result.missing);
      return { allowed: missing.length === 0, missing };
    }
    if (results.some((result) => result.allowed)) return { allowed: true, missing: [] };
    return { allowed: false, missing: results.flatMap((result) => result.missing) };
  };
  const result = walk(expression);
  return { allowed: result.allowed, missing: [...new Set(result.missing)] };
};
