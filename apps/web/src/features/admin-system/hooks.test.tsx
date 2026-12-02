// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SystemStatus } from "@/server/domains/operations/models/system-status";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => ({ readSystemStatus: read }));

const { useSystemStatus, REFRESH_EVERY_MS } = await import("./hooks");

const status = (at: string) => ({ at }) as SystemStatus;
let latest: ReturnType<typeof useSystemStatus>;
const Probe = ({ initial }: { initial: Parameters<typeof useSystemStatus>[0] }) => {
  latest = useSystemStatus(initial);
  return null;
};

let root: Root;
let host: HTMLElement;
let visibility: "visible" | "hidden";

const mount = async (initial: Parameters<typeof useSystemStatus>[0]) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Probe initial={initial} />));
};
const tick = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const show = (state: "visible" | "hidden") =>
  act(async () => {
    visibility = state;
    document.dispatchEvent(new Event("visibilitychange"));
  });

beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset();
  read.mockResolvedValue({ ok: true, status: status("later") });
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("useSystemStatus (202)", () => {
  it("starts from what the server rendered, and reads nothing until the first tick", async () => {
    await mount({ ok: true, status: status("first") });
    expect(latest.status?.at).toBe("first");
    expect(latest.waitSeconds).toBeNull();
    await tick(REFRESH_EVERY_MS - 1);
    expect(read).not.toHaveBeenCalled();
  });

  it("reads again every 30 seconds while the tab is visible", async () => {
    await mount({ ok: true, status: status("first") });
    await tick(REFRESH_EVERY_MS);
    expect(read).toHaveBeenCalledTimes(1);
    expect(latest.status?.at).toBe("later");
    await tick(REFRESH_EVERY_MS);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("reads nothing on a tick while the tab is hidden", async () => {
    await mount({ ok: true, status: status("first") });
    await show("hidden");
    await tick(REFRESH_EVERY_MS * 3);
    expect(read).not.toHaveBeenCalled();
  });

  it("reads at once when the tab is shown again, and not when it is hidden", async () => {
    await mount({ ok: true, status: status("first") });
    await show("hidden");
    expect(read).not.toHaveBeenCalled();
    await show("visible");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("stops reading once the page is gone", async () => {
    await mount({ ok: true, status: status("first") });
    await act(async () => root.unmount());
    await tick(REFRESH_EVERY_MS * 3);
    await show("visible");
    expect(read).not.toHaveBeenCalled();
    // The afterEach unmounts again: mount a fresh root for it to unmount.
    root = createRoot(host);
  });

  it("refreshes by hand, and keeps the last status when it reads too often", async () => {
    await mount({ ok: true, status: status("first") });
    read.mockResolvedValue({ ok: false, reason: "too_many", retryAfterSeconds: 12 });
    await act(async () => latest.refresh());
    expect(latest.status?.at).toBe("first");
    expect(latest.waitSeconds).toBe(12);
    read.mockResolvedValue({ ok: true, status: status("again") });
    await act(async () => latest.refresh());
    expect(latest.status?.at).toBe("again");
    expect(latest.waitSeconds).toBeNull();
  });

  it("keeps the last status and says so when a read fails", async () => {
    await mount({ ok: true, status: status("first") });
    read.mockRejectedValue(new Error("network"));
    await act(async () => latest.refresh());
    expect(latest.failed).toBe(true);
    expect(latest.status?.at).toBe("first");
    read.mockResolvedValue({ ok: true, status: status("back") });
    await act(async () => latest.refresh());
    expect(latest.failed).toBe(false);
  });

  it("starts without a status when the first read was too soon", async () => {
    await mount({ ok: false, reason: "too_many", retryAfterSeconds: 5 });
    expect(latest.status).toBeNull();
    expect(latest.waitSeconds).toBe(5);
  });
});
