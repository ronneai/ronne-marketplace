import { describe, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => cache);
const imports = vi.hoisted(() => ({ withdrawImportPermission: vi.fn(async () => undefined) }));
vi.mock("@/server/domains/imports/actions/imports", () => imports);
vi.mock("@/server/http/request-headers", () => ({ requestHeaders: async () => new Headers() }));
vi.mock("@/server/http/server-action", () => ({
  serverAction: <A extends unknown[], R>(action: (...args: A) => Promise<R>) => action,
}));

const { withdrawPermissionAction } = await import("./actions");

describe("Withdraw permission (154)", () => {
  it("withdraws only with the confirmation ticked, whatever the browser sent", async () => {
    const refused = await withdrawPermissionAction("s1", {}, new FormData());
    expect(refused.error).toBe("Tick the box first: the author asked to withdraw it.");
    expect(imports.withdrawImportPermission).not.toHaveBeenCalled();
    const ticked = new FormData();
    ticked.set("confirm", "on");
    expect(await withdrawPermissionAction("s1", {}, ticked)).toEqual({ done: true });
    expect(imports.withdrawImportPermission).toHaveBeenCalledWith(expect.any(Headers), "s1");
    expect(cache.revalidatePath).toHaveBeenCalledWith("/reviews/s1");
  });
});
