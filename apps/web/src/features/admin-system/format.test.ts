import { describe, expect, it } from "vitest";
import { bytesIn, uptimeParts } from "./format";

describe("the System page's figures (202)", () => {
  it("puts a byte count in the largest unit it fills", () => {
    expect(bytesIn(0)).toEqual({ value: 0, unit: "B" });
    expect(bytesIn(1023)).toEqual({ value: 1023, unit: "B" });
    expect(bytesIn(1024)).toEqual({ value: 1, unit: "KB" });
    expect(bytesIn(1536)).toEqual({ value: 1.5, unit: "KB" });
    expect(bytesIn(5 * 1024 ** 3)).toEqual({ value: 5, unit: "GB" });
    expect(bytesIn(3 * 1024 ** 5)).toEqual({ value: 3072, unit: "TB" });
    expect(bytesIn(-5)).toEqual({ value: 0, unit: "B" });
  });

  it("gives a duration as its two largest units", () => {
    expect(uptimeParts(9)).toEqual({ unit: "seconds", seconds: 9 });
    expect(uptimeParts(7 * 60 + 8)).toEqual({ unit: "minutes", minutes: 7, seconds: 8 });
    expect(uptimeParts(4 * 3600 + 5 * 60 + 59)).toEqual({ unit: "hours", hours: 4, minutes: 5 });
    expect(uptimeParts(2 * 86_400 + 3 * 3600 + 1)).toEqual({ unit: "days", days: 2, hours: 3 });
    expect(uptimeParts(-1)).toEqual({ unit: "seconds", seconds: 0 });
  });
});
