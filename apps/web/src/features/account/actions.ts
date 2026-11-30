"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LOCALE_COOKIE, localeCookieOptions } from "@/i18n/locale";
import { changePassword, setLocale, signOut } from "@/server/domains/identity/actions/session";
import {
  SIGN_IN_METHODS_PATH,
  setPasswordFromAccount,
  startProviderLink,
  unlinkFromAccount,
} from "@/server/domains/identity/actions/sign-in-methods";
import { SIGN_IN_PATH, safeNextPath } from "@/server/domains/identity/models/route-guard";
import { flashToast } from "@/server/http/flash-toast";
import { requestHeaders } from "@/server/http/request-headers";
import { serverAction } from "@/server/http/server-action";
import type { ChangePasswordFormState, LanguageFormState } from "./types";

/** The change-password form's server action. It works without JavaScript. */
export const changePasswordFromForm = serverAction(
  async (_previous: ChangePasswordFormState, form: FormData): Promise<ChangePasswordFormState> => {
    const next = String(form.get("next") ?? "");
    if (next !== String(form.get("confirm") ?? "")) return { error: "mismatch" };
    const result = await changePassword(await requestHeaders(), {
      current: String(form.get("current") ?? ""),
      next,
      // A box left unticked isn't sent (162): only then are the tokens kept.
      revokeTokens: form.get("revokeTokens") === "on",
    });
    if (result.ok) {
      // Changed, but the session ended right after (200): sign in with the new password.
      if (result.signedOut) redirect(`${SIGN_IN_PATH}?reset=done`);
      // Root asked for this change (128): back to the page they were held from.
      if (result.required) redirect(safeNextPath(String(form.get("returnTo") ?? "")));
      return { changed: true };
    }
    if (result.error === "not_signed_in") redirect(SIGN_IN_PATH);
    return { error: result.error };
  },
  // Replacing the password is what a held person (128) is here to do.
  { whilePasswordHeld: true },
);

/** The user menu's "Sign out". */
export const signOutFromMenu = serverAction(
  async () => {
    await signOut(await requestHeaders());
    redirect(SIGN_IN_PATH);
  },
  // Someone held for two-factor (105) can still sign out.
  { whileHeld: true, whilePasswordHeld: true, whileTermsHeld: true },
);

/**
 * The Language form's server action (feature 129). Saves the choice on the profile, and in the
 * `ronne-locale` cookie, so the sign-in page on this browser follows it too; Automatic clears
 * both. It works without JavaScript: the page comes back in the new language.
 */
export const setLanguageFromForm = serverAction(
  async (_previous: LanguageFormState, form: FormData): Promise<LanguageFormState> => {
    const chosen = String(form.get("language") ?? "");
    const result = await setLocale(await requestHeaders(), chosen === "" ? null : chosen);
    if (!result.ok) {
      if (result.error === "not_signed_in") redirect(SIGN_IN_PATH);
      return { error: "invalid" };
    }
    const jar = await cookies();
    if (result.locale) jar.set(LOCALE_COOKIE, result.locale, localeCookieOptions);
    else jar.delete(LOCALE_COOKIE);
    revalidatePath("/", "layout");
    // Said by the layout once the page is drawn again, in the language just chosen (138).
    await flashToast(result.locale ? "languageSaved" : "languageAutomatic");
    return { saved: result.locale ?? "automatic" };
  },
  // The language switch is open to someone who must replace their password first (128).
  { whilePasswordHeld: true, whileTermsHeld: true },
);

/** Back to Account › Sign-in methods, saying what happened (192). */
const methodsPage = (query: Record<string, string>) =>
  `${SIGN_IN_METHODS_PATH}?${new URLSearchParams(query)}`;

/**
 * A "Link" form on Account › Sign-in methods (192): the password and two-factor code, then the
 * provider's sign-in in link mode, with its state cookie set. Works without JavaScript.
 */
export const linkProviderFromForm = serverAction(async (form: FormData): Promise<void> => {
  const provider = String(form.get("provider") ?? "");
  const result = await startProviderLink(await requestHeaders(), {
    provider,
    password: String(form.get("password") ?? ""),
    code: String(form.get("code") ?? ""),
  });
  if (!result.ok) {
    if (result.error === "not_signed_in") redirect(SIGN_IN_PATH);
    redirect(methodsPage({ error: result.error, provider }));
  }
  (await cookies()).set(result.cookie.name, result.cookie.value, result.cookie.options);
  redirect(result.url);
});

/** An "Unlink" button on Account › Sign-in methods (192). Works without JavaScript. */
export const unlinkProviderFromForm = serverAction(async (form: FormData): Promise<void> => {
  const provider = String(form.get("provider") ?? "");
  const result = await unlinkFromAccount(await requestHeaders(), provider);
  if (!result.ok && result.error === "not_signed_in") redirect(SIGN_IN_PATH);
  revalidatePath(SIGN_IN_METHODS_PATH);
  redirect(methodsPage(result.ok ? { unlinked: provider } : { error: result.error, provider }));
});

/** "Set a password" on Account › Sign-in methods (192), for an account without one. */
export const setPasswordFromForm = serverAction(async (form: FormData): Promise<void> => {
  const result = await setPasswordFromAccount(await requestHeaders(), {
    password: String(form.get("password") ?? ""),
    confirm: String(form.get("confirm") ?? ""),
  });
  if (!result.ok && result.error === "not_signed_in") redirect(SIGN_IN_PATH);
  revalidatePath(SIGN_IN_METHODS_PATH);
  redirect(methodsPage(result.ok ? { passwordSet: "1" } : { error: result.error }));
});
