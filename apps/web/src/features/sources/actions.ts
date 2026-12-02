"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { errorText } from "@/i18n/errors";
import { GitError } from "@/server/domains/git/exceptions/errors";
import { refreshSource } from "@/server/domains/imports/actions/sources";
import { ImportError } from "@/server/domains/imports/exceptions/errors";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import type { RefreshState } from "./types";

/**
 * Refresh (201): reads the source again, one of the person's 60 looks an hour. A read that fails
 * is kept with the listing, which the page shows; what can't be tried at all is said here.
 */
export const refreshSourceAction = serverAction(
  async (_previous: RefreshState, form: FormData): Promise<RefreshState> => {
    const id = form.get("id");
    if (typeof id !== "string") return {};
    try {
      const outcome = await refreshSource(await requestHeaders(), id);
      revalidatePath(`/sources/${id}`);
      revalidatePath("/sources");
      // Root changed or removed the repository while it was read: nothing was kept, so say so.
      if (!outcome.kept)
        return { error: (await getTranslations("author.sources"))("notKept"), at: Date.now() };
      return { done: outcome.error === null, at: Date.now() };
    } catch (error) {
      if (error instanceof ImportError || error instanceof GitError)
        return { error: await errorText(error), at: Date.now() };
      throw error;
    }
  },
);
