import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { InvalidPasswordError } from "../exceptions/errors";
import { countInRange, PWNED_RANGE_URL, pwnedRangeCheck, rangeParts } from "./breach-check";
import { checkNewPassword, checkNewPasswordOffline, findWeakness } from "./password-check";

const CANDIDATE = "correct horse battery staple";
const sha1 = (text: string) => createHash("sha1").update(text).digest("hex").toUpperCase();

/** A padded range answer (as the service sends with Add-Padding): real lines and count-0 padding. */
const rangeBody = (suffix: string, count: number) =>
  [
    "0018A45C4D1DEF81644B54AB7F969B88D65:1",
    "00D4F6E8FA6EECAD2A3AA415EEC418D38EC:0",
    `${suffix}:${count}`,
    "011053FD0102E94D6AE2F8B83D76FAF94F6:0",
  ].join("\r\n");

const answer = (status: number, body = "") =>
  vi.fn<typeof fetch>(async () => new Response(body, { status }));

describe("Have I Been Pwned's range check (196)", () => {
  it("splits the SHA-1 into a 5-character prefix and the suffix", async () => {
    const hex = sha1(CANDIDATE);
    expect(await rangeParts(CANDIDATE)).toEqual({ prefix: hex.slice(0, 5), suffix: hex.slice(5) });
  });

  it("reads a suffix's count, padding lines and absent suffixes as 0", () => {
    const body = rangeBody("ABCDEF0123456789ABCDEF0123456789ABC", 42);
    expect(countInRange(body, "ABCDEF0123456789ABCDEF0123456789ABC")).toBe(42);
    expect(countInRange(body, "00D4F6E8FA6EECAD2A3AA415EEC418D38EC")).toBe(0);
    expect(countInRange(body, "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF")).toBe(0);
    expect(countInRange("", "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF")).toBe(0);
  });

  it("sends only the prefix, with padding, and finds a hit locally", async () => {
    const { prefix, suffix } = await rangeParts(CANDIDATE);
    const send = answer(200, rangeBody(suffix, 3));
    expect(await pwnedRangeCheck({ fetch: send })(CANDIDATE)).toBe("found");
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0] ?? [];
    expect(url).toBe(`${PWNED_RANGE_URL}${prefix}`);
    expect(String(url)).not.toContain(suffix);
    expect(String(url)).toMatch(/\/range\/[0-9A-F]{5}$/);
    expect(init?.headers).toEqual({ "Add-Padding": "true", "User-Agent": "ronne-marketplace" });
    expect(init?.body).toBeUndefined();
    expect(init?.credentials).toBe("omit");
    // Nothing of the candidate anywhere in what's sent.
    const sent = JSON.stringify([url, init?.headers, init?.method]);
    expect(sent).not.toContain(CANDIDATE);
    expect(sent).not.toContain(suffix);
  });

  it("is clear when the suffix is only padding or absent", async () => {
    const { suffix } = await rangeParts(CANDIDATE);
    expect(await pwnedRangeCheck({ fetch: answer(200, rangeBody(suffix, 0)) })(CANDIDATE)).toBe(
      "clear",
    );
    expect(
      await pwnedRangeCheck({ fetch: answer(200, rangeBody("F".repeat(35), 9)) })(CANDIDATE),
    ).toBe("clear");
  });

  it("fails open on a 200 that isn't a range's answer (a captive portal, a proxy's page)", async () => {
    const failures: string[] = [];
    const line = `${"A".repeat(35)}:5`;
    for (const body of [
      "<html>captive portal</html>",
      "",
      "OK",
      "ABC:1\nnot hex at all",
      `<html>\n${line}\n</html>`,
      `${"A".repeat(35)}:${"9".repeat(5000)}`,
    ])
      expect(
        await pwnedRangeCheck({
          fetch: answer(200, body),
          onFailure: (r) => void failures.push(r),
        })(CANDIDATE),
        body,
      ).toBe("unavailable");
    expect(failures).toEqual(Array(6).fill("not_a_range"));
  });

  it("fails open on an error, a status other than 200 and a timeout, and says why", async () => {
    const failures: string[] = [];
    const onFailure = (reason: string) => {
      failures.push(reason);
    };
    const thrown = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await pwnedRangeCheck({ fetch: thrown, onFailure })(CANDIDATE)).toBe("unavailable");
    expect(await pwnedRangeCheck({ fetch: answer(503), onFailure })(CANDIDATE)).toBe("unavailable");
    const hangs = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
        ),
    );
    expect(await pwnedRangeCheck({ fetch: hangs, onFailure, timeoutMs: 20 })(CANDIDATE)).toBe(
      "unavailable",
    );
    expect(failures).toEqual(["error", "status_503", "timeout"]);
  });

  it("stays open when recording the failure fails too", async () => {
    const check = pwnedRangeCheck({
      fetch: answer(500),
      onFailure: () => {
        throw new Error("database gone");
      },
    });
    expect(await check(CANDIDATE)).toBe("unavailable");
  });
});

describe("checkNewPassword (196)", () => {
  it("applies the length rule, then the offline list, then the range check", async () => {
    await expect(checkNewPassword("short", {})).rejects.toMatchObject({ reason: "too_short" });
    await expect(checkNewPassword("password1234", {})).rejects.toMatchObject({ reason: "common" });
    const breached = vi.fn(async () => "found" as const);
    await expect(checkNewPassword(CANDIDATE, {}, breached)).rejects.toBeInstanceOf(
      InvalidPasswordError,
    );
    // The offline list decides first: the service isn't asked about a listed password.
    breached.mockClear();
    await expect(checkNewPassword("password1234", {}, breached)).rejects.toThrow();
    expect(breached).not.toHaveBeenCalled();
  });

  it("lets a good password through, and when the service can't answer", async () => {
    await expect(checkNewPassword(CANDIDATE, {})).resolves.toBeUndefined();
    await expect(
      checkNewPassword(CANDIDATE, {}, async () => "unavailable"),
    ).resolves.toBeUndefined();
    await expect(checkNewPassword(CANDIDATE, {}, async () => "clear")).resolves.toBeUndefined();
  });

  it("names where it found a weakness", async () => {
    expect(await findWeakness("password1234", {})).toBe("list");
    expect(await findWeakness("uvwxyzabcdefgh", {})).toBe("pattern");
    expect(await findWeakness("acmeronne2026", { host: "acme.ronne.dev" })).toBe("context");
    expect(await findWeakness(CANDIDATE, {}, async () => "found")).toBe("hibp");
    expect(await findWeakness(CANDIDATE, {})).toBeNull();
  });

  it("checks offline only in the terminal", () => {
    expect(() => checkNewPasswordOffline("password1234", {})).toThrow(InvalidPasswordError);
    expect(() => checkNewPasswordOffline(CANDIDATE, {})).not.toThrow();
  });
});
