import { describe, expect, it } from "vitest";
import { InvalidEmailError, InvalidNameError, InvalidPasswordError } from "../exceptions/errors";
import { validatePassword } from "./password";
import { createdVia, normalizeEmail, normalizeName } from "./user";

describe("validatePassword", () => {
  it.each(["a".repeat(12), "a".repeat(128), "correct horse battery", "ééééééééééééé"])(
    "accepts %j",
    (password) => {
      expect(() => validatePassword(password)).not.toThrow();
    },
  );

  it("rejects 11 characters as too short, and 129 as too long", () => {
    expect(() => validatePassword("a".repeat(11))).toThrowError(InvalidPasswordError);
    expect(() => validatePassword("a".repeat(129))).toThrowError(/at most 128/);
  });

  it("counts characters, not bytes", () => {
    expect(() => validatePassword("🔑".repeat(12))).not.toThrow();
  });

  it("refuses what sign-in can't take: over 128 UTF-16 units, as Better Auth counts (192)", () => {
    expect(() => validatePassword("🔑".repeat(64))).not.toThrow();
    expect(() => validatePassword("🔑".repeat(65))).toThrowError(/at most 128/);
    expect(() => validatePassword("😀".repeat(100))).toThrowError(/at most 128/);
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Root@Example.COM ")).toBe("root@example.com");
  });

  it.each(["", "root", "root@", "@example.com", "root@example", "ro ot@example.com"])(
    "rejects %j",
    (email) => {
      expect(() => normalizeEmail(email)).toThrowError(InvalidEmailError);
    },
  );
});

describe("normalizeName", () => {
  it("trims, and rejects empty or over-long names", () => {
    expect(normalizeName("  Root  ")).toBe("Root");
    expect(() => normalizeName("   ")).toThrowError(InvalidNameError);
    expect(() => normalizeName("x".repeat(256))).toThrowError(InvalidNameError);
  });
});

describe("createdVia (191)", () => {
  it.each(["setup", "root", "sign_up", "scim", "provider:entra", "unknown"])(
    "keeps %j",
    (value) => {
      expect(createdVia(value)).toBe(value);
    },
  );

  it.each([null, undefined, "", "web", "SETUP", "provider:", "Provider:entra"])(
    "reads %j as unknown",
    (value) => {
      expect(createdVia(value)).toBe("unknown");
    },
  );
});
