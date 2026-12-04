"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { FieldError, Label, TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { requestEmailChangeFromForm } from "./actions";
import type { RequestError, RequestState } from "./types";

/** The refusals said under a field; the rest in a notice above the form. */
const FIELD_OF: Partial<Record<RequestError, "email" | "password" | "code">> = {
  invalid_email: "email",
  same_email: "email",
  domain_not_allowed: "email",
  wrong_password: "password",
  code_required: "code",
  wrong_code: "code",
  used: "code",
};

/**
 * Account › Email's form (197): the new address, the password, and two-factor's code when it's on.
 * The password and the code are never kept after a submit.
 */
export const RequestForm = ({
  twoFactor,
  initial = {},
}: {
  twoFactor: boolean;
  initial?: RequestState;
}) => {
  const t = useTranslations("account.email");
  const [state, action, pending] = useActionState(requestEmailChangeFromForm, initial);
  const field = state.error ? FIELD_OF[state.error] : undefined;
  const message = state.error ? t(`errors.${state.error}`, { seconds: state.seconds ?? 0 }) : null;
  const errorOn = (name: "email" | "password" | "code") =>
    field === name ? (message ?? undefined) : undefined;
  const passwordError = errorOn("password");
  const codeError = errorOn("code");
  return (
    <form action={action} className="grid max-w-sm gap-4" noValidate>
      {message && !field ? <Notice kind="error" title={message} /> : null}
      <TextField
        id="email"
        name="email"
        type="email"
        label={t("newEmail")}
        autoComplete="email"
        maxLength={254}
        required
        defaultValue={state.email}
        error={errorOn("email")}
      />
      <div className="grid gap-1.5">
        <Label htmlFor="password">{t("password")}</Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          required
          maxLength={128}
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={passwordError ? "password-error" : undefined}
        />
        <FieldError id="password-error">{passwordError}</FieldError>
      </div>
      {twoFactor ? (
        <TextField
          id="code"
          name="code"
          label={t("twoFactorCode")}
          autoComplete="one-time-code"
          inputMode="text"
          maxLength={32}
          required
          error={codeError}
        />
      ) : null}
      <div>
        <Button type="submit" loading={pending}>
          {t("submit")}
        </Button>
      </div>
    </form>
  );
};
