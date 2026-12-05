import { MESSAGE_FOR_PEOPLE } from "../../../log/message-for-people";
/** Errors the identity domain raises. http/ and the setup script turn them into messages. */
export class IdentityError extends Error {
  override readonly name: string = "IdentityError";
  // Its messages are for people and may name items: the logs write its name and code only.
  readonly [MESSAGE_FOR_PEOPLE] = true;

  constructor(message: string) {
    super(message);
  }
}

export class InvalidEmailError extends IdentityError {
  override readonly name: string = "InvalidEmailError";
  constructor(readonly email: string) {
    super(`"${email}" isn't a valid email address.`);
  }
}

export class InvalidNameError extends IdentityError {
  override readonly name: string = "InvalidNameError";
  constructor() {
    super("The display name can't be empty, and has at most 255 characters.");
  }
}

/** Why a new password was refused: its length (003), or the blocklist (196). */
export type InvalidPasswordReason = "too_short" | "too_long" | "common";

export class InvalidPasswordError extends IdentityError {
  override readonly name: string = "InvalidPasswordError";
  constructor(
    readonly reason: InvalidPasswordReason,
    readonly limit: number = 0,
  ) {
    super(
      reason === "too_short"
        ? `The password needs at least ${limit} characters.`
        : reason === "too_long"
          ? `The password can have at most ${limit} characters.`
          : "This password is too common or appears in known data breaches. Choose another.",
    );
  }
}

export class RootAlreadyExistsError extends IdentityError {
  override readonly name: string = "RootAlreadyExistsError";
  constructor(readonly email: string) {
    super(`A root account already exists (${email}). Setup never creates another.`);
  }
}

export class RootNotFoundError extends IdentityError {
  override readonly name: string = "RootNotFoundError";
  constructor() {
    super("There's no root account yet. Run `pnpm run setup` to create one.");
  }
}

/** reset-root-password with several roots and no `--email` (059). */
export class WhichRootError extends IdentityError {
  override readonly name: string = "WhichRootError";
  constructor(readonly count: number) {
    super(`There are ${count} root accounts. Say which with --email.`);
  }
}

/** reset-root-password's `--email` names someone who isn't root: it never promotes (059). */
export class NotARootError extends IdentityError {
  override readonly name: string = "NotARootError";
  constructor(readonly email: string) {
    super(`${email} isn't a root account.`);
  }
}

export class NotConfiguredError extends IdentityError {
  override readonly name: string = "NotConfiguredError";
  constructor() {
    super(
      "Ronne AI Marketplace isn't set up yet: there's no DATABASE_URL or AUTH_SECRET. Run `pnpm run setup`.",
    );
  }
}

export class ForbiddenError extends IdentityError {
  override readonly name: string = "ForbiddenError";
  constructor(readonly permission: string) {
    super(`You don't have permission to do this (${permission}).`);
  }
}

export class UserNotFoundError extends IdentityError {
  override readonly name: string = "UserNotFoundError";
  constructor() {
    super("That user doesn't exist.");
  }
}

/** The account was erased (103): nothing may change it, sign in to it or provision it again. */
export class UserErasedError extends IdentityError {
  override readonly name: string = "UserErasedError";
  constructor() {
    super("That account was erased. It can't be changed, signed in to or provisioned again.");
  }
}

/** Erase's confirmation (103): the typed email isn't the account's. */
export class EraseConfirmationError extends IdentityError {
  override readonly name: string = "EraseConfirmationError";
  constructor() {
    super("Type the account's email exactly as shown to erase it.");
  }
}

/** Asking for a new password of an account that has none, as one made by a provider's sign-in (128). */
export class NoPasswordError extends IdentityError {
  override readonly name: string = "NoPasswordError";
  constructor() {
    super(
      "That account has no password (it signs in with a provider), so there is none to replace.",
    );
  }
}

export class EmailTakenError extends IdentityError {
  override readonly name: string = "EmailTakenError";
  constructor(readonly email: string) {
    super(`A user with the email ${email} already exists.`);
  }
}

/** Root's Reset password on an account a SCIM-enabled provider manages, without the box (192). */
export class ScimResetNeedsConfirmError extends IdentityError {
  override readonly name: string = "ScimResetNeedsConfirmError";
  constructor() {
    super(
      "A provider manages this account through SCIM: tick the box to confirm the reset, as the password will outlive its removal there.",
    );
  }
}

/** A root acting on their own row: another root changes it (feature 059). */
export class CannotModifySelfError extends IdentityError {
  override readonly name: string = "CannotModifySelfError";
  constructor() {
    super(
      "You can't change your own role or account here. Change your password in Account; another root can change the rest.",
    );
  }
}

/** The change would leave no enabled root, and the instance unmanageable (feature 059). */
export class LastRootError extends IdentityError {
  override readonly name: string = "LastRootError";
  constructor() {
    super("This would leave the instance without an active root. Make someone else root first.");
  }
}

