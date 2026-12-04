import { MESSAGE_FOR_PEOPLE } from "../../../log/message-for-people";
import type { NoticeField, NoticeProblem } from "../models/notice-policy";
import type { PasswordResetBlocker } from "../models/password-reset-policy";
/** Errors the settings domain raises. Pages turn them into `ERR:` lines. */
export class SettingsError extends Error {
  override readonly name: string = "SettingsError";
  // Its messages are for people and may name items: the logs write its name and code only.
  readonly [MESSAGE_FOR_PEOPLE] = true;

  constructor(message: string) {
    super(message);
  }
}

export class InvalidUsagePolicyError extends SettingsError {
  override readonly name: string = "InvalidUsagePolicyError";
  constructor() {
    super("Choose off, people choose, or required.");
  }
}

export class InvalidUsageMinimumError extends SettingsError {
  override readonly name: string = "InvalidUsageMinimumError";
  constructor() {
    super("The minimum is a whole number from 0 to 10,000; 0 shows usage as soon as there's any.");
  }
}

export class InvalidRetentionError extends SettingsError {
  override readonly name: string = "InvalidRetentionError";
  constructor(readonly which: "ipDays" | "sessionsDays" | "feedbackDays") {
    const what = {
      ipDays: "IP addresses",
      sessionsDays: "Expired sessions",
      feedbackDays: "Handled feedback",
    }[which];
    super(`${what} are kept for a whole number of days from 1 to 3,650.`);
  }
}

/** The default language isn't one the app speaks (141): only a hand-made request does this. */
export class InvalidLanguageError extends SettingsError {
  override readonly name: string = "InvalidLanguageError";
  constructor() {
    super("Choose English, Português or Français as the default language.");
  }
}

export class InvalidTwoFactorPolicyError extends SettingsError {
  override readonly name: string = "InvalidTwoFactorPolicyError";
  constructor() {
    super("Choose optional, reviewers and root, or everyone.");
  }
}

/**
 * A token lifetime policy root can't set (162): a cap that isn't 30, 90 or 365 days or no limit,
 * or a reviewers' cap longer than everyone's.
 */
export class InvalidTokenPolicyError extends SettingsError {
  override readonly name: string = "InvalidTokenPolicyError";
  constructor(readonly reason: "lifetime" | "reviewers_longer") {
    super(
      reason === "lifetime"
        ? "Choose 30, 90 or 365 days, or no limit."
        : "The longest lifetime for reviewers and root is the same as everyone's, or shorter.",
    );
  }
}

export class InvalidPasswordSignInPolicyError extends SettingsError {
  override readonly name: string = "InvalidPasswordSignInPolicyError";
  constructor() {
    super("Choose everyone, or root only.");
  }
}

/** Root only needs a provider people can sign in with instead (106). */
export class NoUsableProviderError extends SettingsError {
  override readonly name: string = "NoUsableProviderError";
  constructor() {
    super("Turn on an identity provider that has passed its Test sign-in first.");
  }
}

export class ConfirmationNeededError extends SettingsError {
  override readonly name: string = "ConfirmationNeededError";
  constructor() {
    super("Confirm that everyone but root loses their password sign-in.");
  }
}

const NOTICE_WORDS: Record<NoticeProblem, string> = {
  empty: "Write the message before showing the notice.",
  too_long: "Use up to 500 characters on one line for the message.",
  link_label: "A link needs its words, up to 60 characters: [words](address).",
  link_address: "The address starts with https:// or, for a page on this site, with a single /.",
  too_many_links: "Use at most 3 links in the message.",
  tone: "Choose information or warning.",
};

/** The notice form was refused (124): `field` says where the message goes. */
export class InvalidNoticeError extends SettingsError {
  override readonly name: string = "InvalidNoticeError";
  constructor(
    readonly field: NoticeField,
    readonly problem: NoticeProblem,
  ) {
    super(NOTICE_WORDS[problem]);
  }
}

/** Scanning can't be turned on without the scanner's command, which only the operator sets (135). */
export class SkillScanNotConfiguredError extends SettingsError {
  override readonly name: string = "SkillScanNotConfiguredError";
  constructor() {
    super(
      "Set RONNE_SKILL_SCANNER on the server (the scanner's command, as a JSON array) and restart Ronne first.",
    );
  }
}

/** Semantic analysis needs a provider the operator set up (135). */
export class SkillScanNoProviderError extends SettingsError {
  override readonly name: string = "SkillScanNoProviderError";
  constructor() {
    super(
      "Set up an LLM provider on the server first (RONNE_SKILL_SCANNER_ENV_SKILLSPECTOR_PROVIDER and its variables), then restart Ronne.",
    );
  }
}

export class InvalidSkillScanTypesError extends SettingsError {
  override readonly name: string = "InvalidSkillScanTypesError";
  constructor() {
    super("Pick at least one item type to scan.");
  }
}

export class InvalidSkillScanAnalysisError extends SettingsError {
  override readonly name: string = "InvalidSkillScanAnalysisError";
  constructor() {
    super("Choose static, or static and semantic.");
  }
}

