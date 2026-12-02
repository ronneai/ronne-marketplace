import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/domains/identity/exceptions/errors";
import { SystemStatusLimitError } from "@/server/domains/operations/exceptions/errors";
import type { SystemStatus } from "@/server/domains/operations/models/system-status";
import { toSystemRead } from "./read";

describe("toSystemRead (202)", () => {
  it("hands back the status it read", async () => {
    const status = { at: "2026-12-02T12:00:00.000Z" } as SystemStatus;
    expect(await toSystemRead(async () => status)).toEqual({ ok: true, status });
  });

  it("answers reading too often with how long to wait, not an error", async () => {
    expect(
      await toSystemRead(async () => {
        throw new SystemStatusLimitError(30, 12);
      }),
    ).toEqual({ ok: false, reason: "too_many", retryAfterSeconds: 12 });
  });

  it("lets the permission's refusal, and any other error, through", async () => {
    await expect(
      toSystemRead(async () => {
        throw new ForbiddenError("system.view");
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      toSystemRead(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });
});
