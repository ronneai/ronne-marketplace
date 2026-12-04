import MiniSearch, { type SearchResult } from "minisearch";
import {
  foldTerm,
  indexedBytes,
  MATCH_FIELDS,
  type MatchField,
  type SearchDocument,
  type SearchHit,
  type SearchIndex,
  type SearchQuery,
  WORD_SEPARATOR,
} from "../models/search";

export { foldTerm };

/** Name and old names first, then keywords, the description, then files (142, 144's ranking). */
const BOOST = { name: 8, aliases: 8, keywords: 4, description: 1, contents: 0.5 };
const FIELD_OF: Record<string, MatchField> = {
  name: "name",
  aliases: "alias",
  keywords: "keywords",
  description: "description",
  contents: "contents",
};
/** A typo is allowed from this many letters (142). */
const TYPO_FROM = 5;

type Stored = { workspaceId: string; type: string; name: string };

/**
 * The built-in engine (142): MiniSearch in this process, chosen over Orama in task 2. Words match
 * as written or, the last one, by its start; one typo from five letters; no word forms (stemming)
 * in any language. Nothing outside this file imports MiniSearch.
 */
export const miniSearchIndex = (): SearchIndex => {
  const fingerprints = new Map<string, string>();
  const sizes = new Map<string, number>();
  const engine = new MiniSearch<SearchDocument>({
    fields: ["name", "aliases", "keywords", "description", "contents"],
    storeFields: ["workspaceId", "type", "name"],
    extractField: (document, field) => {
      const value = (document as Record<string, unknown>)[field];
      return Array.isArray(value) ? value.join(" ") : String(value ?? "");
    },
    // The snippets find words the same way (144).
    tokenize: (text) => text.split(WORD_SEPARATOR),
    processTerm: (term) => foldTerm(term) || null,
  });

  return {
    kind: "process",
    supports: { snippets: false },

    put: async (documents) => {
      for (const document of documents) {
        if (engine.has(document.id)) engine.replace(document);
        else engine.add(document);
        fingerprints.set(document.id, document.fingerprint);
        sizes.set(document.id, indexedBytes(document));
      }
    },

    remove: async (ids) => {
      for (const id of ids) {
        if (engine.has(id)) engine.discard(id);
        fingerprints.delete(id);
        sizes.delete(id);
      }
    },

    fingerprints: async () => new Map(fingerprints),

    stats: async () => {
      let bytes = 0;
      for (const size of sizes.values()) bytes += size;
      return { documents: fingerprints.size, bytes };
    },

    search: async ({ text, workspaceIds, types, limit }: SearchQuery): Promise<SearchHit[]> => {
      if (workspaceIds.length === 0 || limit <= 0) return [];
      const allowed = new Set(workspaceIds);
      const wanted = types ? new Set<string>(types) : null;
      const results = engine.search(text, {
        boost: BOOST,
        combineWith: "AND",
        prefix: (_term, index, terms) => index === terms.length - 1,
        fuzzy: (term) => (term.length >= TYPO_FROM ? 1 : false),
        filter: (result) => {
          const stored = result as SearchResult & Stored;
          return allowed.has(stored.workspaceId) && (!wanted || wanted.has(stored.type));
        },
      }) as (SearchResult & Stored)[];
      const ranked = results.map((result) => {
        const fields = new Set(
          Object.values(result.match)
            .flat()
            .map((field) => FIELD_OF[field]),
        );
        const matches = MATCH_FIELDS.filter((field) => fields.has(field));
        const contentsTerms = Object.entries(result.match)
          .filter(([, found]) => found.includes("contents"))
          .map(([term]) => term);
        return {
          result,
          matches,
          contentsTerms,
          tier: MATCH_FIELDS.indexOf(matches[0] ?? "contents"),
        };
      });
      // By the best field matched first (name, old name, keywords, description: 142), as the score
      // alone weighs a word by how rare it is in each field: in every name but one item's keywords,
      // the keyword match would come first. Then the score; equal ones in name order, so the same
      // query always answers in the same order.
      ranked.sort(
        (a, b) =>
          a.tier - b.tier ||
          b.result.score - a.result.score ||
          a.result.name.localeCompare(b.result.name) ||
          a.result.id.localeCompare(b.result.id),
      );
      return ranked.slice(0, limit).map(({ result, matches, contentsTerms }) => ({
        id: String(result.id),
        matches,
        ...(contentsTerms.length > 0 ? { contentsTerms } : {}),
      }));
    },
  };
};