export class InvalidRoleError extends IdentityError {
  override readonly name: string = "InvalidRoleError";
  constructor(readonly role: string) {
    super(`"${role}" isn't a role. Use user or root; moderator is a role in a workspace.`);
  }
}

export class InvalidTokenNameError extends IdentityError {
  override readonly name: string = "InvalidTokenNameError";
  constructor() {
    super("A token name needs 1 to 100 characters.");
  }
}

export class InvalidTokenLifetimeError extends IdentityError {
  override readonly name: string = "InvalidTokenLifetimeError";
  constructor(readonly value: string) {
    super(`"${value}" isn't a token lifetime. Use 30, 90 or 365 days, or no expiry.`);
  }
}

/**
 * A lifetime longer than root's longest (162): a dialog left open while the policy changed, or a
 * hand-made request. `days` is the longest this person may choose now.
 */
export class TokenLifetimeTooLongError extends IdentityError {
  override readonly name: string = "TokenLifetimeTooLongError";
  readonly code = "token_lifetime_too_long";
  constructor(readonly days: number) {
    super(`The longest lifetime is now ${days} days.`);
  }
}

export class TokenLimitError extends IdentityError {
  override readonly name: string = "TokenLimitError";
  constructor(readonly limit: number) {
    super(`You have ${limit} active tokens, the most allowed. Revoke an old token first.`);
  }
}

export class TokenNameTakenError extends IdentityError {
  override readonly name: string = "TokenNameTakenError";
  constructor(readonly tokenName: string) {
    super(`You already have an active token named "${tokenName}".`);
  }
}

export class TokenNotFoundError extends IdentityError {
  override readonly name: string = "TokenNotFoundError";
  constructor() {
    super("That token doesn't exist, or isn't yours.");
  }
}

/** An identity provider id that breaks the rules (106): it is in the redirect URI, chosen once. */
export class InvalidProviderIdError extends IdentityError {
  override readonly name: string = "InvalidProviderIdError";
  constructor(readonly id: string) {
    super(
      "A provider id has 3 to 32 lowercase letters, digits and dashes, starts and ends with a letter or digit, and isn't credential.",
    );
  }
}

export class ProviderIdTakenError extends IdentityError {
  override readonly name: string = "ProviderIdTakenError";
  constructor(readonly id: string) {
    super(`Another provider already has the id ${id}.`);
  }
}

export class InvalidProviderDomainsError extends IdentityError {
  override readonly name: string = "InvalidProviderDomainsError";
  /** `named` when a domain was typed wrong, `empty` when none was: which sentence to say. */
  readonly shape: "named" | "empty";
  constructor(readonly domain: string) {
    super(
      domain
        ? `"${domain}" isn't an email domain. Write domains like example.com, separated by commas.`
        : "Write email domains like example.com, separated by commas.",
    );
    this.shape = domain ? "named" : "empty";
  }
}

/** What root typed for a provider is incomplete or wrong; `fields` names each field and why. */
export class InvalidProviderConfigError extends IdentityError {
  override readonly name: string = "InvalidProviderConfigError";
  constructor(readonly fields: Record<string, string>) {
    super(Object.values(fields).join(" "));
  }
}

export class InvalidProviderNameError extends IdentityError {
  override readonly name: string = "InvalidProviderNameError";
  constructor() {
    super("The display name needs 1 to 100 characters.");
  }
}

export class UnknownProviderTypeError extends IdentityError {
  override readonly name: string = "UnknownProviderTypeError";
  constructor(readonly type: string) {
    super(`"${type}" isn't a kind of identity provider Ronne knows.`);
  }
}

export class ProviderNotFoundError extends IdentityError {
  override readonly name: string = "ProviderNotFoundError";
  constructor() {
    super("That identity provider doesn't exist.");
  }
}

/** Turning a provider on needs a passing *Test sign-in* by the root turning it on (106). */
export class ProviderNotTestedError extends IdentityError {
  override readonly name: string = "ProviderNotTestedError";
  constructor() {
    super("Run Test sign-in yourself, and pass it, before turning this provider on.");
  }
}

/** Someone saved the provider since this form was opened (106's version check). */
export class StaleProviderError extends IdentityError {
  override readonly name: string = "StaleProviderError";
  constructor(readonly updatedAt: Date) {
    super("Someone changed this provider since you opened it. Reload to see their changes.");
  }
}

/** A SCIM token is made only while SCIM is on for the provider (108). */
export class ScimOffError extends IdentityError {
  override readonly name: string = "ScimOffError";
  constructor() {
    super("Turn on SCIM for this provider first.");
  }
}

