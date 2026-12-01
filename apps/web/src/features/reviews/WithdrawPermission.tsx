"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { FieldError } from "@/components/ui/Field";
import { withdrawPermissionAction } from "./actions";
import type { ReviewActionState } from "./types";

/**
 * Root withdraws an imported item's permission note when its author asks (154): the flag turns to
 * *Permission withdrawn* and the item is never pushed again. Confirmed first: there's no undo short
 * of importing it again with a new note.
 */
export const WithdrawPermission = ({ id }: { id: string }) => {
  const t = useTranslations("author.review.imported.withdraw");
  const [state, action, pending] = useActionState<ReviewActionState, FormData>(
    withdrawPermissionAction.bind(null, id),
    {},
  );
  return (
    <form action={action} aria-label={t("label")} className="grid gap-2 pt-1">
      <label className="flex items-start gap-2 text-sm text-fg">
        <input type="checkbox" name="confirm" required className="mt-0.5 size-4" />
        <span>{t("confirm")}</span>
      </label>
      <div>
        <Button type="submit" variant="destructive" disabled={pending}>
          {t("button")}
        </Button>
      </div>
      {state.error ? <FieldError id="withdraw-error">{state.error}</FieldError> : null}
    </form>
  );
};
