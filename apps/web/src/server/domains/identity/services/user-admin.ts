import { isUniqueViolation } from "../../../db/locks";
import {
  type AccountRules,
  emailDomain,
  isDomainBlocked,
} from "../../settings/models/account-rules";
import {
  BlockedDomainNotConfirmedError,
  CannotModifySelfError,
  EmailChangeReasonError,
  EmailDomainBlockedError,
  EmailManagedByProviderError,
  EmailTakenError,
  ForbiddenError,
  InvalidEmailError,
  InvalidRoleError,
  LastRootError,
  NoPasswordError,
  SameEmailError,
  ScimResetNeedsConfirmError,
  UserErasedError,
  UserNotFoundError,
} from "../exceptions/errors";
import { maskEmail } from "../models/email-change";
import { generatePassword } from "../models/generated-password";
import type { PasswordHasher } from "../models/password-hasher";
import { requirePermission } from "../models/permissions";
import {
  type CurrentUser,
  isRole,
  normalizeEmail,
  normalizeName,
  type Role,
  type UserSummary,
} from "../models/user";
import type { EmailChangeRepository } from "../repositories/email-change-repository";
import type { IdentityRepository, UserPageQuery } from "../repositories/identity-repository";
import { offlinePasswordChecker, type PasswordChecker } from "./password-check";
import { signUpEmail } from "./sign-up";

/**
 * Root's user admin (feature 008). Every operation checks the permission first, refuses the
 * actor's own row (roots manage each other, not themselves: 059), and writes its change and its
 * 007 event in one transaction.
 */
export type UserAdminDeps = {
  repo: IdentityRepository;
  hasher: PasswordHasher;
  /** The block list (191): Create user warns for a blocked domain. Left out, nothing is blocked. */
  accountRules?: () => Promise<Pick<AccountRules, "blockedDomains" | "damaged">>;
  /** The rule for a password root types (196): the offline blocklist when left out. */
  checkPassword?: PasswordChecker;
  /** Change email's storage (197): its transaction holds the identity repository too. */
  emailChanges?: EmailChangeRepository;
  /** Whether email works (189: set up, and its last test or send worked); not when left out. */
  mailWorking?: () => Promise<boolean>;
  now?: () => Date;
};

/** Who's acting, and from where (the client IP, when it can be trusted). */
export type Actor = { user: CurrentUser | null; ip: string | null };

export const USERS_PAGE_SIZE = 50;
export const USER_SEARCH_MAX_LENGTH = 100;

const now = (deps: UserAdminDeps) => (deps.now ?? (() => new Date()))();

export type UsersPage = {
  users: UserSummary[];
  next: string | null;
  previous: string | null;
  total: { count: number; capped: boolean };
};

/** One page of users and the capped count of all that match (keyset, 061). */
export const listUsers = async (
  deps: UserAdminDeps,
  actor: Actor,
  query: Partial<UserPageQuery>,
): Promise<UsersPage> => {
  requirePermission(actor.user, "users.view");
  const search = query.search?.trim().slice(0, USER_SEARCH_MAX_LENGTH) || undefined;
  const filters = { search, role: query.role, status: query.status };
  const sort = query.sort ?? "created";
  const [page, total] = await Promise.all([
    deps.repo.pageUsers({
      ...filters,
      sort,
      dir: query.dir ?? (sort === "created" ? "desc" : "asc"),
      size: query.size ?? USERS_PAGE_SIZE,
      cursor: query.cursor,
    }),
    deps.repo.countUsers(filters),
  ]);
  return {
    users: await withLastSignIn(deps.repo, page.rows),
    next: page.next,
    previous: page.previous,
    total,
  };
};

/**
 * Each user's last web sign-in (123), from one query for all of them. An erased account gets none:
 * nothing about when the person last signed in is shown (103).
 */
const withLastSignIn = async (repo: IdentityRepository, users: UserSummary[]) => {
  const last = await repo.lastSignIns(users.filter((u) => !u.erasedAt).map((u) => u.id));
  return users.map((u) => ({ ...u, lastSignInAt: u.erasedAt ? null : (last.get(u.id) ?? null) }));
};

/** One user's page for root (123): the account as the list shows it, and what signing out would end. */
export type UserDetail = { user: UserSummary; sessions: number; tokens: number };