/** The provider has a SCIM token already: Rotate makes a new one (108). */
export class ScimTokenExistsError extends IdentityError {
  override readonly name: string = "ScimTokenExistsError";
  constructor() {
    super("This provider has a SCIM token already. Rotate it to get a new one.");
  }
}

/** Rotate needs a current SCIM token (108). */
export class NoScimTokenError extends IdentityError {
  override readonly name: string = "NoScimTokenError";
  constructor() {
    super("This provider has no SCIM token to rotate. Generate one.");
  }
}

/** The stored client secret can't be decrypted: AUTH_SECRET changed, as after a restore. */
export class ProviderSecretUnreadableError extends IdentityError {
  override readonly name: string = "ProviderSecretUnreadableError";
  constructor() {
    super("The client secret can't be read with this AUTH_SECRET. Enter the client secret again.");
  }
}

/**
 * A sign-in with a provider that didn't go through (106): the provider refused or didn't answer
 * (`provider_error`), or what it sent back isn't valid (`invalid_response`). `detail` is for the
 * log (redacted), never shown.
 */
export class ProviderFlowError extends IdentityError {
  override readonly name: string = "ProviderFlowError";
  constructor(
    readonly reason: "provider_error" | "invalid_response",
    readonly detail: string,
  ) {
    super(
      reason === "provider_error"
        ? "That provider didn't answer. Try again, or use your password."
        : "That provider's answer couldn't be checked, so you weren't signed in.",
    );
  }
}

export class InvalidGroupMappingError extends IdentityError {
  override readonly name: string = "InvalidGroupMappingError";
  constructor(readonly reason: "group" | "role" | "workspace" | "personal") {
    super(
      reason === "group"
        ? "A group needs 1 to 255 characters, exactly as the provider sends it."
        : reason === "role"
          ? "A group gives the role user, moderator or admin."
          : reason === "workspace"
            ? "That workspace doesn't exist."
            : "A personal workspace can't be given to a group.",
    );
  }
}

/** The person's data was downloaded less than ten minutes ago (104): `seconds` is the time left. */
export class DataExportLimitError extends IdentityError {
  override readonly name: string = "DataExportLimitError";
  constructor(readonly seconds: number) {
    super(
      `This account's data was downloaded a moment ago. Try again in ${
        seconds >= 60 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`
      }.`,
    );
  }
}

/** Approve or Decline on an account that no longer waits (190): another root answered first. */
export class ApprovalAnsweredError extends IdentityError {
  override readonly name: string = "ApprovalAnsweredError";
  constructor(readonly answer: "approved" | "declined") {
    super(
      answer === "approved"
        ? "This account was already approved."
        : "This account was already declined, and is gone.",
    );
  }
}

/** A provider's new accounts can wait for approval only while email is set up (191, Decision 8). */
export class ProviderApprovalNeedsMailError extends IdentityError {
  override readonly name: string = "ProviderApprovalNeedsMailError";
  constructor() {
    super(
      "Set up email with the instance contact first: a waiting account's owner hears a root's answer by email.",
    );
  }
}

/** A provider that creates accounts for listed domains only, with none listed (191). */
export class ProviderDomainsRequiredError extends IdentityError {
  override readonly name: string = "ProviderDomainsRequiredError";
  constructor() {
    super("List at least one domain this provider creates accounts for, or choose Any domain.");
  }
}

/** Create user for an address in a blocked domain, not confirmed (191): root may, once asked. */
export class BlockedDomainNotConfirmedError extends IdentityError {
  override readonly name: string = "BlockedDomainNotConfirmedError";
  constructor(readonly domain: string) {
    super(`${domain} is on the block list. Tick Create anyway to create the account.`);
  }
}

/** The password a token was asked for with changed before the token was made (200). */
export class PasswordChangedError extends IdentityError {
  override readonly name: string = "PasswordChangedError";
  constructor() {
    super("The password changed before the token was made.");
  }
}

/** Root's Change email to the address the account has already (197). */
export class SameEmailError extends IdentityError {
  override readonly name: string = "SameEmailError";
  constructor() {
    super("That's already this account's email.");
  }
}

/** Root's Change email to an address in a domain on the block list (191, 197). */
export class EmailDomainBlockedError extends IdentityError {
  override readonly name: string = "EmailDomainBlockedError";
  constructor(readonly domain: string) {
    super(`${domain} is on the block list.`);
  }
}

/** Root's Change email on an account whose email an identity provider owns through SCIM (197). */
export class EmailManagedByProviderError extends IdentityError {
  override readonly name: string = "EmailManagedByProviderError";
  constructor(readonly provider: string) {
    super(`This account's email comes from ${provider}. Change it there.`);
  }
}

/** Root's Change email without a reason, or with one over 500 characters (197). */
export class EmailChangeReasonError extends IdentityError {
  override readonly name: string = "EmailChangeReasonError";
  constructor() {
    super("Say why the email changes, in at most 500 characters.");
  }
}
