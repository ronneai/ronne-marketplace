import {
  foldTerm,
  indexedBytes,
  MATCH_FIELDS,
  type MatchField,
  type SearchDocument,
  type SearchHit,
  type SearchIndex,
  WORD_SEPARATOR,
} from "../models/search";

/** A typo is allowed from this many letters (142). */
const TYPO_FROM = 5;
/** Each field's weight within a tier (as 142's boosts): only breaks ties of the best field. */
const WEIGHT: Record<MatchField, number> = {
  name: 8,
  alias: 8,
  keywords: 4,
  description: 1,
  contents: 0.5,
};

const words = (value: string) =>
  value
    .split(WORD_SEPARATOR)
    .map(foldTerm)
    .filter((word) => word.length > 0);

/** Whether `a` and `b` are at most one insertion, deletion or substitution apart. */
const oneEditApart = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
};

/**
 * An engine-free index that meets the search contract (205's `searchIndexContract`): words as the
 * built-in engine splits and folds them, every word needed, the last by its start, one typo from
 * five letters, results by their best field, then weight, then name. For the search service's tests,
 * and, with `kind: "shared"`, as the external engine 205's switch and fallback are tested against.
 */
export const fakeSearchIndex = (
  kind: SearchIndex["kind"] = "process",
): SearchIndex & { documents: Map<string, SearchDocument> } => {
  const documents = new Map<string, SearchDocument>();
  const fieldsOf = (document: SearchDocument): [MatchField, string[]][] => [
    ["name", words(document.name)],
    ["alias", document.aliases.flatMap(words)],
    ["keywords", document.keywords.flatMap(words)],
    ["description", words(document.description)],
    ["contents", words(document.contents ?? "")],
  ];
  const matchesTerm = (word: string, query: string, last: boolean) =>
    word === query ||
    (last && word.startsWith(query)) ||
    (query.length >= TYPO_FROM && oneEditApart(word, query));

  return {
    kind,
    supports: { snippets: false },
    documents,
    put: async (list) => {
      for (const document of list) documents.set(document.id, document);
    },
    remove: async (ids) => {
      for (const id of ids) documents.delete(id);
    },
    fingerprints: async () =>
      new Map([...documents.values()].map((document) => [document.id, document.fingerprint])),
    stats: async () => ({
      documents: documents.size,
      bytes: [...documents.values()].reduce((sum, document) => sum + indexedBytes(document), 0),
    }),
    search: async ({ text, workspaceIds, types, limit }) => {
      const query = words(text);
      if (query.length === 0 || workspaceIds.length === 0 || limit <= 0) return [];
      const ranked = [...documents.values()]
        .filter((document) => workspaceIds.includes(document.workspaceId))
        .filter((document) => !types || types.includes(document.type))
        .flatMap((document) => {
          const fields = fieldsOf(document);
          const matched = new Set<MatchField>();
          const contentsTerms = new Set<string>();
          let weight = 0;
          for (const [position, term] of query.entries()) {
            const last = position === query.length - 1;
            let found = false;
            for (const [field, list] of fields) {
              const hits = list.filter((word) => matchesTerm(word, term, last));
              if (hits.length === 0) continue;
              found = true;
              matched.add(field);
              weight += WEIGHT[field];
              if (field === "contents") for (const word of hits) contentsTerms.add(word);
            }
            if (!found) return [];
          }
          const matches = MATCH_FIELDS.filter((field) => matched.has(field));
          const hit: SearchHit = {
            id: document.id,
            matches,
            ...(contentsTerms.size > 0 ? { contentsTerms: [...contentsTerms] } : {}),
          };
          return [{ hit, document, weight, tier: MATCH_FIELDS.indexOf(matches[0] ?? "contents") }];
        });
      ranked.sort(
        (a, b) =>
          a.tier - b.tier ||
          b.weight - a.weight ||
          a.document.name.localeCompare(b.document.name) ||
          a.document.id.localeCompare(b.document.id),
      );
      return ranked.slice(0, limit).map(({ hit }) => hit);
    },
  };
};
