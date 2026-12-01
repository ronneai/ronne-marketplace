import { UserNotFoundError } from "../exceptions/errors";
import { normalizeEmail } from "../models/user";
import type { IdentityRepository } from "../repositories/identity-repository";

export type InstanceAccessDeps = { repo: IdentityRepository; now?: () => Date };

/** Whose access `revoke-access` ends (098): everyone's, root's included, or one person's. */
export type AccessTarget = { kind: "everyone" } | { kind: "user"; email: string };

/** What it ends: sessions, access tokens, or both. */
export type AccessKinds = { sessions: boolean; tokens: boolean };

export type AccessCounts = {
  /** The person's email, for `--user`. */
  email?: string;
  sessions: number;
  tokens: number;
  /** Identity providers' SCIM tokens (108): everyone's access only, with the access tokens. */
  scimTokens: number;
};

const findTarget = async (repo: IdentityRepository, email: string) => {
  const user = await repo.findUserByEmail(normalizeEmail(email));
  if (!user) throw new UserNotFoundError();
  return user;
};

/** How many sessions and active tokens there are now, for the question before revoking. */
export const accessToRevoke = async (
  deps: InstanceAccessDeps,
  target: AccessTarget,
): Promise<AccessCounts> => {
  const { repo } = deps;
  const now = (deps.now ?? (() => new Date()))();
  if (target.kind === "everyone")
    return {
      sessions: await repo.countAllSessions(),
      tokens: await repo.countAllActiveAccessTokens(now),
      scimTokens: await repo.countAllScimTokens(now),
    };
  const user = await findTarget(repo, target.email);
  return {
    email: user.email,
    sessions: await repo.countSessions(user.id),
    tokens: await repo.countActiveAccessTokens(user.id, now),
    scimTokens: 0,
  };
};

/**
 * Ends sessions and revokes access tokens, everyone's or one person's, in one transaction with its
 * audit event (098, for incidents). Nobody is disabled and no password changes: people sign in
 * again and make new tokens. Returns what it ended; zeros when there was nothing left.
 */
export const revokeAccess = async (
  deps: InstanceAccessDeps,
  target: AccessTarget,
  kinds: AccessKinds,
): Promise<AccessCounts> => {
  const now = (deps.now ?? (() => new Date()))();
  return deps.repo.transaction(async (repo) => {
    const user = target.kind === "user" ? await findTarget(repo, target.email) : null;
    const sessions = !kinds.sessions
      ? 0
      : user
        ? await repo.deleteSessions(user.id)
        : await repo.deleteAllSessions();
    const tokens = !kinds.tokens
      ? 0
      : user
        ? await repo.revokeAccessTokens(user.id, now)
        : await repo.revokeAllAccessTokens(now);
    // Everyone's tokens include the identity providers' SCIM tokens (108): a leaked one would let
    // a provider's impostor create accounts. Root makes new ones on each provider's page.
    const scimTokens = kinds.tokens && !user ? await repo.revokeAllScimTokens(now) : 0;
    await repo.recordAudit(
      {
        actorId: null,
        action: "instance.access_revoked",
        target: user ? { type: "user", id: user.id } : { type: "instance", id: null },
        metadata: {
          via: "cli",
          scope: user ? "user" : "everyone",
          ...(user ? { email: user.email } : {}),
          sessionsEnded: sessions,
          tokensRevoked: tokens,
          ...(scimTokens > 0 ? { scimTokensRevoked: scimTokens } : {}),
        },
      },
      now,
    );
    return user
      ? { email: user.email, sessions, tokens, scimTokens }
      : { sessions, tokens, scimTokens };
  });
};

/**
 * After a new AUTH_SECRET (098's `rotate-secret`): ends every session and records
 * `instance.secret_rotated`, then runs `writeSecret` before the transaction commits, so a settings
 * file that can't be written leaves the sessions as they were. Cookies signed with the old secret
 * would stop working after a restart anyway; ending the sessions now covers the server still
 * running with it. Two-factor secrets are encrypted with a key from AUTH_SECRET, so they can't be
 * read any more: every account's two-factor is turned off too (105), and set up again. Never sees
 * the secret itself. Returns how many sessions ended and how many accounts' two-factor went.
 */
