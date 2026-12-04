import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, type AuditEvent } from "@/server/domains/audit/models/audit-event";
import enAdmin from "../../../messages/en/admin.json";
import frAdmin from "../../../messages/fr/admin.json";
import ptAdmin from "../../../messages/pt/admin.json";
import { RICH } from "./sentences.fixtures";
import { type Say, summarize, summaryText } from "./summary";

// The audit sentences in three languages (feature 132, task 6).
type L = "en" | "pt" | "fr";
const FILES = { en: enAdmin, pt: ptAdmin, fr: frAdmin };
const say = (locale: L) =>
  createTranslator({
    locale,
    messages: { admin: FILES[locale] },
    namespace: "admin.audit.sentences",
  } as never) as unknown as Say;

const event = (action: string, metadata: AuditEvent["metadata"] = {}, extra = {}): AuditEvent => ({
  id: "01K6BZ3W1D8J9Q2R4T6V8X0Y31",
  actorId: null,
  actorEmail: null,
  actorName: null,
  targetName: null,
  action,
  targetType: "user",
  targetId: "01K6BZ3W1D8J9Q2R4T6V8X0Y30",
  targetEmail: "sam@example.com",
  metadata,
  ipAddress: null,
  createdAt: new Date("2026-10-02T12:00:00Z"),
  requestId: null,
  via: null,
  userAgent: null,
  workspaceId: null,
  outcome: "success",
  ...extra,
});
const line = (locale: L, action: string, metadata: AuditEvent["metadata"] = {}, extra = {}) =>
  summaryText(summarize(event(action, metadata, extra), say(locale)));

describe("every audit action has a sentence in each language (132)", () => {
  for (const locale of ["en", "pt", "fr"] as const) {
    it(`${locale}: each action reads as a sentence, from nothing recorded and from everything`, () => {
      for (const action of AUDIT_ACTIONS) {
        for (const metadata of [{}, RICH]) {
          const text = line(locale, action, metadata);
          expect(text, `${action}`).not.toContain(`${action} (`);
          expect(text, `${action}`).not.toMatch(/[{}<>]|undefined/);
          expect(text.length, action).toBeGreaterThan(3);
        }
      }
    });
  }

  it("pt and fr never fall back to the English sentence", () => {
    for (const locale of ["pt", "fr"] as const)
      for (const action of AUDIT_ACTIONS)
        expect(line(locale, action, RICH), `${locale} ${action}`).not.toBe(
          line("en", action, RICH),
        );
  });
});

