import { describe, expect, it } from "vitest";
import { hashFingerprint, sameFingerprint } from "./hash-fingerprint";

const secret = "a-secret-a-secret-a-secret-a-secret-00";
const hash = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g";

describe("hashFingerprint", () => {
  it("is the same for the same hash and secret", () => {
    expect(hashFingerprint(secret, hash)).toBe(hashFingerprint(secret, hash));
    expect(hashFingerprint(secret, hash)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for any other hash", () => {
    expect(hashFingerprint(secret, hash)).not.toBe(hashFingerprint(secret, `${hash}x`));
    expect(hashFingerprint(secret, hash)).not.toBe(hashFingerprint(secret, hash.slice(1)));
  });

  it("differs under another secret, and never is the hash itself", () => {
    expect(hashFingerprint(secret, hash)).not.toBe(hashFingerprint(`${secret}1`, hash));
    expect(hashFingerprint(secret, hash)).not.toContain("argon2");
  });
});

describe("sameFingerprint", () => {
  it("is true only for equal values", () => {
    const a = hashFingerprint(secret, hash);
    expect(sameFingerprint(a, a)).toBe(true);
    expect(sameFingerprint(a, hashFingerprint(secret, `${hash}x`))).toBe(false);
    expect(sameFingerprint(a, a.slice(1))).toBe(false);
    expect(sameFingerprint(a, "")).toBe(false);
  });
});
