import { isUniqueViolation } from "../../../db/locks";
import { emailDomain, isDomainBlocked } from "../../settings/models/account-rules";
import { InvalidEmailError, InvalidNameError } from "../exceptions/errors";
import type { VerifiedIdentity } from "../models/auth-provider-type";
import { emailInDomains, type IdentityProvider } from "../models/identity-provider";
import { isAuthorityFor, type OidcPreset, oidcPreset } from "../models/oidc-presets";
import { isThrowawayDomain } from "../models/sign-up-guard";
import { normalizeEmail, normalizeName, type UserSummary } from "../models/user";
import type { SsoRepository } from "../repositories/sso-repository";
import { applyGroups } from "./group-sync";

/**
 * Who a provider's verified identity is in Ronne (feature 106's decision list), in order:
 * 1. the email must be verified;
 * 2. a disabled account is refused, and an erased one (103: its link and its email are gone, so
 *    a sign-in with the old email makes a new account; the row refuses in case a link survived);
 * 3. a known link (this provider and subject) signs in;
 * 4. else an account with this email is linked, if the provider links by email, the email's domain
 *    is on the provider's list (a provider for `acme.com` can't claim a `gmail.com` account; root's
 *    account is linked like any other), and that account has no other subject of this provider (a
 *    new subject with a linked email is someone else). A social provider (192) instead never links
 *    a root account (`root_not_linked`: root links it on the Account page), and links another only where
 *    it is the address's authority (`not_authority`), whatever its link and domain settings;
 * 5. else a new account, by the rule every way in obeys (191), in this order:
 *    a. the email's domain is on the instance's block list → refused (`domain_blocked`); and so is
 *       a throwaway domain, when the provider takes any domain and root blocks those
 *       (`domain_throwaway`);
 *    b. the provider doesn't create accounts → refused (`creating_off`);
 *    c. the provider takes only listed domains, and this one isn't listed → refused
 *       (`domain_not_allowed`);
 *    d. else a new `user` is created (in `global`, a personal workspace, no password, never root)
 *       and linked, waiting for a root's approval when the provider asks for it;
 * 6. else nobody.
 * The rule governs new accounts only: a linked account signs in, and linking by email keeps 106's
 * own check (the provider's listed domains), whatever the block list says since (191, case 8).
 */
export type SsoRefusal = "unverified_email" | "disabled" | "not_allowed";

/**
 * Why `not_allowed`, for a *Test sign-in*'s result and the audit log (the person sees one message
 * for all): no account and an unlisted domain; an address Ronne can't use (not plain ASCII, not a
 * valid address, or another account's that the database compares as equal but isn't exactly); or an
 * existing account this provider can't link.
 */
export type SsoNotAllowed =
  | "domain_blocked"
  | "domain_throwaway"
  | "creating_off"
  | "domain_not_allowed"
  | "non_ascii_email"
  | "invalid_email"
  | "lookalike_email"
  | "link_off"
  | "domain_not_listed"
  | "linked_to_another"
  | "not_authority"
  | "root_not_linked"
  | "scim_managed";

export type SsoPlan =
  | { action: "sign_in"; user: UserSummary }
  | { action: "link"; user: UserSummary }
  | { action: "create"; email: string; name: string }
  /** Created waiting for a root's approval (191): linked, with no groups, and no session yet. */
  | { action: "create_pending"; email: string; name: string }
  | { action: "refuse"; reason: SsoRefusal; user?: UserSummary; why?: SsoNotAllowed };

/** The name a new account gets: the provider's, by Create user's rule, else the email's local part. */
const nameFor = (identity: VerifiedIdentity, email: string): string => {
  try {
    return normalizeName(identity.name ?? "");
  } catch (error) {
    if (!(error instanceof InvalidNameError)) throw error;
    // Too long: cut by characters, never inside one; empty: the local part (at most 64).
    const chars = [...(identity.name?.trim() ?? "")];
    return chars.length > 0 ? chars.slice(0, 255).join("") : email.slice(0, email.indexOf("@"));
  }
};

/**
 * Only plain ASCII addresses are matched or created: lowercasing folds some other characters into
 * ASCII ones (the Kelvin sign `K` becomes `k`), which would map a provider's `Kate@…` onto
 * someone else's `kate@…`.
 */
