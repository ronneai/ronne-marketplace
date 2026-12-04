"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { errorText } from "@/i18n/errors";
import {
  dropSearchIndexFor,
  forgetChosenEngine,
  rebuildSearchIndexFor,
  testSearchConnectionFor,
} from "@/server/domains/search/actions/search";
import { SearchEngineFailure } from "@/server/domains/search/models/external-search";
import {
  checkTypedSearchAddress,
  searchEngineSettings,
  setSearchEngine,
} from "@/server/domains/settings/actions/search-engine";
import {
  InvalidSearchCredentialsError,
  InvalidSearchEngineError,
  InvalidSearchIndexError,
  SettingsError,
} from "@/server/domains/settings/exceptions/errors";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import { copiesElsewhere, hostOf } from "./confirm";
import type { SearchFormState, SearchRebuildState, SearchTestState } from "./types";

const SETTINGS = "/admin/settings";

/** The form field an error is about; the address's errors are every other kind. */
const fieldOf = (error: SettingsError): string => {
  if (error instanceof InvalidSearchEngineError) return "engine";
  if (error instanceof InvalidSearchIndexError) return "index";
  if (error instanceof InvalidSearchCredentialsError) return "credentials";
  return "url";
};

/**
 * Saves the search engine (205). Copying the catalogue to another engine or address asks first
 * (`confirm`); switching back to Built-in may delete the external index first, and saves nothing
 * if that fails. Credentials travel only in this request, and only when typed.
 */
export const saveSearchEngine = serverAction(
  async (_previous: SearchFormState, form: FormData): Promise<SearchFormState> => {
    const headers = await requestHeaders();
    const get = (name: string) => String(form.get(name) ?? "");
    try {
      const { shown } = await searchEngineSettings(headers);
      // A part the environment sets isn't in the form: it stays as it is.
      const engine = shown.engineFrom === "environment" ? shown.engine : get("engine");
      const url = shown.urlFrom === "environment" ? (shown.url ?? "") : get("url");
      if (copiesElsewhere(shown, { engine, url }) && get("confirm") !== "yes") {
        // Root's address is checked first: never asked to confirm a copy the save would refuse.
        if (shown.urlFrom !== "environment") await checkTypedSearchAddress(headers, url);
        return { confirm: { engine, host: hostOf(url) } };
      }
      if (engine === "builtin" && shown.engine !== "builtin" && get("deleteIndex") === "on") {
        try {
          await dropSearchIndexFor(headers);
        } catch (error) {
          if (!(error instanceof SearchEngineFailure)) throw error;
          const t = await getTranslations("admin.settings.search");
          return { error: t("deleteFailed", { reason: t(`failures.${error.kind}`) }) };
        }
      }
      const { changed } = await setSearchEngine(headers, {
        engine: get("engine"),
        url: get("url"),
        index: get("index"),
        username: get("username"),
        password: form.get("password") ?? "",
        apiKey: form.get("apiKey") ?? "",
        removeCredentials: get("removeCredentials"),
      });
      forgetChosenEngine();
      revalidatePath(SETTINGS);
      return { done: changed ? "saved" : "unchanged" };
    } catch (error) {
      if (error instanceof SettingsError)
        return { error: await errorText(error), field: fieldOf(error) };
      throw error;
    }
  },
);

/** Test connection, on the engine saved (205). */
export const testSearchEngine = serverAction(
  async (_previous: SearchTestState, _form: FormData): Promise<SearchTestState> => ({
    result: await testSearchConnectionFor(await requestHeaders()),
  }),
);

/** Rebuild the external index (205). */
export const rebuildSearchEngine = serverAction(
  async (_previous: SearchRebuildState, _form: FormData): Promise<SearchRebuildState> => {
    const done = await rebuildSearchIndexFor(await requestHeaders());
    revalidatePath(SETTINGS);
    return { done: done ? "rebuilding" : "nothing" };
  },
);
