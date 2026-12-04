import { describe, expect, it } from "vitest";
import en from "../../messages/en/admin.json";
import fr from "../../messages/fr/admin.json";
import pt from "../../messages/pt/admin.json";

/**
 * Admin messages (feature 132): no Portuguese or French text is left identical to the English
 * one. The leak guards of the screens skip a text that is short or the same in both languages, so
 * this is what catches a message copied across untranslated.
 */
type Tree = { [key: string]: string | Tree };
const flat = (value: string | Tree, prefix = ""): Record<string, string> =>
  typeof value === "string"
    ? { [prefix]: value }
    : Object.assign(
        {},
        ...Object.entries(value).map(([key, child]) =>
          flat(child, prefix ? `${prefix}.${key}` : key),
        ),
      );

/**
 * Messages that read the same in some language: a word both share, listed with the languages
 * where it does, so a new one is a decision made here.
 */
const SAME: Record<string, readonly string[]> = {
  // 166: a request ID's start, the channels' own names, and a word both share.
  "audit.filters.requestPlaceholder": ["pt", "fr"],
  "audit.details.channels.api": ["pt", "fr"],
  "audit.details.channels.scim": ["pt", "fr"],
  "audit.details.client": ["fr"],
  // 162: a word both share, and the command's own name.
  "userPage.tokens.status": ["pt"],
  "userPage.tokens.actions": ["fr"],
  "userPage.tokens.via.cli": ["pt", "fr"],
  "updates.plans.docker.title": ["pt", "fr"],
  "setup.database.host": ["pt"],
  "setup.database.port": ["fr"],
  "setup.wizard.pages.instance": ["fr"],
  "setup.instance.legend": ["fr"],
  "settings.feeds.columns.plugins": ["pt", "fr"],
  "settings.providerControls.subject": ["pt", "fr"],
  "settings.scim.token": ["pt"],
  // 136: a position and a file name, and the providers' own names; "endpoint" in pt (glossary).
  "settings.scan.command.option": ["pt", "fr"],
  "settings.scan.provider.names.openai": ["pt", "fr"],
  "settings.scan.provider.names.anthropic": ["pt", "fr"],
  "settings.scan.provider.names.nv_build": ["pt", "fr"],
  "settings.scan.provider.names.azure_openai": ["pt", "fr"],
  "settings.scan.provider.names.ollama": ["pt", "fr"],
  "settings.scan.provider.endpoint": ["pt"],
  // 189: the email transports' own names.
  // Product names (205).
  "audit.sentences.parts.searchEngines.opensearch": ["pt", "fr"],
  "audit.sentences.parts.searchEngines.elasticsearch": ["pt", "fr"],
  "audit.sentences.parts.searchEngines.solr": ["pt", "fr"],
  // Product names (205), and a sentence that is only its placeholders.
  "settings.search.engines.opensearch": ["pt", "fr"],
  "settings.search.engines.elasticsearch": ["pt", "fr"],
  "settings.search.engines.solr": ["pt", "fr"],
  "settings.search.status.lastError": ["pt", "fr"],
  "audit.sentences.parts.mailTransports.smtp": ["pt", "fr"],
  "audit.sentences.parts.mailTransports.ses": ["pt", "fr"],
  "audit.sentences.parts.mailTransports.mailgun": ["pt", "fr"],
  "audit.sentences.parts.mailTransports.postmark": ["pt", "fr"],
  "audit.sentences.parts.mailTransports.resend": ["pt", "fr"],
  // 189: the Email tab's provider names, and French words that are the English ones.
  "settings.email.transport.mailgun": ["pt", "fr"],
  "settings.email.transport.postmark": ["pt", "fr"],
  "settings.email.transport.resend": ["pt", "fr"],
  "settings.email.transport.label": ["fr"],
  // 190: the terms version, the same word in French.
  "settings.signUp.termsVersion": ["fr"],
  "settings.email.smtp.port": ["fr"],
  "settings.email.smtp.tlsOptions.starttls": ["fr"],
  "settings.email.smtp.tlsOptions.tls": ["fr"],
  // 156: example addresses, the same in every language.
  "settings.scan.address.placeholder": ["pt", "fr"],
  "settings.scan.address.semanticPlaceholder": ["pt", "fr"],
  "audit.sentences.parts.roles.root": ["pt", "fr"],
  "audit.sentences.parts.roles.admin": ["pt", "fr"],
  "pages.area": ["pt", "fr"],
  "users.roleHover": ["pt"],
  "workspaceRows.roles.admin": ["pt", "fr"],
  "workspaces.kinds.count": ["pt", "fr"],
  "move.ok": ["pt"],
  "notice.message": ["fr"],
  "notice.toneInfo": ["fr"],
  "userPage.facts.sessions": ["fr"],
  "scopes.columns.description": ["fr"],
  "scopes.description.label": ["fr"],
  "workspaces.visibility.public": ["fr"],
  "workspaces.columns.description": ["fr"],
  "workspaces.dialogs.description.label": ["fr"],
  "workspaces.dialogs.create.public": ["fr"],
  "audit.filters.action": ["fr"],
  "audit.chips.action": ["fr"],
  "audit.details.action": ["fr"],
  // 152: the hosts' own names, and words both languages share with English.
  "settings.git.hostKinds.github": ["pt", "fr"],
  "settings.git.hostKinds.gitlab": ["pt", "fr"],
  "settings.git.hostKinds.bitbucket": ["pt", "fr"],
  "settings.git.hostKinds.azure-devops": ["pt", "fr"],
  "settings.git.columns.host": ["pt"],
  "settings.git.columns.branch": ["pt"],
  "settings.git.columns.token": ["pt"],
  "settings.git.fields.hostKind": ["pt"],
  "settings.git.fields.branch": ["pt"],
  "settings.git.fields.token": ["pt"],
  "settings.git.columns.actions": ["fr"],
  "settings.git.visibilities.public": ["fr"],
};

describe("the admin messages are translated (132)", () => {
  for (const [name, own] of [
    ["pt", pt],
    ["fr", fr],
  ] as const) {
    it(`${name}: no message is the English one`, () => {
      const english = flat(en);
      const mine = flat(own);
      const same = Object.keys(english).filter((key) => english[key] === mine[key]);
      expect(same.filter((key) => !SAME[key]?.includes(name))).toEqual([]);
    });
  }
});
