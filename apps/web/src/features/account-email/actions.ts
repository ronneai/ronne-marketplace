"use server";

import { redirect } from "next/navigation";
import {
  cancelEmailChange,
  confirmEmailChange,
  requestEmailChange,
} from "@/server/domains/identity/actions/email-change";
import { SIGN_IN_PATH } from "@/server/domains/identity/models/route-guard";
import { flashToast } from "@/server/http/flash-toast";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import { ACCOUNT_EMAIL_PATH, type CodeState, type RequestState } from "./types";

/**
 * Account › Email's request (197): the new address, the password, and two-factor's code when it's
 * on. A code goes to the address, free or taken alike, and the page comes back at the code step.
 * It works without JavaScript.
 */
export const requestEmailChangeFromForm = serverAction(
  async (_previous: RequestState, form: FormData): Promise<RequestState> => {
    const email = String(form.get("email") ?? "");
    const result = await requestEmailChange(await requestHeaders(), {
      email,
      password: String(form.get("password") ?? ""),
      code: String(form.get("code") ?? ""),
    });
    if (result.ok) redirect(ACCOUNT_EMAIL_PATH);
    if (result.error === "not_signed_in") redirect(SIGN_IN_PATH);
    // Email stopped working, or a provider took the address over: the page says which.
    if (result.error === "no_email" || result.error === "provider_owned")
      redirect(ACCOUNT_EMAIL_PATH);
    return {
      error: result.error,
      email: email.slice(0, 254),
      ...("retryAfterSeconds" in result ? { seconds: result.retryAfterSeconds } : {}),
    };
  },
);

/** The code step (197): the change, then back to the page with a toast. */
export const confirmEmailChangeFromForm = serverAction(
  async (_previous: CodeState, form: FormData): Promise<CodeState> => {
    const result = await confirmEmailChange(await requestHeaders(), {
      code: String(form.get("code") ?? ""),
    });
    if (result.ok) {
      await flashToast("emailChanged");
      redirect(ACCOUNT_EMAIL_PATH);
    }
    if (result.error === "not_signed_in") redirect(SIGN_IN_PATH);
    if (result.error === "no_email" || result.error === "provider_owned")
      redirect(ACCOUNT_EMAIL_PATH);
    return {
      error: result.error,
      ...("attemptsLeft" in result ? { attemptsLeft: result.attemptsLeft } : {}),
    };
  },
);

/** *Use another address*: the open change and its code end, and the form is back (197). */
export const cancelEmailChangeFromForm = serverAction(async () => {
  const result = await cancelEmailChange(await requestHeaders());
  if (!result.ok) redirect(SIGN_IN_PATH);
  redirect(ACCOUNT_EMAIL_PATH);
});
