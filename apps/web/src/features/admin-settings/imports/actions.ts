"use server";

import { revalidatePath } from "next/cache";
import { errorText } from "@/i18n/errors";
import { adminSetImportPolicy } from "@/server/domains/settings/actions/imports";
import {
  InvalidImportSettingError,
  SettingsError,
} from "@/server/domains/settings/exceptions/errors";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import { importsInputFrom } from "./imports-input";
import type { ImportsFormState } from "./types";

/** Saves the Imports settings (154). The import page and the menu follow them. */
export const saveImports = serverAction(
  async (_previous: ImportsFormState, form: FormData): Promise<ImportsFormState> => {
    try {
      const { changed } = await adminSetImportPolicy(
        await requestHeaders(),
        importsInputFrom(form),
      );
      revalidatePath("/", "layout");
      return { done: changed ? "saved" : "unchanged" };
    } catch (error) {
      if (error instanceof SettingsError)
        return {
          error: await errorText(error),
          ...(error instanceof InvalidImportSettingError ? { field: error.field } : {}),
        };
      throw error;
    }
  },
);