describe("the email setup's sentence (189)", () => {
  it("names each part that changed, in each language", () => {
    const metadata = {
      setup: {
        from: {
          transport: "resend",
          from: "a@acme.example",
          contact: null,
          replyTo: "r@acme.example",
        },
        to: {
          transport: "smtp",
          from: "b@acme.example",
          contact: "https://help.acme.example/",
          replyTo: "r@acme.example",
          smtpHost: "smtp.acme.example",
          smtpPort: "587",
          smtpTls: "starttls",
        },
      },
      credentialChange: "replaced",
    };
    expect(line("en", "settings.mail", metadata)).toBe(
      "Changed outgoing email: the transport to SMTP, the sender to b@acme.example, the instance contact, the SMTP server to smtp.acme.example:587 (starttls), the credential replaced",
    );
    expect(line("pt", "settings.mail", metadata)).toContain("o contato da instância");
    expect(line("fr", "settings.mail", metadata)).toContain("le contact de l’instance");
    expect(line("en", "mail.test_sent", { result: "failed", reason: "auth" })).toBe(
      "Sent a test email, which failed (credentials refused)",
    );
  });

  it("says what changed of the search engine, never the credentials (205)", () => {
    const metadata = {
      setup: {
        from: { engine: "builtin", host: null, index: null },
        to: { engine: "opensearch", host: "search.acme.example", index: null },
      },
      credentialsChange: "set",
    };
    expect(line("en", "settings.search", metadata)).toBe(
      "Changed the search engine: the engine to OpenSearch, the address to search.acme.example, credentials set",
    );
    expect(line("pt", "settings.search", metadata)).toContain("o mecanismo para OpenSearch");
    expect(line("fr", "settings.search", metadata)).toContain("le moteur à OpenSearch");
    const index = { setup: { from: { index: "ronne-a" }, to: { index: null } } };
    expect(line("en", "settings.search", index)).toBe(
      "Changed the search engine: the index to the default",
    );
    // An index root names `default` is that name (witness, task 4).
    const named = { setup: { from: { index: null }, to: { index: "default" } } };
    expect(line("en", "settings.search", named)).toBe(
      "Changed the search engine: the index to default",
    );
    // Only the path changed: said, without the path (witness, task 4).
    const path = {
      setup: {
        from: { engine: "opensearch", host: "search.acme.example", index: null },
        to: { engine: "opensearch", host: "search.acme.example", index: null },
        pathChanged: true,
      },
    };
    expect(line("en", "settings.search", path)).toBe(
      "Changed the search engine: the address's path",
    );
  });

  it("says reset by email was turned on or off, and why when the contact was cleared (194)", () => {
    expect(line("en", "settings.password_reset_changed", { from: false, to: true })).toBe(
      "Turned on password reset by email",
    );
    expect(
      line("en", "settings.password_reset_changed", {
        from: true,
        to: false,
        reason: "contact_cleared",
      }),
    ).toBe("Turned off password reset by email, as the instance contact was cleared");
    expect(
      line("pt", "settings.password_reset_changed", { to: false, reason: "contact_cleared" }),
    ).toBe(
      "Desativou a redefinição de senha por e-mail, porque o contato da instância foi apagado",
    );
    expect(line("fr", "settings.password_reset_changed", { to: true })).toBe(
      "A activé la réinitialisation du mot de passe par courriel",
    );
  });

  it("says what changed in self-registration (190)", () => {
    const base = {
      enabled: false,
      domains: "any",
      approval: false,
      blockThrowaway: true,
      codeMinutes: 15,
      challenge: true,
      termsUrl: null,
      termsVersion: null,
      termsRequiredVersion: null,
    };
    const metadata = {
      from: base,
      to: {
        ...base,
        enabled: true,
        domains: ["acme.com", "acme.co.uk"],
        approval: true,
        codeMinutes: 30,
        termsUrl: "https://acme.com/terms",
        termsVersion: "2026-11",
        termsRequiredVersion: "2026-11",
      },
    };
    expect(line("en", "settings.sign_up_changed", metadata)).toBe(
      "Changed self-registration: turned sign-up on, domains: acme.com, acme.co.uk, new accounts wait for approval, codes last 30 minutes, terms version 2026-11, everyone accepts version 2026-11 again",
    );
    expect(line("pt", "settings.sign_up_changed", metadata)).toContain("ativou o cadastro");
    expect(line("fr", "settings.sign_up_changed", metadata)).toContain("a activé l’inscription");
    expect(line("en", "settings.sign_up_changed", { from: base, to: base })).toBe(
      "Changed self-registration: nothing",
    );
  });

  it("says where an imported item came from (154)", () => {
    const metadata = {
      name: "@acme/team/pdf",
      type: "skill",
      host: "github.com",
      path: "skills/pdf",
      commit: "3f2a9c1e0b6d4a7f8c9e1d2b3a4f5e6d7c8b9a0f",
      license: "MIT",
      updated: false,
    };
    expect(line("en", "item.imported", metadata)).toBe(
      "Imported @acme/team/pdf from github.com, skills/pdf at 3f2a9c1, under MIT",
    );
    expect(line("en", "item.imported", { ...metadata, updated: true })).toContain("Updated");
    expect(line("pt", "item.imported", metadata)).toContain("Importou");
    expect(line("fr", "item.imported", metadata)).toContain("A importé");
  });

  it("says what changed in the Imports settings (154): the switch, who, hosts and licences added and removed", () => {
    const from = {
      enabled: false,
      who: "creators",
      hosts: ["github.com", "gitlab.com"],
      licences: ["MIT", "ISC"],
      permissionNotes: true,
    };
    const to = {
      enabled: true,
      who: "moderators",
      hosts: ["github.com", "git.acme.internal"],
      licences: ["MIT", "Apache-2.0"],
      permissionNotes: false,
    };
    expect(line("en", "settings.imports_changed", { from, to })).toBe(
      "Changed imports: turned imports on, moderators and admins may import, hosts added: git.acme.internal, hosts removed: gitlab.com, licences added: Apache-2.0, licences removed: ISC, permission notes off",
    );
    expect(line("pt", "settings.imports_changed", { from, to })).toContain("ativou as importações");
    expect(line("fr", "settings.imports_changed", { from, to })).toContain(
      "a activé les importations",
    );
    expect(line("en", "settings.imports_changed", { from, to: from })).toBe(
      "Changed imports: nothing",
    );
  });
});

