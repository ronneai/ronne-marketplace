import { describe, expect, it } from "vitest";
import {
  checkedAPassword,
  checkedPassword,
  recordPasswordCheck,
  runWithPasswordChecks,
} from "./password-checks";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("password checks", () => {
  it("records what a request checked, inside its store only", async () => {
    await runWithPasswordChecks(async () => {
      expect(checkedAPassword()).toBe(false);
      recordPasswordCheck("aa");
      await tick();
      expect(checkedAPassword()).toBe(true);
      expect(checkedPassword("aa")).toBe(true);
      expect(checkedPassword("bb")).toBe(false);
    });
    expect(checkedAPassword()).toBe(false);
  });

  it("records nothing outside a store", () => {
    recordPasswordCheck("aa");
    expect(checkedAPassword()).toBe(false);
    expect(checkedPassword("aa")).toBe(false);
  });

  it("never shares a store between two requests at once", async () => {
    const seen: boolean[] = [];
    await Promise.all([
      runWithPasswordChecks(async () => {
        recordPasswordCheck("first");
        await tick();
        seen.push(checkedPassword("second"));
      }),
      runWithPasswordChecks(async () => {
        recordPasswordCheck("second");
        await tick();
        seen.push(checkedPassword("first"));
      }),
    ]);
    expect(seen).toEqual([false, false]);
  });

  it("shares the store of the call it runs in", async () => {
    await runWithPasswordChecks(async () => {
      await runWithPasswordChecks(async () => recordPasswordCheck("inner"));
      expect(checkedPassword("inner")).toBe(true);
    });
  });
});
