import type { CurrentUser } from "../models/user";
import type {
  LinkableProvider,
  LinkedProvider,
  SignInMethodsRepository,
} from "../repositories/sign-in-methods-repository";

/**
 * How long a session without a password may link another provider (192): someone with no password
 * re-authenticates by signing in again through a provider they've linked, then links within this.
 */
export const FRESH_SIGN_IN_MS = 10 * 60 * 1000;

/** Who may sign in with a password now (106). */
export type PasswordPolicy = "everyone" | "root_only";

export type SignInMethods = {
  /** Whether the account has a password. */
  password: boolean;
  /** Whether that password is a way in now: not under *Root only* for someone who isn't root. */
  passwordSignsIn: boolean;
  /** The linked providers, each saying whether unlinking it leaves another way in. */
  linked: (LinkedProvider & { canUnlink: boolean })[];
  /** The providers on and not linked yet. */
  linkable: LinkableProvider[];
  /** Without a password: whether this session is recent enough to link without signing in again. */
  fresh: boolean;
  /** Every provider's name by id, so the page names one only from the instance's own list. */
  names: Record<string, string>;
};

/** The ways in an account has now: its password, if it signs in, and each linked provider that's on. */
const waysIn = (password: boolean, linked: LinkedProvider[]) =>
  (password ? 1 : 0) + linked.filter((p) => p.enabled).length;

const passwordSignsIn = (password: boolean, user: CurrentUser, policy: PasswordPolicy) =>
  password && (policy === "everyone" || user.role === "root");

/** The signed-in person's sign-in methods, for Account › Sign-in methods. */
export const listSignInMethods = async (
  repo: SignInMethodsRepository,
  user: CurrentUser,
  sessionId: string,
  policy: PasswordPolicy,
  now: Date,
): Promise<SignInMethods> => {
  const password = await repo.hasPassword(user.id);
  const signsIn = passwordSignsIn(password, user, policy);
  const linked = await repo.linkedProviders(user.id);
  const ways = waysIn(signsIn, linked);
  const linkedIds = new Set(linked.map((p) => p.providerId));
  const started = password ? null : await repo.sessionStartedAt(sessionId);
  return {
    password,
    passwordSignsIn: signsIn,
    linked: linked.map((p) => ({ ...p, canUnlink: ways - (p.enabled ? 1 : 0) >= 1 })),
    linkable: (await repo.enabledProviders()).filter((p) => !linkedIds.has(p.providerId)),
    fresh: started !== null && now.getTime() - started.getTime() <= FRESH_SIGN_IN_MS,
    names: await repo.providerNames(),
  };
};

export type UnlinkResult = { ok: true } | { ok: false; error: "not_linked" | "last_way" };

/**
 * Unlinks a provider (192), only while another way in remains: a password that signs in, or
 * another linked provider that's on. One change to the account's links at a time (its row held),
 * so two unlinks at once can't take away both ways in. Audited, and the account is emailed (189).
 */
export const unlinkProvider = (
  repo: SignInMethodsRepository,
  user: CurrentUser,
  providerId: string,
  policy: PasswordPolicy,
  context: { ip: string | null; now: Date },
): Promise<UnlinkResult> =>
  repo.transaction(async (trx): Promise<UnlinkResult> => {
    await trx.lockUser(user.id);
    const linked = await trx.linkedProviders(user.id);
    const target = linked.find((p) => p.providerId === providerId);
    if (!target) return { ok: false, error: "not_linked" };
    const ways = waysIn(passwordSignsIn(await trx.hasPassword(user.id), user, policy), linked);
    if (ways - (target.enabled ? 1 : 0) < 1) return { ok: false, error: "last_way" };
    if (!(await trx.unlink(user.id, providerId))) return { ok: false, error: "not_linked" };
    await trx.recordAudit(
      {
        actorId: user.id,
        action: "auth.provider_unlinked",
        target: { type: "user", id: user.id },
        metadata: { via: "account", provider: providerId },
        ipAddress: context.ip,
      },
      context.now,
    );
    await trx.queueSecurityNotice(user.id, "provider_unlinked", context.now, target.name);
    return { ok: true };
  });

export type LinkResult =
  | { ok: true }
  | { ok: false; error: "linked_to_another" | "already_linked" | "unavailable" };

/**
 * Attaches a provider's subject to the signed-in account (192's link mode), whatever its email:
 * refused when the subject belongs to another account, or the account already has another subject
 * of this provider. The same subject again changes nothing. Audited, and the account is emailed.
 */
export const linkProvider = (
  repo: SignInMethodsRepository,
  userId: string,
  provider: { id: string; name: string },
  subject: string,
  context: { ip: string | null; now: Date },
): Promise<LinkResult> =>
  repo.transaction(async (trx): Promise<LinkResult> => {
    // The provider first, as a sign-in through it locks it (106): one subject, one account.
    await trx.lockProvider(provider.id);
    await trx.lockUser(userId);
    const owner = await trx.findLinkedUser(provider.id, subject);
    if (owner === userId) return { ok: true };
    if (owner) return { ok: false, error: "linked_to_another" };
    if ((await trx.linkedProviders(userId)).some((p) => p.providerId === provider.id))
      return { ok: false, error: "already_linked" };
    await trx.linkAccount(userId, provider.id, subject, context.now);
    await trx.recordAudit(
      {
        actorId: userId,
        action: "auth.provider_linked",
        target: { type: "user", id: userId },
        metadata: { via: "account", provider: provider.id },
        ipAddress: context.ip,
      },
      context.now,
    );
    await trx.queueSecurityNotice(userId, "provider_linked", context.now, provider.name);
    return { ok: true };
  });
