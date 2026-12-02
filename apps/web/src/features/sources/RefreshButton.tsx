"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { useKeptActionState } from "@/components/ui/kept-form";
import { Notice } from "@/components/ui/Notice";
import { refreshSourceAction } from "./actions";
import type { RefreshState } from "./types";

/**
 * Refresh (201), on the right of the source's name: reads the source again. The page shows the new
 * listing, or why the read failed; what couldn't be tried at all is said under the button.
 */
export const RefreshButton = ({
  id,
  initial = {},
}: {
  id: string;
  /** Where it starts: what a refresh answered (the tests' way in). */
  initial?: RefreshState;
}) => {
  const t = useTranslations("author.sources");
  const refresh = useKeptActionState(refreshSourceAction, initial);
  return (
    <form
      action={refresh.action}
      onSubmit={refresh.onSubmit}
      className="flex max-w-sm flex-col items-end gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="secondary" loading={refresh.pending}>
        {t("refresh")}
      </Button>
      {refresh.state.error ? <Notice kind="error" title={refresh.state.error} /> : null}
      {refresh.state.done ? (
        <p role="status" className="text-sm text-muted">
          {t("refreshed")}
        </p>
      ) : null}
    </form>
  );
};
