import type { ConnectionTest } from "@/server/domains/git/services/git-repositories";

/**
 * What the repository form answers (152): saved, or an error and the field it's about; or, from
 * Test connection, its answer.
 */
export type GitFormState = {
  done?: "saved";
  error?: string;
  field?: string;
  test?: ConnectionTest;
};

/** What Remove answers. */
export type GitRemoveState = { done?: "removed"; error?: string };
