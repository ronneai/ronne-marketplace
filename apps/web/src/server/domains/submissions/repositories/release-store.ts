import type { ItemRepository } from "../../items/repositories/item-repository";
import type { SearchTextRepository } from "../../search/repositories/search-text-repository";
import type { SubmissionRepository } from "./submission-repository";

/**
 * One transaction over submissions and items, for publishing (feature 015): the submission
 * becomes `published` in the same transaction that creates its version, or neither happens. The
 * version's text for search (144) is written in it too.
 */
export interface ReleaseStore {
  transaction<T>(
    work: (tx: {
      submissions: SubmissionRepository;
      items: ItemRepository;
      searchTexts: SearchTextRepository;
    }) => Promise<T>,
  ): Promise<T>;
}