/** The threshold (137) is a whole number from 1 to 100, or empty for none. */
export class InvalidSkillScanBlockScoreError extends SettingsError {
  override readonly name: string = "InvalidSkillScanBlockScoreError";
  constructor() {
    super("The score that blocks approval is a whole number from 1 to 100, or empty for none.");
  }
}

export class InvalidScanProviderError extends SettingsError {
  override readonly name: string = "InvalidScanProviderError";
  constructor() {
    super("Choose one of the providers listed, or none.");
  }
}

export class InvalidScanModelError extends SettingsError {
  override readonly name: string = "InvalidScanModelError";
  constructor() {
    super("Enter a model name of at most 128 characters, on one line.");
  }
}

export class InvalidScanTimeoutError extends SettingsError {
  override readonly name: string = "InvalidScanTimeoutError";
  constructor() {
    super("Enter a timeout from 30 to 3600 seconds, or leave it empty for 300.");
  }
}

export class InvalidScanCommandError extends SettingsError {
  override readonly name: string = "InvalidScanCommandError";
  constructor() {
    super("Choose one of the scanner commands the server lists.");
  }
}

export class InvalidScanKeyError extends SettingsError {
  override readonly name: string = "InvalidScanKeyError";
  constructor() {
    super("Enter the API key on one line, at most 4096 characters, for a provider that takes one.");
  }
}

export class InvalidScanEndpointError extends SettingsError {
  override readonly name: string = "InvalidScanEndpointError";
  constructor() {
    super(
      "Enter the endpoint as a URL, such as https://api.example.com/v1, with no spaces or backslashes.",
    );
  }
}

export class ScanEndpointCredentialsError extends SettingsError {
  override readonly name: string = "ScanEndpointCredentialsError";
  constructor() {
    super(
      "Leave the user name and password out of the endpoint: enter the API key in its own field.",
    );
  }
}

export class ScanEndpointNotHttpsError extends SettingsError {
  override readonly name: string = "ScanEndpointNotHttpsError";
  constructor() {
    super(
      "The endpoint must start with https://. The server's operator can allow http:// for a host in RONNE_SKILL_SCANNER_HTTP_HOSTS.",
    );
  }
}

export class InvalidScanServiceUrlError extends SettingsError {
  override readonly name: string = "InvalidScanServiceUrlError";
  constructor() {
    super(
      "Enter the scanner's address as a plain http:// or https:// URL, such as http://127.0.0.1:7670, with no user name, path or query.",
    );
  }
}

export class ScanServiceUnreachableError extends SettingsError {
  override readonly name: string = "ScanServiceUnreachableError";
  constructor() {
    super(
      "Ronne couldn't reach that address. Check that the scanner is running and the address and port are right.",
    );
  }
}

export class ScanServiceNotScannerError extends SettingsError {
  override readonly name: string = "ScanServiceNotScannerError";
  constructor() {
    super("That address answered, but it isn't Ronne's scan service. Check the address and port.");
  }
}

export class ScanServiceKeyRefusedError extends SettingsError {
  override readonly name: string = "ScanServiceKeyRefusedError";
  constructor() {
    super(
      "That address is Ronne's proxy, but it refused Ronne's scan key. The server's operator checks RONNE_SCAN_KEY and recreates the proxy.",
    );
  }
}

export class ScanServiceSemanticAloneError extends SettingsError {
  override readonly name: string = "ScanServiceSemanticAloneError";
  constructor() {
    super("Set the scanner's address before the semantic scanner's.");
  }
}

export class ScanEndpointInternalError extends SettingsError {
  override readonly name: string = "ScanEndpointInternalError";
  constructor() {
    super(
      "That endpoint is on a private, loopback or link-local address, which isn't allowed. The server's operator can allow its host in RONNE_SKILL_SCANNER_HTTP_HOSTS.",
    );
  }
}

export class ScanEndpointUnresolvedError extends SettingsError {
  override readonly name: string = "ScanEndpointUnresolvedError";
  constructor() {
    super("That endpoint's host can't be found. Check its name.");
  }
}

/** A field of the Self-registration panel that can't be saved as typed (190). */
export type SignUpField = "domains" | "codeMinutes" | "termsUrl" | "termsVersion";

const SIGN_UP_MESSAGES: Record<SignUpField, string> = {
  domains:
    "List each email domain once, such as acme.com, up to 100 of them, separated by commas, spaces or lines.",
  codeMinutes: "The code lifetime is a whole number of minutes from 5 to 60.",
  termsUrl:
    "The terms link is an https:// address without a user name, 500 characters at most, or empty.",
  termsVersion: "The terms version is 1 to 64 characters on one line, such as 2026-11.",
};

export class InvalidSignUpSettingError extends SettingsError {
  override readonly name: string = "InvalidSignUpSettingError";
  constructor(readonly field: SignUpField) {
    super(SIGN_UP_MESSAGES[field]);
  }
}

/** A field of the Imports panel that can't be saved as typed (154). */
export type ImportField = "who" | "hosts" | "licences";

