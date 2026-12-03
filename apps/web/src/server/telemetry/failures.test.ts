import { expect, it, vi } from "vitest";
import { exportFailures, watched } from "./failures";

it("writes export_failed at most once a minute", () => {
  const lines: string[] = [];
  let now = 0;
  const failed = exportFailures(
    (signal) => lines.push(signal),
    () => now,
  );
  failed("traces");
  now = 30_000;
  failed("metrics");
  now = 60_000;
  failed("metrics");
  expect(lines).toEqual(["traces", "metrics"]);
});

it("reports failed exports and passes every result on", () => {
  const reported: string[] = [];
  const results: number[] = [];
  let code = 1;
  const exporter = watched(
    { export: (_items: number[], done: (result: { code: number }) => void) => done({ code }) },
    "traces",
    (signal) => reported.push(signal),
  );
  exporter.export([1], (result) => results.push(result.code));
  code = 0;
  exporter.export([2], (result) => results.push(result.code));
  expect(reported).toEqual(["traces"]);
  expect(results).toEqual([1, 0]);
});

it("keeps the last export's result for the System page (203)", async () => {
  const { exportStatus, markTelemetryStarted } = await import("./failures");
  expect(exportStatus().started).toBe(false);
  markTelemetryStarted();
  let code = 1;
  const exporter = watched(
    { export: (_items: number[], done: (result: { code: number }) => void) => done({ code }) },
    "metrics",
    () => {},
  );
  exporter.export([1], () => {});
  expect(exportStatus()).toMatchObject({ started: true, last: { ok: false } });
  code = 0;
  exporter.export([2], () => {});
  expect(exportStatus().last?.ok).toBe(true);
  // Reset so no other test sees a started telemetry.
  (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("ronne.telemetry.exports")] =
    undefined;
});

it("shares its state between two loads of the module (203)", async () => {
  vi.resetModules();
  const first = await import("./failures");
  vi.resetModules();
  const second = await import("./failures");
  expect(second).not.toBe(first);
  first.markTelemetryStarted();
  expect(second.exportStatus().started).toBe(true);
  (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("ronne.telemetry.exports")] =
    undefined;
});
