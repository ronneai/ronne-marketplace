import {
  type AccountRules,
  emailDomain,
  isDomainBlocked,
} from "../../settings/models/account-rules";
import type { SignUpPolicy } from "../../settings/models/sign-up-policy";
import type { IdentityProvider } from "./identity-provider";
import { emailInDomains } from "./identity-provider";
import { isThrowawayDomain, signUpDomainAllowed } from "./sign-up-guard";
import type { CreatedVia } from "./user";

/** The purpose of an email change's code in 190's `email_codes` (subject: the change's id). */
export const EMAIL_CHANGE_PURPOSE = "email_change" as const;

/**
 * The new address as the old one is told it (197): its first character, then `***`, then the
 * domain whole (`g***@newco.com`), so the person recognises it and nobody else learns the box.
 */
export const maskEmail = (email: string): string => {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email.slice(0, 1)}***${email.slice(at)}`;
};

/** What the rules of the way in that made the account need (191). */
export type WayInRules = {
  rules: Pick<AccountRules, "blockedDomains" | "damaged" | "blockThrowaway">;
  /** 190's sign-up domains, for an account made by signing up. */
  signUp: Pick<SignUpPolicy, "domains" | "blockThrowaway">;
  /** The provider that made the account (`provider:<id>`), when it still exists. */
  provider: Pick<IdentityProvider, "domains" | "anyDomain"> | null;
};

/**
 * Whether the account may move to `email` (197): never a domain on the block list (191); for an
 * account made by signing up, one 190 lets in; for one a provider made, one of its domains, or with
 * *Any domain* not a throwaway one when root blocks those. Accounts made at setup, by root, by
 * SCIM, or before 191 have only the block list. A provider deleted since has no domains left to
 * apply: the block list alone.
 */
export const emailAllowedFor = (
  via: CreatedVia,
  email: string,
  wayIn: WayInRules,
): "ok" | "domain_blocked" | "domain_not_allowed" => {
  if (isDomainBlocked(wayIn.rules, email)) return "domain_blocked";
  if (via === "sign_up")
    return signUpDomainAllowed(wayIn.signUp, email) ? "ok" : "domain_not_allowed";
  if (via.startsWith("provider:") && wayIn.provider) {
    const { provider } = wayIn;
    if (provider.anyDomain)
      return wayIn.rules.blockThrowaway && isThrowawayDomain(emailDomain(email))
        ? "domain_not_allowed"
        : "ok";
    return emailInDomains(email, provider.domains) ? "ok" : "domain_not_allowed";
  }
  return "ok";
};