/** Any user, root's own and an erased one included: the page shows them, read-only. */
export const getUser = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
): Promise<UserDetail> => {
  requirePermission(actor.user, "users.view");
  const found = await deps.repo.findUserDetail(userId);
  if (!found) throw new UserNotFoundError();
  const [user] = await withLastSignIn(deps.repo, [found]);
  // Sessions and tokens end with an erase (103): there is nothing to count.
  const erased = Boolean(found.erasedAt);
  return {
    user: user ?? found,
    sessions: erased ? 0 : await deps.repo.countSessions(userId),
    tokens: erased ? 0 : await deps.repo.countActiveAccessTokens(userId, now(deps)),
  };
};

/**
 * The password root chose, checked like any new password (196), or a generated one, which isn't:
 * it's random. Either way it's shown once, then only its hash exists.
 */
const choosePassword = async (
  deps: UserAdminDeps,
  typed: string | undefined,
  who: { email?: string | null; name?: string | null },
): Promise<string> => {
  if (typed === undefined) return generatePassword();
  await (deps.checkPassword ?? offlinePasswordChecker)(typed, who);
  return typed;
};

const checkRole = (role: string): Role => {
  if (!isRole(role)) throw new InvalidRoleError(role);
  return role;
};

/**
 * Starts every change: locks the roots' rows and the actor's, then checks again that the actor is
 * still an active root. Two roots changing each other at once then run one after the other, and
 * the second finds it was demoted or disabled meanwhile (059).
 */
const lockAndRecheckActor = async (repo: IdentityRepository, actor: Actor): Promise<void> => {
  const id = actor.user?.id;
  if (!id) throw new ForbiddenError("users.manage");
  await repo.lockRoots(id);
  requirePermission(await repo.findActiveUser(id), "users.manage");
};

/**
 * The instance always keeps an enabled root; the transaction rolls back otherwise (059). An erased
 * row never counts, whatever its role says (103).
 */
const keepAnActiveRoot = async (repo: IdentityRepository): Promise<void> => {
  if ((await repo.countActiveRoots()) === 0) throw new LastRootError();
};

/**
 * What disabling an account does, in the caller's transaction, after the row is set: keeps an
 * enabled root (059), ends the sessions, revokes the tokens and cancels the requests to join (094).
 * Returns the counts for the event. Disable user (root) and SCIM deprovisioning (108) share it, so
 * both end access the same way.
 */
export const disableAccount = async (
  repo: IdentityRepository,
  userId: string,
  at: Date,
): Promise<Record<string, number>> => {
  await repo.disableUser(userId, at);
  await keepAnActiveRoot(repo);
  const sessionsEnded = await repo.deleteSessions(userId);
  const tokensRevoked = await repo.revokeAccessTokens(userId, at);
  // Their requests to join go with them (094); the event counts them when there were any.
  const requestsCancelled = await repo.cancelAccessRequests(userId, at);
  return { sessionsEnded, tokensRevoked, ...(requestsCancelled > 0 ? { requestsCancelled } : {}) };
};

/**
 * Loads the target and refuses the actor's own row (another root changes it, 059) and an erased
 * account (nothing changes it again: no enable, disable, role, password or two-factor, 103).
 */
const loadTarget = async (
  repo: IdentityRepository,
  actor: Actor,
  userId: string,
): Promise<UserSummary> => {
  if (userId === actor.user?.id) throw new CannotModifySelfError();
  const target = await repo.findUser(userId);
  if (!target) throw new UserNotFoundError();
  if (target.erasedAt) throw new UserErasedError();
  return target;
};

export type NewUserInput = {
  email: string;
  name: string;
  role: string;
  /** Leave out to generate one. */
  password?: string;
  /** Ask the person to choose their own password at first sign-in (128); on unless false. */
  requireChange?: boolean;
  /**
   * Root confirmed an address in a blocked domain (191): Create user isn't governed by the rules,
   * but asks first.
   */
  confirmBlocked?: boolean;
};

