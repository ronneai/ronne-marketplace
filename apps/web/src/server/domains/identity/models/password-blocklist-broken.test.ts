import { describe, expect, it, vi } from "vitest";

// A broken build: the list module holds almost nothing (196, SPEC edge cases).
vi.mock("../lists/common-passwords", () => ({ COMMON_PASSWORDS: "password1234\n" }));

describe("a damaged common-passwords list (196)", () => {
  it("refuses to be used, naming the file, so the server doesn't start", async () => {
    const { commonPasswords } = await import("./password-blocklist");
    expect(() => commonPasswords()).toThrow(/common-passwords\.ts\) holds 1 entries/);
  });

  it("stops the server's start", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const { register } = await import("../../../../instrumentation");
    await expect(register()).rejects.toThrow(/common-passwords/);
    vi.unstubAllEnvs();
  });
});
