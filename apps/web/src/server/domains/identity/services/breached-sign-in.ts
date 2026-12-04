import { blocklistMatch } from "../models/password-blocklist";
import type { IdentityRepository } from "../repositories/identity-repository";
import type { BreachCheck } from "./breach-check";
import type { PasswordFinding } from "./password-check";

/** Have I Been Pwned is asked about an account's password at most once a day at sign-in (196). */
export const BREACH_RECHECK_MS = 24 * 60 * 60 * 1000;

/** The account a right password was just typed for. */
export type SignedInAccount = { id: string; email: string; name: string };

/**
 * The check at sign-in, after a right password (196): web sign-in and `POST /api/v1/auth/token`
 * call it before anything is handed out. Left out of a service's deps, nothing is checked.
 */
export type SignInPasswordCheck = (
  account: SignedInAccount,
  typed: string,
  ip: string | null,
) => Promise<void>;

export type SignInCheckDeps = {
  repo: IdentityRepository;
  /** Have I Been Pwned when root turned it on, or null. */
  breached: () => Promise<BreachCheck | null>;
  /** The instance's host, a context word. */
  host?: string | null;
  now?: () => Date;
};

/**
 * NIST SP 800-63B-4 §3.1.1.2: a password known to be compromised must be changed. A right password
 * is checked against the offline blocklist every time, and against Have I Been Pwned (when it's on)
 * at most once a day per account; a clear answer is recorded in `password_checks`, an unavailable
 * one isn't (fail open, asked again next time). A match holds the account with reason `breached`
 * (128's hold: a new password before anything else), queues `password_found_breached` to its
 * address (189) and records `user.password_found_breached` with where it was found, never the
 * password, all in one transaction. An account already held (by root, or an earlier sign-in) is
 * left as it is: no second notice for each sign-in. The reads and the range check happen before
 * the transaction (docs/knowledge/reads-inside-transactions.md).
 */
export const checkPasswordAtSignIn = async (
  deps: SignInCheckDeps,
  account: SignedInAccount,
  typed: string,
  ip: string | null,
): Promise<PasswordFinding | null> => {
  const at = (deps.now ?? (() => new Date()))();
  if ((await deps.repo.passwordChangeReason(account.id)) !== null) return null;
  let finding: PasswordFinding | null = blocklistMatch(typed, {
    host: deps.host ?? null,
    email: account.email,
    name: account.name,
  });
  if (!finding) {
    const breached = await deps.breached();
    if (breached) {
      const checked = await deps.repo.passwordCheckedAt(account.id);
      if (!checked || at.getTime() - checked.getTime() >= BREACH_RECHECK_MS) {
        const result = await breached(typed);
        if (result === "found") finding = "hibp";
        else if (result === "clear") await deps.repo.recordPasswordCheck(account.id, at);
      }
    }
  }
  if (!finding) return null;
  const source = finding;
  await deps.repo.transaction(async (repo) => {
    if (!(await repo.holdForBreach(account.id, at))) return;
    await repo.queueSecurityNotice(account.id, "password_found_breached", at);
    await repo.recordAudit(
      {
        actorId: account.id,
        action: "user.password_found_breached",
        target: { type: "user", id: account.id },
        metadata: { source },
        ipAddress: ip,
      },
      at,
    );
  });
  return finding;
};