export const createUser = async (
  deps: UserAdminDeps,
  actor: Actor,
  input: NewUserInput,
): Promise<{ id: string; email: string; password: string }> => {
  requirePermission(actor.user, "users.manage");
  const email = normalizeEmail(input.email);
  const name = normalizeName(input.name);
  const role = checkRole(input.role);
  const password = await choosePassword(deps, input.password, { email, name });
  const passwordHash = await deps.hasher.hash(password);
  const requireChange = input.requireChange !== false;
  // Root's own way to make accounts isn't governed by the rules (191, Decision 5): it warns once.
  const rules = deps.accountRules ? await deps.accountRules() : null;
  // Only a listed domain asks: an address whose domain delivery can't read (`[1.2.3.4]`) is
  // root's to make, as before 191, though sign-ins refuse it.
  const domain = emailDomain(email);
  const blocked =
    rules !== null && !rules.damaged && domain !== "" && rules.blockedDomains.includes(domain);
  if (blocked && input.confirmBlocked !== true) throw new BlockedDomainNotConfirmedError(domain);
  const at = now(deps);

  const id = await deps.repo.transaction(async (repo) => {
    await lockAndRecheckActor(repo, actor);
    if (await repo.emailTaken(email)) throw new EmailTakenError(email);
    const created = await repo.createUserWithPassword(
      { email, name, role, passwordHash, createdVia: "root" },
      at,
    );
    if (requireChange) await repo.setPasswordChangeRequired(created, true, at);
    await repo.recordAudit(
      {
        actorId: actor.user?.id ?? null,
        action: "user.created",
        target: { type: "user", id: created },
        metadata: {
          email,
          role,
          changeRequired: requireChange,
          ...(blocked ? { blockedDomain: true } : {}),
        },
        ipAddress: actor.ip,
      },
      at,
    );
    return created;
  });
  return { id, email, password };
};

export const changeRole = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
  newRole: string,
): Promise<void> => {
  requirePermission(actor.user, "users.manage");
  const role = checkRole(newRole);
  const at = now(deps);
  await deps.repo.transaction(async (repo) => {
    await lockAndRecheckActor(repo, actor);
    const target = await loadTarget(repo, actor, userId);
    if (target.role === role) return;
    await repo.setRole(userId, role, at);
    await keepAnActiveRoot(repo);
    await repo.recordAudit(
      {
        actorId: actor.user?.id ?? null,
        action: "user.role_changed",
        target: { type: "user", id: userId },
        metadata: { from: target.role, to: role },
        ipAddress: actor.ip,
      },
      at,
    );
  });
};

/** Signs the user out everywhere and revokes their access tokens. Already disabled: nothing to do. */
export const disableUser = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
): Promise<void> => {
  requirePermission(actor.user, "users.manage");
  const at = now(deps);
  await deps.repo.transaction(async (repo) => {
    await lockAndRecheckActor(repo, actor);
    const target = await loadTarget(repo, actor, userId);
    if (target.disabledAt) return;
    const ended = await disableAccount(repo, userId, at);
    await repo.recordAudit(
      {
        actorId: actor.user?.id ?? null,
        action: "user.disabled",
        target: { type: "user", id: userId },
        metadata: ended,
        ipAddress: actor.ip,
      },
      at,
    );
  });
};

/** Lets the user sign in again. Their revoked tokens stay revoked. */
export const enableUser = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
): Promise<void> => {
  requirePermission(actor.user, "users.manage");
  const at = now(deps);
  await deps.repo.transaction(async (repo) => {
    await lockAndRecheckActor(repo, actor);
    const target = await loadTarget(repo, actor, userId);
    if (!target.disabledAt) return;
    await repo.enableUser(userId, at);
    await repo.recordAudit(
      {
        actorId: actor.user?.id ?? null,
        action: "user.enabled",
        target: { type: "user", id: userId },
        ipAddress: actor.ip,
      },
      at,
    );
  });
};

/**
 * Sets a new password, typed or generated, and treats the old credentials as lost: it ends the
 * user's sessions and revokes their tokens. Returns the new password to show once.
 */
