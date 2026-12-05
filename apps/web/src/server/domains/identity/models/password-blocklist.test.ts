import { describe, expect, it } from "vitest";
import {
  blocklistMatch,
  commonPasswords,
  contextWords,
  MIN_LIST_ENTRIES,
  passwordKey,
} from "./password-blocklist";

describe("the offline password blocklist (196)", () => {
  it("loads the bundled list, the real one", () => {
    const list = commonPasswords();
    expect(list.size).toBeGreaterThan(MIN_LIST_ENTRIES);
    expect(list.has("password1234")).toBe(true);
    // Every entry is as the check compares: NFKC, lower case, 12 characters or more.
    for (const entry of [...list].slice(0, 500)) {
      expect(entry).toBe(passwordKey(entry));
      expect([...entry].length).toBeGreaterThanOrEqual(12);
    }
  });

  it("refuses a listed password, whatever its case or width", () => {
    for (const listed of [
      "password1234",
      "Password1234",
      "PASSWORD1234",
      "ｐａｓｓｗｏｒｄ１２３４",
    ])
      expect(blocklistMatch(listed), listed).toBe("list");
    expect(blocklistMatch("qwerty123456")).toBe("list");
    expect(blocklistMatch("iloveyou1234")).toBe("list");
  });

  it("refuses repeats, runs and keyboard walks", () => {
    // Some are on the list too, which is checked first: refused either way.
    for (const pattern of [
      "aaaaaaaaaaaa",
      "ZZZZZZZZZZZZZZ",
      "abababababab",
      "abcabcabcabc",
      "1234123412341234",
      "123456789012",
      "210987654321",
      "abcdefghijkl",
      "lkjihgfedcba",
      "uvwxyzabcdef",
      "qwertyuiopas",
      "QWERTYUIOPASDF",
      "mnbvcxzlkjhg",
      "!@#$%^&*()!@",
    ])
      expect(blocklistMatch(pattern), pattern).toMatch(/^(pattern|list)$/);
    for (const unlisted of ["ẞẞẞẞẞẞẞẞẞẞẞẞ", "uvwxyzabcdefgh", "kjhgfdsapoiuytre", "9012345678901"])
      expect(blocklistMatch(unlisted), unlisted).toBe("pattern");
  });

  it("refuses context words, alone or repeated, with digits and punctuation at the ends", () => {
    const acme = { host: "acme.ronne.dev", email: "frank.smith@example.org", name: "Frank Smith" };
    for (const word of [
      "acmeronne2026",
      "AcmeRonne2026!",
      "acme-ronne-2026",
      "2026acme.ronne",
      "ronneronneronne",
      "marketplace2026",
      "marketplacemarketplace",
      "frank.smith1980",
      "FrankFrankFrank!",
      "smithsmith2024",
      "FrankSmith2024!",
      "exampleexample12",
      "!!!example!!!123",
    ])
      expect(blocklistMatch(word, acme), word).toBe("context");
  });

  it("lets near misses through", () => {
    const acme = { host: "acme.ronne.dev", email: "frank.smith@example.org", name: "Frank Smith" };
    for (const fine of [
      "correct horse battery staple",
      "acmeronne-is-my-favourite",
      "frank-likes-green-tea",
      "password1234x7k",
      "123456789013",
      "abcdefghijkm",
      "qwertyuiopaz",
      "aaaaaaaaaaab",
      "abcdeabcdeab",
      "Tr0ub4dor&3xyz",
      "ēēēēēēēēēēēa",
    ])
      expect(blocklistMatch(fine, acme), fine).toBeNull();
  });

  it("reads context words from the host, the address and the name, 3 characters or more", () => {
    const words = contextWords({
      host: "acme.ronne.dev",
      email: "Jo.Lee@Mail.Example.co",
      name: "Jo Ann Lee-Park",
    });
    expect(words).toEqual(
      expect.arrayContaining(["ronne", "rmk", "marketplace", "acmeronne", "acme", "jolee"]),
    );
    expect(words).toEqual(expect.arrayContaining(["mailexample", "example", "ann", "lee", "park"]));
    expect(words).not.toContain("jo");
    expect(words).not.toContain("dev");
    expect(words).not.toContain("co");
    expect(contextWords({ host: "localhost:3000" })).toContain("localhost");
    expect(contextWords({ host: "acme.example:7651" })).toContain("acme");
    // An address as the host says nothing about the instance.
    expect(contextWords({ host: "[::1]:3000" })).toEqual([
      "ronne",
      "ronneai",
      "rmk",
      "marketplace",
    ]);
    expect(contextWords({ host: "127.0.0.1" })).toEqual(["ronne", "ronneai", "rmk", "marketplace"]);
  });

  it("keeps names with combining marks whole (196 witness)", () => {
    expect(blocklistMatch("अमितअमितअमित2024", { name: "अमित शर्मा" })).toBe("context");
    // A word ending in a vowel sign (a mark): the trim keeps it.
    expect(blocklistMatch("शर्माशर्माशर्मा2024", { name: "अमित शर्मा" })).toBe("context");
    expect(blocklistMatch("İlkayİlkay2024", { name: "İlkay Gündoğan" })).toBe("context");
    expect(blocklistMatch("gündoğan2024!", { name: "İlkay Gündoğan" })).toBe("context");
  });

  it("ignores invisible characters and spaces at the ends of a listed password", () => {
    for (const hidden of [
      "password\u200b1234",
      "pass\u00adword1234",
      " password1234 ",
      "\ufeffpassword1234",
    ])
      expect(blocklistMatch(hidden), JSON.stringify(hidden)).toBe("list");
    // Spaces inside are part of the password.
    expect(blocklistMatch("pass word 1234 x")).toBeNull();
  });

  it("compares names in any script after NFKC", () => {
    expect(blocklistMatch("ÉlodieÉlodie2024", { name: "Élodie Durand" })).toBe("context");
    // The decomposed é (e + combining accent) is the same name.
    expect(blocklistMatch("ÉlodieÉlodie2024", { name: "Élodie Durand" })).toBe("context");
    expect(blocklistMatch("東京東京東京東京東京東京", { name: "東京 太郎" })).toBe("pattern");
  });
});
