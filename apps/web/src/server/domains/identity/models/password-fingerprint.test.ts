import { describe, expect, it } from "vitest";
import { passwordFingerprint, sameFingerprint } from "./password-fingerprint";

const secret = "a-secret-a-secret-a-secret-a-secret-00";
const hash = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g";

describe("passwordFingerprint", () => {
  it("is the same for the same hash and secret", () => {
    expect(passwordFingerprint(secret, hash)).toBe(passwordFingerprint(secret, hash));
    expect(passwordFingerprint(secret, hash)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for any other hash", () => {
    expect(passwordFingerprint(secret, hash)).not.toBe(passwordFingerprint(secret, `${hash}x`));
    expect(passwordFingerprint(secret, hash)).not.toBe(passwordFingerprint(secret, hash.slice(1)));
  });

  it("differs under another secret, and never is the hash itself", () => {
    expect(passwordFingerprint(secret, hash)).not.toBe(passwordFingerprint(`${secret}1`, hash));
    expect(passwordFingerprint(secret, hash)).not.toContain("argon2");
  });
});

describe("sameFingerprint", () => {
  it("is true only for equal values", () => {
    const a = passwordFingerprint(secret, hash);
    expect(sameFingerprint(a, a)).toBe(true);
    expect(sameFingerprint(a, passwordFingerprint(secret, `${hash}x`))).toBe(false);
    expect(sameFingerprint(a, a.slice(1))).toBe(false);
    expect(sameFingerprint(a, "")).toBe(false);
  });
});