export const resetPassword = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
  typed?: string,
  requireChange = true,
  /** Root ticked the box: the account is SCIM-managed, and they reset it anyway (192). */
  scimConfirmed = false,
): Promise<{ email: string; password: string }> => {
  requirePermission(actor.user, "users.manage");
  // The person the password is for, read before the transaction (only for the context words).
  const target = typed === undefined ? null : await deps.repo.findUserDetail(userId);
  const password = await choosePassword(deps, typed, {
    email: target?.email ?? null,
    name: target?.name ?? null,
  });
  const passwordHash = await deps.hasher.hash(password);
  const at = now(deps);
  const email = await deps.repo.transaction(async (repo) => {
    await lockAndRecheckActor(repo, actor);
    const target = await loadTarget(repo, actor, userId);
    // A company's managed account: the password would outlive its removal there (192), so root
    // confirms it on purpose, and the audit says so.
    const scimManaged = await repo.scimManaged(userId);
    if (scimManaged && !scimConfirmed) throw new ScimResetNeedsConfirmError();
    await repo.setPassword(userId, passwordHash, at);
    // Always set or cleared: a reset without the box replaces an earlier request (128).
    await repo.setPasswordChangeRequired(userId, requireChange, at);
    const sessionsEnded = await repo.deleteSessions(userId);
    const tokensRevoked = await repo.revokeAccessTokens(userId, at);
    await repo.queueSecurityNotice(userId, "password_reset", at);
    await repo.recordAudit(
      {
        actorId: actor.user?.id ?? null,
        action: "user.password_reset",
        target: { type: "user", id: userId },
        metadata: {
          via: "web",
          sessionsEnded,
          tokensRevoked,
          changeRequired: requireChange,
          ...(scimManaged ? { scimManaged: true } : {}),
        },
        ipAddress: actor.ip,
      },
      at,
    );
    return target.email;
  });
  return { email, password };
};

/**
 * Asks (or stops asking) for the user to choose a new password at their next sign-in, without
 * changing the password (128). Their sessions and tokens stay. An account with no password has
 * none to replace. False when it was already so: nothing changes, nothing is recorded.
 */
export const setPasswordChangeRequired = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
  required: boolean,
): Promise<{ email: string; changed: boolean }> => {
  requirePermission(actor.user, "users.manage");
  const at = now(deps);
  return deps.repo.transaction(async (repo) => {
    await lockAndRecheckActor(repo, actor);
    const target = await loadTarget(repo, actor, userId);
    if (required && !(await repo.findCredentialByEmail(target.email))?.passwordHash)
      throw new NoPasswordError();
    if (Boolean(target.passwordChangeRequiredAt) === required)
      return { email: target.email, changed: false };
    await repo.setPasswordChangeRequired(userId, required, at);
    await repo.recordAudit(
      {
        actorId: actor.user?.id ?? null,
        action: "user.password_change_requested",
        target: { type: "user", id: userId },
        metadata: { via: "web", changeRequired: required },
        ipAddress: actor.ip,
      },
      at,
    );
    return { email: target.email, changed: true };
  });
};

/**
 * Turns the user's two-factor off, for a lost phone and lost backup codes (105), ends their
 * sessions and revokes their access tokens (162). Never the actor's own (059). False when it isn't on (as the users list shows it; a
 * setup they've only started is theirs to finish): nothing changes, nothing is recorded.
 */
export const resetTwoFactor = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
): Promise<{ email: string; reset: boolean }> => {
  requirePermission(actor.user, "users.manage");
  const at = now(deps);
  return deps.repo.transaction(async (repo) => {
    await lockAndRecheckActor(repo, actor);
    const target = await loadTarget(repo, actor, userId);
    if (!(await repo.twoFactorOn(userId))) return { email: target.email, reset: false };
    await repo.resetTwoFactor(userId, at);
    const sessionsEnded = await repo.deleteSessions(userId);
    // A lost phone may be a stolen one: its tokens stop too, as Reset password does (162).
    const tokensRevoked = await repo.revokeAccessTokens(userId, at);
    await repo.queueSecurityNotice(userId, "two_factor_reset", at);
    await repo.recordAudit(
      {
        actorId: actor.user?.id ?? null,
        action: "user.two_factor_reset",
        target: { type: "user", id: userId },
        metadata: { via: "web", sessionsEnded, tokensRevoked },
        ipAddress: actor.ip,
      },
      at,
    );
    return { email: target.email, reset: true };
  });
};

/** The longest reason root may give for changing someone's email (197). */
export const EMAIL_CHANGE_REASON_MAX = 500;