describe("audit sentences in Portuguese and French (132)", () => {
  it("reads a few events in the language", () => {
    expect(line("pt", "auth.signed_in", { remember: true })).toBe(
      "Entrou (sessão lembrada por 30 dias)",
    );
    expect(line("fr", "auth.signed_in", { remember: true })).toBe(
      "Connexion (mémorisée pendant 30 jours)",
    );
    expect(line("pt", "user.disabled", { sessionsEnded: 2, tokensRevoked: 1 })).toBe(
      "Desativou sam@example.com (2 sessões encerradas, 1 token revogado)",
    );
    expect(line("fr", "user.disabled", { sessionsEnded: 2, tokensRevoked: 1 })).toBe(
      "A désactivé sam@example.com (2 sessions terminées, 1 jeton révoqué)",
    );
    expect(line("pt", "auth.sign_in_failed", { email: "a@b.c", reason: "invalid" })).toBe(
      "Falha de login de a@b.c: e-mail ou senha incorretos",
    );
    expect(line("fr", "auth.sign_in_failed", { email: "a@b.c", reason: "invalid" })).toBe(
      "Échec de connexion pour a@b.c : courriel ou mot de passe incorrect",
    );
    expect(line("pt", "user.role_changed", { from: "user", to: "moderator" })).toBe(
      "Alterou sam@example.com de usuário para moderador",
    );
  });

  it("marks names and codes for the page to style, in every language", () => {
    for (const locale of ["en", "pt", "fr"] as const) {
      const parts = summarize(
        event("version.published", { name: "@t/x", version: "1.0.0", tag: "latest" }),
        say(locale),
      );
      expect(parts, locale).toContainEqual({ name: "@t/x@1.0.0" });
      expect(parts, locale).toContainEqual({ code: "latest" });
    }
  });

  it("counts 0, 1 and 2 by each language's plural rule", () => {
    const sessions = (locale: L, n: number) =>
      line(locale, "instance.access_revoked", { scope: "everyone", sessionsEnded: n });
    expect(sessions("en", 1)).toContain("(1 session ended)");
    expect(sessions("en", 2)).toContain("(2 sessions ended)");
    expect(sessions("pt", 1)).toContain("(1 sessão encerrada)");
    expect(sessions("pt", 2)).toContain("(2 sessões encerradas)");
    expect(sessions("fr", 1)).toContain("(1 session terminée)");
    expect(sessions("fr", 2)).toContain("(2 sessions terminées)");
    // With nothing ended, each says there was nothing left.
    expect(sessions("en", 0)).toContain("(nothing left)");
    expect(sessions("pt", 0)).toContain("(nada restava)");
    expect(sessions("fr", 0)).toContain("(plus rien)");
    const conflicts = (locale: L, n: number) =>
      line(locale, "submission.rebased", { conflicts: n });
    expect(conflicts("pt", 0)).not.toContain("conflito");
    expect(conflicts("pt", 1)).toContain("(1 conflito)");
    expect(conflicts("pt", 2)).toContain("(2 conflitos)");
    expect(conflicts("fr", 2)).toContain("(2 conflits)");
  });

  it("shows recorded names and codes as typed, even when they look like placeholders", () => {
    for (const locale of ["en", "pt", "fr"] as const) {
      const text = line(locale, "submission.approved", { name: "{count} <b>x</b>" });
      expect(text, locale).toContain("{count} <b>x</b>");
    }
  });

  it("tells an accepted risk from a false positive (137)", () => {
    const mark = { name: "@team/tools", rule: "P2" };
    expect(line("en", "scan.finding_dismissed", { ...mark, kind: "accepted" })).toBe(
      "Accepted the risk of the finding P2 of @team/tools",
    );
    // Marks made before 0040 have no kind: they were false positives.
    expect(line("en", "scan.finding_dismissed", mark)).toBe(
      "Marked the finding P2 of @team/tools a false positive",
    );
    expect(line("pt", "scan.finding_dismissed", { ...mark, kind: "accepted" })).toContain(
      "Aceitou o risco",
    );
  });

  it("keeps an unknown reason or code as recorded, and an unknown action as its name", () => {
    for (const locale of ["pt", "fr"] as const) {
      expect(
        line(locale, "auth.sign_in_failed", { email: "a@b.c", reason: "__proto__" }),
      ).toContain("__proto__");
      expect(line(locale, "user.archived")).toBe("user.archived (user)");
    }
  });
});

describe("the English sentences are what they always were (132)", () => {
  // `english-sentences.fixture.json` is the output of the code before the sentences became
  // messages (feature 060's summary.ts), for every action, from an empty event and from `RICH`.
  // Three differences are deliberate: typographic apostrophes, numbers grouped by the language, and
  // (166) the person a user or member event is about named by their account (name, then email)
  // rather than by the email the event recorded: `user.created`, `user.sso_linked` and the three
  // `workspace.member_*` read this test event's account, sam@example.com.
  it("reads every action as it did, from nothing recorded and from everything", async () => {
    const fixture = (await import("./english-sentences.fixture.json")).default as Record<
      string,
      { empty: string; rich: string }
    >;
    expect(Object.keys(fixture).sort()).toEqual([...AUDIT_ACTIONS].sort());
    for (const action of AUDIT_ACTIONS) {
      expect(line("en", action, {}), `${action} from nothing`).toBe(fixture[action]?.empty);
      expect(line("en", action, RICH), `${action} from everything`).toBe(fixture[action]?.rich);
    }
  });
});
