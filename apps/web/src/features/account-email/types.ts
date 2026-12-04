import type {
  ConfirmEmailChangeResult,
  RequestEmailChangeResult,
} from "@/server/domains/identity/services/email-change";

/** The refusals the request form says itself; the others draw the page again (197). */
export type RequestError = Exclude<
  Extract<RequestEmailChangeResult, { ok: false }>["error"],
  "not_signed_in" | "no_email" | "provider_owned"
>;

/** What the request form shows after a refusal, and the address typed (197). */
export type RequestState = { error?: RequestError; seconds?: number; email?: string };

/** The refusals the code step says itself (197). */
export type CodeError = Exclude<
  Extract<ConfirmEmailChangeResult, { ok: false }>["error"],
  "not_signed_in" | "no_email" | "provider_owned"
>;

/** What the code step shows after a refused code (197). */
export type CodeState = { error?: CodeError; attemptsLeft?: number };

/** The address of Account › Email. */
export const ACCOUNT_EMAIL_PATH = "/account/email";
