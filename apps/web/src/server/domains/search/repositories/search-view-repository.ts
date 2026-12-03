import type { SearchTextFile } from "../models/search-text";

/** What a viewer may search (142), read from the database for each search. */
export type SearchViewRepository = {
  /**
   * The ids of the workspaces whose items the viewer may find: the ones their lists show (093,
   * 114: for root, all but other users' personal ones), or only `workspace` when one is named and
   * they see it (root, another user's personal one too). None signed out.
   */
  allowedWorkspaceIds(workspace: string | null): Promise<string[]>;
  /**
   * Of these item ids, the ones listed now in one of `workspaceIds` (the allowed ones, read again
   * for this search) that the viewer sees: the item's workspace as the database has it, not as the
   * index last saw it.
   */
  visibleItemIds(ids: readonly string[], workspaceIds: readonly string[]): Promise<Set<string>>;
  /**
   * The files' text of each item's listed version (144), for the snippets, by item id: only for
   * items the viewer sees, read again here, and only those with a row.
   */
  listedTexts(ids: readonly string[]): Promise<Map<string, SearchTextFile[]>>;
};
