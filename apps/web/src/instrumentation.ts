import type { Instrumentation } from "next";

/**
 * At start: the refusal of BETTER_AUTH_SECRETS (105), the password list's check (196), the event-loop monitor (202), then telemetry (101), only when an OTLP
 * endpoint is set (without one this imports nothing from OpenTelemetry, and Next.js emits no
 * spans), then the scheduled jobs (102), unless RONNE_JOBS turns them off, and the outbox's
 * send-at-once (189). Before setup, the setup code (161), when the start script hasn't shown it
 * already. Once set up, the search index's first build (142) and the backfill of older
 * versions' file text (144), in the background.
 */
export const register = async () => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Refuses to start with BETTER_AUTH_SECRETS set (105), however it's started (pnpm dev too).
  const { refuseConflictingSecrets } = await import("./server/refuse-conflicts");
  refuseConflictingSecrets();
  // The password blocklist (196): a broken build without the list refuses to start, naming the
  // file, instead of letting every password through.
  const { commonPasswords } = await import("./server/domains/identity/models/password-blocklist");
  commonPasswords();
  // Admin › System's event-loop delay (202): measured from start, so the first read has samples.
  const { startEventLoopMonitor } = await import("./server/domains/operations/services/event-loop");
  startEventLoopMonitor();
  const { startTelemetryIfSet } = await import("./server/telemetry");
  await startTelemetryIfSet();
  const { sendQueuedMailAtOnce, startJobsIfOn } = await import("./server/jobs/scheduler");
  startJobsIfOn();
  // A committed notice is tried at once (189), with RONNE_JOBS off too.
  sendQueuedMailAtOnce();
  // Not awaited: a database that doesn't answer would hold the start for the state check's timeout.
  const { announceSetupCodeAtStart } = await import("./server/setup/announce-at-start");
  void announceSetupCodeAtStart().catch(() => {});
  // Not awaited either: searches use the simple search until the index is built (142).
  const { startSearchIndex } = await import("./server/domains/search/actions/search");
  void startSearchIndex().catch(() => {});
  // Older versions' file text for search (144), in the background too: contents arrive as it goes.
  const { startSearchBackfill } = await import(
    "./server/domains/search/actions/search-text-backfill"
  );
  void startSearchBackfill().catch(() => {});
};

/**
 * An unexpected error Next.js caught (feature 100): one `http.error` line, with the request's ID
 * that `proxy.ts` set and the route's pattern (never the filled-in path). Pages, server actions and
 * the proxy come here; API routes don't: `apiRoute` catches and logs their errors itself, with a
 * 500 in the API's shape, so each error is logged once.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // The logger is Node.js only; the import keeps it out of any other runtime.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logRequestError } = await import("./server/http/request-error");
  logRequestError(error, request.headers, context.routePath);
};
