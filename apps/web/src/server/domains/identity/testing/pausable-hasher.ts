import type { PasswordHasher } from "../models/password-hasher";
import { argon2PasswordHasher } from "../repositories/argon2-password-hasher";

/** A check stopped by `pauseNextVerify`: it has checked, and waits to return. */
export type PausedVerify = {
  /** Resolves once the check has run, and holds its result until `release`. */
  reached: Promise<void>;
  /** Lets the check return. */
  release: () => void;
};

/**
 * A hasher whose next successful `verify` waits before returning (200), so a test can change the
 * password between a sign-in's check and the session it creates: the race, forced and not timed.
 * Pauses are taken in the order they were asked for, one per matching check.
 */
export const pausableHasher = (
  inner: PasswordHasher = argon2PasswordHasher,
): PasswordHasher & { pauseNextVerify: () => PausedVerify } => {
  const pending: { reached: () => void; gate: Promise<void> }[] = [];
  return {
    hash: (password) => inner.hash(password),
    verify: async (hash, password) => {
      const matches = await inner.verify(hash, password);
      const pause = matches ? pending.shift() : undefined;
      if (pause) {
        pause.reached();
        await pause.gate;
      }
      return matches;
    },
    pauseNextVerify: () => {
      let reached = () => {};
      let release = () => {};
      const reachedPromise = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      pending.push({ reached, gate });
      return { reached: reachedPromise, release };
    },
  };
};
