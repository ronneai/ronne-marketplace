"use server";

import { revalidatePath } from "next/cache";
import { errorText } from "@/i18n/errors";
import {
  addGitRepository,
  removeGitRepository,
  testGitConnection,
  updateGitRepository,
} from "@/server/domains/git/actions/git-repositories";
import {
  GitError,
  GitUrlRefusedError,
  InvalidGitRepositoryError,
} from "@/server/domains/git/exceptions/errors";
import type { GitRepositoryInput } from "@/server/domains/git/services/git-repositories";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import type { GitFormState, GitRemoveState } from "./types";

const SETTINGS = "/admin/settings";

/** The form as typed. The token travels only in this request, and only when typed. */
const inputOf = (form: FormData): GitRepositoryInput => {
  const get = (name: string) => String(form.get(name) ?? "");
  return {
    name: get("name"),
    url: get("url"),
    hostKind: get("hostKind"),
    branch: get("branch"),
    use: get("use"),
    username: get("username"),
    token: get("token"),
    removeToken: form.get("removeToken") === "on",
  };
};

/** The form field an error is about, so the form can point at it. */
const fieldOf = (error: GitError): string | undefined => {
  if (error instanceof InvalidGitRepositoryError)
    return error.field === "noAuthSecret" ? "token" : error.field;
  if (error instanceof GitUrlRefusedError) return "url";
  if (error.name === "GitRepositoryNameTakenError") return "name";
  return undefined;
};

/**
 * Saves the repository form (152): a new repository without an id, an edit with one. Test
 * connection posts the same form with `intent=test`, and saves nothing.
 */
export const saveGitRepositoryFromForm = serverAction(
  async (_previous: GitFormState, form: FormData): Promise<GitFormState> => {
    const headers = await requestHeaders();
    const id = String(form.get("id") ?? "") || null;
    const input = inputOf(form);
    try {
      if (form.get("intent") === "test")
        return { test: await testGitConnection(headers, input, id) };
      if (id) await updateGitRepository(headers, id, input);
      else await addGitRepository(headers, input);
      revalidatePath(SETTINGS);
      return { done: "saved" };
    } catch (error) {
      if (error instanceof GitError)
        return { error: await errorText(error), field: fieldOf(error) };
      throw error;
    }
  },
);

/** Removes a repository and its token (152). */
export const removeGitRepositoryFromForm = serverAction(
  async (_previous: GitRemoveState, form: FormData): Promise<GitRemoveState> => {
    try {
      await removeGitRepository(await requestHeaders(), String(form.get("id") ?? ""));
      revalidatePath(SETTINGS);
      return { done: "removed" };
    } catch (error) {
      if (error instanceof GitError) return { error: await errorText(error) };
      throw error;
    }
  },
);
