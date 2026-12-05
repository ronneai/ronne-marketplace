"use server";

import { revalidatePath } from "next/cache";
import { errorText } from "@/i18n/errors";
import { adminSetBreachCheckPolicy } from "@/server/domains/settings/actions/breach-check";
import { SettingsError } from "@/server/domains/settings/exceptions/errors";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import type { BreachCheckFormState } from "./breach-check-types";

/** Turns Have I Been Pwned's range check on or off (196): the next new password follows it. */
export const saveBreachCheck = serverAction(
  async (_previous: BreachCheckFormState, form: FormData): Promise<BreachCheckFormState> => {
    try {
      const { changed } = await adminSetBreachCheckPolicy(await requestHeaders(), {
        enabled: form.get("enabled") === "on",
      });
      revalidatePath("/admin/settings");
      return { done: changed ? "saved" : "unchanged" };
    } catch (error) {
      if (error instanceof SettingsError) return { error: await errorText(error) };
      throw error;
    }
  },
);