export const endSessionsForNewSecret = async (
  deps: InstanceAccessDeps,
  writeSecret: () => void,
  /**
   * The identity providers' client secrets under the new key (106): the stored value
   * re-encrypted, or null when the old key can't read it (it stays, and stays unreadable).
   */
  rekey?: (providerId: string, stored: string) => string | null,
  /** The same for the instance settings holding a secret (136), by setting key. */
  rekeySetting?: (key: string, stored: string) => string | null,
  /** The same for the queued emails' bodies (189), by outbox row. */
  rekeyMailBody?: (id: string, stored: string) => string | null,
  /** The same for the git repositories' tokens (152), by repository and its URL. */
  rekeyGitToken?: (id: string, url: string, stored: string) => string | null,
): Promise<{
  sessions: number;
  twoFactorCleared: number;
  providerSecrets: number;
  settingSecrets: number;
  unreadable: number;
  /** Instance setting secrets the old key couldn't read: they stay, and stay unreadable. */
  settingUnreadable: number;
  /** Queued emails re-sealed (189), and those whose body the old key couldn't read, dropped. */
  mailResealed: number;
  mailDropped: number;
  /** Git repositories' tokens re-sealed (152), and those the old key couldn't read (they stay). */
  gitTokens: number;
  gitUnreadable: number;
}> => {
  const now = (deps.now ?? (() => new Date()))();
  return deps.repo.transaction(async (repo) => {
    const sessions = await repo.deleteAllSessions();
    const twoFactorCleared = await repo.clearAllTwoFactor(now);
    // Re-encrypted in the same transaction as the rest: if anything fails, nothing changed.
    let providerSecrets = 0;
    let unreadable = 0;
    if (rekey)
      for (const { id, secretEnc } of await repo.providerSecrets()) {
        const next = rekey(id, secretEnc);
        if (next === null) unreadable++;
        else {
          await repo.setProviderSecret(id, next);
          providerSecrets++;
        }
      }
    let settingSecrets = 0;
    let settingUnreadable = 0;
    if (rekeySetting)
      for (const { key, valueEnc } of await repo.instanceSecrets()) {
        // Written only over the value read: one root saved meanwhile is re-sealed in its turn.
        let current: string | null = valueEnc;
        let done = false;
        for (let attempt = 0; current !== null && !done && attempt < 3; attempt++) {
          const next = rekeySetting(key, current);
          if (next === null) break;
          done = await repo.setInstanceSecret(key, current, next);
          if (!done) current = await repo.instanceSecret(key);
        }
        if (done) settingSecrets++;
        else if (current !== null) settingUnreadable++;
      }
    // The queued emails' bodies (189), written only over the value read, as above. One the old
    // key can't open would never go: it's dropped, its body deleted, and counted.
    let mailResealed = 0;
    let mailDropped = 0;
    if (rekeyMailBody)
      for (const { id, bodyEnc } of await repo.mailBodies()) {
        const next = rekeyMailBody(id, bodyEnc);
        if (next === null) {
          if (await repo.dropMailBody(id, bodyEnc)) mailDropped++;
        } else if (await repo.setMailBody(id, bodyEnc, next)) mailResealed++;
      }
    // The git repositories' tokens (152), written only over the value read. One the old key can't
    // open stays, and stays unreadable: the tab says to enter it again.
    let gitTokens = 0;
    let gitUnreadable = 0;
    if (rekeyGitToken)
      for (const { id, url, tokenEnc } of await repo.gitTokens()) {
        const next = rekeyGitToken(id, url, tokenEnc);
        if (next === null) gitUnreadable++;
        else if (await repo.replaceGitToken(id, tokenEnc, next)) gitTokens++;
      }
    await repo.recordAudit(
      {
        actorId: null,
        action: "instance.secret_rotated",
        target: { type: "instance", id: null },
        metadata: {
          via: "cli",
          sessionsEnded: sessions,
          ...(twoFactorCleared > 0 ? { twoFactorCleared } : {}),
          ...(providerSecrets > 0 ? { providerSecretsReencrypted: providerSecrets } : {}),
          ...(settingSecrets > 0 ? { settingSecretsReencrypted: settingSecrets } : {}),
          ...(mailResealed > 0 ? { mailResealed } : {}),
          ...(mailDropped > 0 ? { mailDropped } : {}),
          ...(gitTokens > 0 ? { gitTokensReencrypted: gitTokens } : {}),
        },
      },
      now,
    );
    writeSecret();
    return {
      sessions,
      twoFactorCleared,
      providerSecrets,
      settingSecrets,
      unreadable,
      settingUnreadable,
      mailResealed,
      mailDropped,
      gitTokens,
      gitUnreadable,
    };
  });
};

/**
 * After a restore (099, 105): the stored two-factor secrets were encrypted with the archive's
 * AUTH_SECRET. When the server will run with another one (`secret`, missing when none is set),
 * they can't be read: every account's two-factor is turned off, and set up again. An archive with
 * no AUTH_SECRET can't be compared, so one stored secret is tried with `secret` (`readable`).
 * Returns how many accounts' two-factor went (0 when they're readable, or there are none).
 */
export const clearTwoFactorAfterRestore = async (
  deps: InstanceAccessDeps & { readable: (secret: string) => Promise<boolean | null> },
  secrets: { archived?: string; secret?: string },
): Promise<number> => {
  const { archived, secret } = secrets;
  const unreadable = !secret
    ? true
    : archived
      ? archived !== secret
      : (await deps.readable(secret)) === false;
  if (!unreadable) return 0;
  const now = (deps.now ?? (() => new Date()))();
  return deps.repo.transaction((repo) => repo.clearAllTwoFactor(now));
};
