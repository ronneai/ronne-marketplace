"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { CodeInput } from "@/components/ui/CodeInput";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { cancelEmailChangeFromForm, confirmEmailChangeFromForm } from "./actions";
import type { CodeState } from "./types";

/**
 * The code step (197): the six boxes (157, one field without JavaScript) for the code sent to the
 * new address, then *Use another address*, which ends the change and its code.
 */
export const CodeStep = ({
  email,
  expiresAt,
  initial = {},
}: {
  email: string;
  expiresAt: Date;
  initial?: CodeState;
}) => {
  const t = useTranslations("account.email.code");
  const [state, action, pending] = useActionState(confirmEmailChangeFromForm, initial);
  // A wrong code with tries left: the box says so. Anything else ends this code: a notice.
  const boxError =
    state.error === "wrong_code" && (state.attemptsLeft ?? 0) > 0
      ? t("errors.wrong_code", { attemptsLeft: state.attemptsLeft ?? 0 })
      : undefined;
  const ended = state.error && !boxError ? state.error : null;
  return (
    <div className="grid max-w-sm gap-4">
      <div className="grid gap-1">
        <h3 className="text-sm font-semibold text-fg">{t("title", { email })}</h3>
        <p className="text-sm text-muted">
          {t.rich("body", { when: () => <LocalTime value={expiresAt} /> })}
        </p>
      </div>
      {ended ? (
        <Notice
          kind="error"
          title={t(`errors.${ended}`, { attemptsLeft: state.attemptsLeft ?? 0 })}
        />
      ) : null}
      <form action={action} className="grid gap-4" noValidate>
        <CodeInput
          id="code"
          name="code"
          label={t("label")}
          resetKey={state}
          autoFocus
          error={boxError}
        />
        <div>
          <Button type="submit" loading={pending}>
            {t("submit")}
          </Button>
        </div>
      </form>
      <form action={cancelEmailChangeFromForm}>
        <button type="submit" className="text-sm text-link underline-offset-2 hover:underline">
          {t("another")}
        </button>
      </form>
    </div>
  );
};