const PLAIN_EMAIL = /^[\x21-\x7e]+$/;

/** What would happen, written nowhere: the sign-in's first half, and the whole of a *Test sign-in*. */
export const planSsoSignIn = async (
  repo: SsoRepository,
  provider: IdentityProvider,
  identity: VerifiedIdentity,
  /** The preset for a provider's preset id; tests make the fake provider's issuer a preset's. */
  presetOf: (id: string) => OidcPreset = oidcPreset,
): Promise<SsoPlan> => {
  if (!identity.emailVerified) return { action: "refuse", reason: "unverified_email" };

  const linkedId = await repo.findLinkedUser(provider.id, identity.subject);
  const linked = linkedId ? await repo.findUser(linkedId) : null;
  if (linked) {
    if (linked.disabledAt || linked.erasedAt || linked.approvalPendingAt)
      return { action: "refuse", reason: "disabled", user: linked };
    return { action: "sign_in", user: linked };
  }

  const notAllowed = (why: SsoNotAllowed, user?: UserSummary): SsoPlan => ({
    action: "refuse",
    reason: "not_allowed",
    why,
    ...(user ? { user } : {}),
  });
  // Only ASCII spaces are trimmed: any other character, whitespace or not, makes it not plain ASCII.
  const raw = identity.email.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  if ([...raw].some((c) => (c.codePointAt(0) ?? 0) > 0x7f)) return notAllowed("non_ascii_email");
  // ASCII, but with a space or a control character inside: no address.
  if (!PLAIN_EMAIL.test(raw)) return notAllowed("invalid_email");
  let email: string;
  try {
    email = normalizeEmail(identity.email);
  } catch (error) {
    if (error instanceof InvalidEmailError) return notAllowed("invalid_email");
    throw error;
  }
  // The domain part exactly as mail delivery reads it (191): one with a final dot, or one IDNA
  // changes or can't read (a port, a bad `xn--` label) would be compared one way by the block list
  // and another by the accounts, and could make a second account beside an existing one.
  if (emailDomain(email) !== email.slice(email.lastIndexOf("@") + 1))
    return notAllowed("invalid_email");
  const existing = await repo.findUserByEmail(email);
  // MySQL and MariaDB compare emails without accents (`kåte@` = `kate@`): only the exact address
  // is this person's. Another one that the database calls equal can't be linked, or created beside.
  if (existing && existing.email !== email) return notAllowed("lookalike_email", existing);
  if (existing) {
    // Waiting for a root's approval (190): no way in through a provider either.
    if (existing.disabledAt || existing.erasedAt || existing.approvalPendingAt)
      return { action: "refuse", reason: "disabled", user: existing };
    const preset = presetOf(provider.preset);
    if (preset.kind === "social") {
      // A consumer account is outside the instance's control: root links one on purpose (192).
      if (existing.role === "root") return notAllowed("root_not_linked", existing);
      // A company's managed account signs in as the company decides: no social link (192).
      if (await repo.scimManaged(existing.id)) return notAllowed("scim_managed", existing);
      // Only the address's own provider may claim it (192): Google for gmail.com, not yahoo.com.
      if (!isAuthorityFor(preset, provider.config.issuer, email, identity.hostedDomain))
        return notAllowed("not_authority", existing);
    } else {
      // Linking by email trusts the provider for its listed domains only, never any domain (191).
      if (!provider.linkByEmail || provider.anyDomain) return notAllowed("link_off", existing);
      if (!emailInDomains(email, provider.domains))
        return notAllowed("domain_not_listed", existing);
    }
    // Linked already to another subject of this provider: this is someone else with that address.
    if ((await repo.linkedSubjects(existing.id, provider.id)).length > 0)
      return notAllowed("linked_to_another", existing);
    return { action: "link", user: existing };
  }
  const rules = await repo.accountRules();
  if (isDomainBlocked(rules, email)) return notAllowed("domain_blocked");
  if (provider.anyDomain && rules.blockThrowaway && isThrowawayDomain(emailDomain(email)))
    return notAllowed("domain_throwaway");
  if (!provider.createsAccounts) return notAllowed("creating_off");
  if (!provider.anyDomain && !emailInDomains(email, provider.domains))
    return notAllowed("domain_not_allowed");
  return {
    action: provider.needsApproval ? "create_pending" : "create",
    email,
    name: nameFor(identity, email),
  };
};

