import { AsyncLocalStorage } from "node:async_hooks";
import { sameFingerprint } from "../models/password-fingerprint";

/**
 * The passwords a request checked (200): the fingerprint of each stored hash a password check
 * matched while the request ran. Better Auth checks the password, then creates the session; the
 * session's hooks read this to keep the session only while that password is still the account's.
 *
 * Only memory, only for the request: every Better Auth call runs in its own store
 * (`runWithPasswordChecks`, around `auth.api`), and a call made inside another shares its store.
 */
const storage = new AsyncLocalStorage<Set<string>>();

/** Runs `fn` with a store of its own, or in the store of the call it runs in. */
export const runWithPasswordChecks = <T>(fn: () => T): T =>
  storage.getStore() ? fn() : storage.run(new Set(), fn);

/** Records a check that matched. Outside a store (a script, a test) there's nothing to record. */
export const recordPasswordCheck = (fingerprint: string): void => {
  storage.getStore()?.add(fingerprint);
};

/**
 * Records a password the request wrote (Change password's new one, 200): its session is kept while
 * the account's password is the one it wrote.
 */
export const recordPasswordWrite = (fingerprint: string): void => recordPasswordCheck(fingerprint);

/** The fingerprints the request knows, checked or written: what two-factor's first step keeps. */
export const knownPasswords = (): string[] => [...(storage.getStore() ?? [])];

/** Whether the request checked any password. */
export const checkedAPassword = (): boolean => (storage.getStore()?.size ?? 0) > 0;

/** Whether the request checked (or wrote) the password whose fingerprint this is. */
export const checkedPassword = (fingerprint: string): boolean => {
  for (const checked of storage.getStore() ?? [])
    if (sameFingerprint(checked, fingerprint)) return true;
  return false;
};

/** What the current store holds, or null outside one: only for tests of the store itself. */
export const passwordChecksForTests = (): ReadonlySet<string> | null => {
  const store = storage.getStore();
  return store ? new Set(store) : null;
};
