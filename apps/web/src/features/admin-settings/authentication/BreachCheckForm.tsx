"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Help } from "@/components/help/Help";
import { Button } from "@/components/ui/Button";
import { useKeptActionState } from "@/components/ui/kept-form";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { useToastWhen } from "@/components/ui/toast";
import { saveBreachCheck } from "./breach-check-actions";
import type { BreachCheckFormState } from "./breach-check-types";

/**
 * Admin › Settings › Authentication › Passwords' Breached passwords panel (196): what the offline
 * blocklist does (always), and the switch for Have I Been Pwned's range check, off until root turns
 * it on, with what it sends and when it last didn't answer.
 */
export const BreachCheckForm = ({
  policy,
  initial = {},
}: {
  /** `lastFailedAt` as ISO text: a server component can't pass a Date to a client one. */
  policy: { enabled: boolean; lastFailedAt: string | null };
  initial?: BreachCheckFormState;
}) => {
  const t = useTranslations("admin.settings.breachCheck");
  const { state, action, pending, onSubmit } = useKeptActionState(saveBreachCheck, initial);
  const fresh = state !== initial;
  useToastWhen(state, fresh && state.done ? t(`done.${state.done}`) : null);
  const [enabled, setEnabled] = useState(policy.enabled);
  return (
    <form
      action={action}
      onSubmit={onSubmit}
      aria-label={t("title")}
      className="grid gap-5"
      noValidate
    >
      <div className="grid gap-1">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-fg">{t("title")}</h2>
          <Help id="breached-passwords" />
        </div>
        <p className="text-sm text-muted">{t("intro")}</p>
      </div>
      {state.error ? <Notice kind="error" title={state.error} /> : null}
      <label htmlFor="breach-check-enabled" className="flex items-start gap-2 text-sm text-fg">
        <input
          id="breach-check-enabled"
          name="enabled"
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="mt-0.5 size-4 accent-(--accent)"
        />
        <span className="grid gap-0.5">
          <span className="font-semibold">{t("enabled")}</span>
          <span className="text-muted">{t("enabledHint")}</span>
        </span>
      </label>
      <Notice kind="info" title={t("privacyTitle")}>
        <p>{t("privacy")}</p>
        <p className="mt-1">{t("failOpen")}</p>
      </Notice>
      {policy.lastFailedAt ? (
        <p className="text-sm text-muted">
          {t.rich("lastFailed", { when: () => <LocalTime value={policy.lastFailedAt ?? ""} /> })}
        </p>
      ) : null}
      <div>
        <Button type="submit" loading={pending}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
};
