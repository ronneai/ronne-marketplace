import { exportStatus } from "../../../../telemetry/failures";
import type { Probe, ProbeSource } from "./probe";

/**
 * The OpenTelemetry collector (203): no request of its own, only whether the last export
 * succeeded, or none has been due yet. Listed only once telemetry has started. A failed export is
 * reported as `refused`: the collector didn't take it.
 */
export const collector = (read: typeof exportStatus = exportStatus): ProbeSource => ({
  kind: "collector",
  configured: (config) => {
    if (!config.collector) return [];
    const probe: Probe = {
      kind: "collector",
      id: "collector",
      run: async () => {
        const { last } = read();
        return last && !last.ok ? { ok: false, code: "refused" } : { ok: true, latencyMs: 0 };
      },
    };
    return [probe];
  },
});