const IMPORT_MESSAGES: Record<ImportField, string> = {
  who: "Choose who may import: everyone who may create drafts, moderators and admins, or root only.",
  hosts:
    "List each host once, such as github.com or git.acme.internal:8443, up to 100 of them and 4,000 characters in all, with no scheme, path or wildcard.",
  licences:
    "Choose licences by their SPDX ids, such as MIT or Apache-2.0, one at a time (not an expression), up to 100 of them and 3,000 characters in all.",
};

export class InvalidImportSettingError extends SettingsError {
  override readonly name: string = "InvalidImportSettingError";
  constructor(
    readonly field: ImportField,
    /** What root typed that can't be read, when it's one entry of a list. */
    readonly value: string | null = null,
  ) {
    super(IMPORT_MESSAGES[field]);
  }
}

/** What sign-up needs first (190): email set up, an instance contact, and password sign-in open. */
export type SignUpBlocker = "mail" | "contact" | "password";

export class SignUpUnavailableError extends SettingsError {
  override readonly name: string = "SignUpUnavailableError";
  constructor(readonly reason: SignUpBlocker) {
    super(
      reason === "mail"
        ? "Set up email first: people get a code by email to create an account."
        : reason === "contact"
          ? "Set the instance contact on the Email tab first: every notice names whom to tell."
          : "Let everyone sign in with a password first: an account made here signs in with one.",
    );
  }
}

/** A block list entry that isn't a domain (191): it names the first, as typed. */
export class InvalidBlockedDomainError extends SettingsError {
  override readonly name: string = "InvalidBlockedDomainError";
  constructor(readonly domain: string) {
    super(
      `"${domain}" isn't an email domain. Write domains like example.com, in plain ASCII (an internationalised one as xn--…), separated by commas or lines.`,
    );
  }
}

/** More domains on the block list than it keeps (191). */
export class TooManyBlockedDomainsError extends SettingsError {
  override readonly name: string = "TooManyBlockedDomainsError";
  constructor(readonly limit: number) {
    super(`The block list holds at most ${limit} domains.`);
  }
}

/** The rules were saved by someone else since the form was opened (191): nothing is saved. */
/** Two saves of the Imports settings at once (154): only one lands, the other is told so. */
export class StaleImportSettingsError extends SettingsError {
  override readonly name: string = "StaleImportSettingsError";
  constructor() {
    super(
      "Someone saved the Imports settings at the same time. Reload to see theirs, then save again.",
    );
  }
}

export class StaleAccountRulesError extends SettingsError {
  override readonly name: string = "StaleAccountRulesError";
  constructor() {
    super(
      "Someone saved these rules since you opened them. Reload to see theirs, then save again.",
    );
  }
}

/** What turning on reset by email needs first (194): email set up and working, and a contact. */
export class PasswordResetUnavailableError extends SettingsError {
  override readonly name: string = "PasswordResetUnavailableError";
  constructor(readonly reason: PasswordResetBlocker) {
    super(
      reason === "mail"
        ? "Set up email first: the reset code is sent by email."
        : reason === "working"
          ? "Send a test email that works first: the last test or send failed."
          : "Set the instance contact on the Email tab first: every notice names whom to tell.",
    );
  }
}

/** The search engine settings (205). */
export class InvalidSearchEngineError extends SettingsError {
  override readonly name: string = "InvalidSearchEngineError";
  constructor() {
    super("Choose Built-in, OpenSearch, Elasticsearch or Solr.");
  }
}

export class InvalidSearchUrlError extends SettingsError {
  override readonly name: string = "InvalidSearchUrlError";
  constructor() {
    super(
      "Enter the engine's address as a URL, such as https://search.example.com:9200, with no spaces.",
    );
  }
}

export class SearchUrlNotHttpsError extends SettingsError {
  override readonly name: string = "SearchUrlNotHttpsError";
  constructor() {
    super(
      "The address must start with https://. The server's operator can allow http:// for a host in RONNE_SEARCH_HTTP_HOSTS.",
    );
  }
}

export class SearchUrlCredentialsError extends SettingsError {
  override readonly name: string = "SearchUrlCredentialsError";
  constructor() {
    super("Leave the username and password out of the address: enter them in their own fields.");
  }
}

export class SearchUrlInternalError extends SettingsError {
  override readonly name: string = "SearchUrlInternalError";
  constructor() {
    super(
      "That address is on a private, loopback or link-local network, which isn't allowed. The server's operator can allow its host in RONNE_SEARCH_HTTP_HOSTS.",
    );
  }
}

export class SearchUrlUnresolvedError extends SettingsError {
  override readonly name: string = "SearchUrlUnresolvedError";
  constructor() {
    super("That address's host can't be found. Check its name.");
  }
}

export class InvalidSearchIndexError extends SettingsError {
  override readonly name: string = "InvalidSearchIndexError";
  constructor() {
    super(
      "The index name is 1 to 100 lower-case letters, digits, dots, underscores or hyphens, starting with a letter or digit.",
    );
  }
}

export class InvalidSearchCredentialsError extends SettingsError {
  override readonly name: string = "InvalidSearchCredentialsError";
  constructor() {
    super(
      "Enter a username and a password, or an API key for OpenSearch or Elasticsearch, each on one line.",
    );
  }
}
