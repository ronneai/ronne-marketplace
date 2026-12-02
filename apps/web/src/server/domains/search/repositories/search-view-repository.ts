/** What a viewer may search (142), read from the database for each search. */
export type SearchViewRepository = {
  /**
   * The ids of the workspaces whose items the viewer may find: the ones their lists show (093,
   * 114: for root, all but other users' personal ones), or only `workspace` when one is named and
   * they see it (root, another user's personal one too). None signed out.
   */
  allowedWorkspaceIds(workspace: string | null): Promise<string[]>;
  /** Of these item ids, the ones the catalogue lists for the viewer now. */
  visibleItemIds(ids: readonly string[]): Promise<Set<string>>;
};