export type SsoOutcome =
  | { ok: true; userId: string; email: string; root: boolean; created: boolean; linked: boolean }
  | { ok: false; reason: SsoRefusal; userId: string | null; why?: SsoNotAllowed }
  /** The account was created and waits for a root's approval (191): no session, no groups. */
  | { ok: false; reason: "awaiting_approval"; userId: string };

/**
 * Decides and writes it, one sign-in through a provider at a time (the provider's row is locked):
 * two first sign-ins of one person can't both create or link. A new account's email taken
 * meanwhile through another provider is decided again, once.
 */
export const signInWithProvider = async (
  repo: SsoRepository,
  provider: IdentityProvider,
  identity: VerifiedIdentity,
  context: { ip: string | null; now: Date },
  presetOf: (id: string) => OidcPreset = oidcPreset,
): Promise<SsoOutcome> => {
  const attempt = () =>
    repo.transaction(async (trx): Promise<SsoOutcome> => {
      const outcome = await decide(trx);
      // The groups, in the same transaction; never for root (nothing from a claim changes root),
      // and not while SCIM is on for the provider: its groups come through SCIM then (108).
      if (outcome.ok && !outcome.root && !(await trx.scimEnabled(provider.id)))
        await applyGroups(trx, {
          providerId: provider.id,
          user: { id: outcome.userId, email: outcome.email },
          groups: identity.groups,
          ip: context.ip,
          now: context.now,
        });
      return outcome;
    });
  const decide = async (trx: SsoRepository): Promise<SsoOutcome> => {
    await trx.lockProvider(provider.id);
    const plan = await planSsoSignIn(trx, provider, identity, presetOf);
    if (plan.action === "refuse")
      return {
        ok: false,
        reason: plan.reason,
        userId: plan.user?.id ?? null,
        ...(plan.why ? { why: plan.why } : {}),
      };
    if (plan.action === "sign_in")
      return {
        ok: true,
        userId: plan.user.id,
        email: plan.user.email,
        root: plan.user.role === "root",
        created: false,
        linked: false,
      };
    if (plan.action === "link") {
      await trx.linkAccount(plan.user.id, provider.id, identity.subject, context.now);
      // A company sign-in's own words, or a sign-in method's for a social provider (192).
      const notice = presetOf(provider.preset).kind === "social" ? "provider_linked" : "sso_linked";
      await trx.queueSecurityNotice(plan.user.id, notice, context.now, provider.name);
      await trx.recordAudit(
        {
          actorId: plan.user.id,
          action: "user.sso_linked",
          target: { type: "user", id: plan.user.id },
          metadata: { provider: provider.id, email: plan.user.email },
          ipAddress: context.ip,
        },
        context.now,
      );
      return {
        ok: true,
        userId: plan.user.id,
        email: plan.user.email,
        root: plan.user.role === "root",
        created: false,
        linked: true,
      };
    }
    const pending = plan.action === "create_pending";
    const id = await trx.createUser(
      { email: plan.email, name: plan.name, providerId: provider.id, approval: pending },
      context.now,
    );
    await trx.linkAccount(id, provider.id, identity.subject, context.now);
    await trx.recordAudit(
      {
        actorId: null,
        action: "user.created",
        target: { type: "user", id },
        metadata: {
          email: plan.email,
          role: "user",
          via: "sso",
          provider: provider.id,
          ...(pending ? { approval: true } : {}),
        },
        ipAddress: context.ip,
      },
      context.now,
    );
    // Waiting (191): the roots are told, and nothing more until one approves; the groups come at
    // the first sign-in after that, as every sign-in applies them.
    if (pending) {
      await trx.notifyAwaitingApproval(id, plan.email, context.now);
      return { ok: false, reason: "awaiting_approval", userId: id };
    }
    return { ok: true, userId: id, email: plan.email, root: false, created: true, linked: true };
  };
  try {
    return await attempt();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return attempt();
  }
};
