import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * Which stored password a check matched (200): HMAC-SHA256 of the stored hash, under a key
 * HKDF-SHA256 derives from AUTH_SECRET for this purpose. Every password write makes a new hash (a
 * new salt), so the fingerprint names one version of the password exactly. It's what a request
 * remembers, and what two-factor's pending sign-in keeps, so neither holds the hash itself.
 */
const keys = new Map<string, Buffer>();
const keyOf = (authSecret: string): Buffer => {
  let key = keys.get(authSecret);
  if (!key) {
    key = Buffer.from(hkdfSync("sha256", authSecret, Buffer.alloc(0), "password-fingerprint", 32));
    if (keys.size >= 8) keys.clear();
    keys.set(authSecret, key);
  }
  return key;
};

/** The fingerprint of a stored password hash (hex). */
export const passwordFingerprint = (authSecret: string, storedHash: string): string =>
  createHmac("sha256", keyOf(authSecret)).update(storedHash, "utf8").digest("hex");

/** Whether two fingerprints are the same, in constant time. */
export const sameFingerprint = (a: string, b: string): boolean => {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
};
