import {
  MATCH_FIELDS,
  type MatchField,
  type SearchDocument,
  type SearchIndex,
} from "../models/search";

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const words = (value: string) =>
  fold(value)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * An engine-free index for the search service's tests: a word matches a field's word that starts
 * with it, every word must match, and results come in the order documents were put. `kind` is
 * chosen, to test a shared index's paths.
 */
export const fakeSearchIndex = (
  kind: SearchIndex["kind"] = "process",
): SearchIndex & {
  documents: Map<string, SearchDocument>;
} => {
  const documents = new Map<string, SearchDocument>();
  const fieldsOf = (document: SearchDocument): [MatchField, string[]][] => [
    ["name", words(document.name)],
    ["alias", document.aliases.flatMap(words)],
    ["keywords", document.keywords.flatMap(words)],
    ["description", words(document.description)],
    ["contents", words(document.contents ?? "")],
  ];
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
    search: async ({ text, workspaceIds, types, limit }) => {
      const query = words(text);
      if (query.length === 0) return [];
      return [...documents.values()]
        .filter((document) => workspaceIds.includes(document.workspaceId))
        .filter((document) => !types || types.includes(document.type))
        .flatMap((document) => {
          const fields = fieldsOf(document);
          const matched = new Set<MatchField>();
          for (const word of query) {
            const hit = fields.filter(([, list]) => list.some((w) => w.startsWith(word)));
            if (hit.length === 0) return [];
            for (const [field] of hit) matched.add(field);
          }
          return [{ id: document.id, matches: MATCH_FIELDS.filter((f) => matched.has(f)) }];
        })
        .slice(0, limit);
    },
  };
};
