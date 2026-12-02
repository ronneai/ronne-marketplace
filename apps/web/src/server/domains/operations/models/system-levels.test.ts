import { describe, expect, it } from "vitest";
import { eventLoopLevel, jobLevel, latencyLevel, spaceLevel, writableLevel } from "./system-levels";

describe("the System page's levels (202)", () => {
  it("warns under 10% free and fails under 2%, on the share of the disk", () => {
    expect(spaceLevel({ free: 10, total: 100 })).toBe("ok");
    expect(spaceLevel({ free: 9, total: 100 })).toBe("warning");
    expect(spaceLevel({ free: 2, total: 100 })).toBe("warning");
    expect(spaceLevel({ free: 1, total: 100 })).toBe("error");
    expect(spaceLevel({ free: 0, total: 100 })).toBe("error");
  });

  it("has no level for space that isn't reported, or a disk of no size", () => {
    expect(spaceLevel(null)).toBe("ok");
    expect(spaceLevel({ free: 0, total: 0 })).toBe("ok");
  });

  it("fails storage that isn't writable", () => {
    expect(writableLevel(true)).toBe("ok");
    expect(writableLevel(false)).toBe("error");
  });

  it("warns above 200 ms of event-loop delay at p99, and above 500 ms of database latency", () => {
    expect(eventLoopLevel(null)).toBe("ok");
    expect(eventLoopLevel({ p99Ms: 200 })).toBe("ok");
    expect(eventLoopLevel({ p99Ms: 201 })).toBe("warning");
    expect(latencyLevel(500)).toBe("ok");
    expect(latencyLevel(501)).toBe("warning");
  });

  it("fails a job whose last result failed, and no other", () => {
    const at = "2026-12-02T10:00:00.000Z";
    expect(jobLevel({ lastResult: null })).toBe("ok");
    expect(jobLevel({ lastResult: { at, ms: 1, status: "ok", counts: {} } })).toBe("ok");
    expect(jobLevel({ lastResult: { at, ms: 1, status: "failed", error: "Error" } })).toBe("error");
  });
});
