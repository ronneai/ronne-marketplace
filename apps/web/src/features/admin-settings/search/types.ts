import type { SearchConnectionTest } from "@/server/domains/search/services/shared-search";

/**
 * What the Search tab's Save answers (205): done, an error and its field, or `confirm` when the
 * catalogue would be copied to an engine or address it isn't copied to now: root confirms first.
 */
export type SearchFormState = {
  done?: "saved" | "unchanged";
  error?: string;
  field?: string;
  confirm?: { engine: string; host: string };
};

/** What Test connection answers. */
export type SearchTestState = { result?: SearchConnectionTest };

/** What Rebuild answers. */
export type SearchRebuildState = { done?: "rebuilding" | "nothing" };