/**
 * Root changes someone's email (197), for a person who lost the old inbox: no code, but a reason.
 * The address is checked as the person's own change checks it (106's ASCII rules, the block list,
 * not taken: root hears "taken" plainly, and a loose match on MySQL and MariaDB counts), never
 * root's own row (059), never an account SCIM manages (its provider would put the old one back).
 * In one transaction: the notice to the old address and the confirmation to the new one (both
 * saying a root did it), the new address, the account's open change and 194's reset flows ended,
 * and the audit row with the reason and whether the emails could go. Sessions and tokens stay.
 */
export const changeUserEmail = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
  input: { email: unknown; reason: unknown },
): Promise<{ email: string; previous: string; notified: boolean }> => {
  requirePermission(actor.user, "users.manage");
  const store = deps.emailChanges;
  if (!store) throw new Error("Change email needs its repository");
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  // Invisible characters alone (a zero-width space) say nothing: no reason.
  if (reason.replace(/[\p{Cf}\s]/gu, "") === "" || [...reason].length > EMAIL_CHANGE_REASON_MAX)
    throw new EmailChangeReasonError();
  const typed = typeof input.email === "string" ? input.email : "";
  const email = signUpEmail(typed.slice(0, 1024));
  if (!email) throw new InvalidEmailError(typed.slice(0, 254));
  // The block list, read before the transaction (docs/knowledge/reads-inside-transactions.md).
  const rules = deps.accountRules ? await deps.accountRules() : null;
  if (rules && isDomainBlocked(rules, email)) throw new EmailDomainBlockedError(emailDomain(email));
  // Email that isn't working (189): the change still happens, and the audit says nobody was told.
  const mailWorking = deps.mailWorking ? await deps.mailWorking() : false;
  const at = now(deps);
  try {
    return await store.transaction(async (repo) => {
      await lockAndRecheckActor(repo.identity, actor);
      await loadTarget(repo.identity, actor, userId);
      await repo.lockUser(userId);
      // The address as it is now the row is held: a change committed meanwhile (the person's own,
      // SCIM's) is the one the notice must reach.
      const previous = await repo.currentEmail(userId);
      if (previous === null) throw new UserErasedError();
      const owner = await repo.emailOwner(userId);
      if (owner?.kind === "scim") throw new EmailManagedByProviderError(owner.provider);
      if (previous.toLowerCase() === email) throw new SameEmailError();
      const existing = await repo.findAccount(email);
      if (existing && existing.id !== userId) throw new EmailTakenError(email);
      const told = await repo.queueMail(
        {
          userId,
          to: previous,
          template: "email_changed",
          values: { address: maskEmail(email), by: "root" },
        },
        at,
      );
      await repo.setEmail(userId, email, false, at);
      const confirmed = await repo.queueMail(
        { userId, to: email, template: "email_change_confirmed", values: { by: "root" } },
        at,
      );
      await repo.endChange(userId, at);
      await repo.endResetFlows(userId, previous, at);
      // Each address on its own: the old one's notice is the one a takeover is found by.
      const oldNotice = mailWorking && told ? "sent" : "not_sent";
      const newNotice = mailWorking && confirmed ? "sent" : "not_sent";
      const notified = oldNotice === "sent" && newNotice === "sent";
      await repo.identity.recordAudit(
        {
          actorId: actor.user?.id ?? null,
          action: "user.email_changed",
          target: { type: "user", id: userId },
          metadata: { by: "root", from: previous, to: email, reason, oldNotice, newNotice },
          ipAddress: actor.ip,
        },
        at,
      );
      return { email, previous, notified };
    });
  } catch (error) {
    // Another account took the address between the check and the write: the index refused it.
    if (isUniqueViolation(error)) throw new EmailTakenError(email);
    throw error;
  }
};

/** What the disable dialog tells root before it happens. */
export const disableImpact = async (
  deps: UserAdminDeps,
  actor: Actor,
  userId: string,
): Promise<{ sessions: number; tokens: number }> => {
  requirePermission(actor.user, "users.manage");
  await loadTarget(deps.repo, actor, userId);
  return {
    sessions: await deps.repo.countSessions(userId),
    tokens: await deps.repo.countActiveAccessTokens(userId, now(deps)),
  };
};
