"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import type { SystemStatus } from "@/server/domains/operations/models/system-status";
import { readSystemStatus } from "./actions";
import type { SystemRead } from "./types";

/** While the tab is visible, the page reads again this often (202). */
export const REFRESH_EVERY_MS = 30_000;

/**
 * The System page's data (202): what the server rendered, then what Refresh and the slow refresh
 * read. Reading too often keeps the last status and says how long to wait; a read that fails keeps
 * it too. The slow refresh stops while the tab is hidden, and the page reads again at once when the
 * tab is shown again (as the notification bell's count does, 139).
 */
export const useSystemStatus = (initial: SystemRead) => {
  const [status, setStatus] = useState<SystemStatus | null>(initial.ok ? initial.status : null);
  const [waitSeconds, setWaitSeconds] = useState<number | null>(
    initial.ok ? null : initial.retryAfterSeconds,
  );
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  const refresh = useCallback(() => {
    startTransition(async () => {
      try {
        const read = await readSystemStatus();
        setFailed(false);
        if (read.ok) {
          setStatus(read.status);
          setWaitSeconds(null);
        } else setWaitSeconds(read.retryAfterSeconds);
      } catch {
        setFailed(true);
      }
    });
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, REFRESH_EVERY_MS);
    const shown = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", shown);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [refresh]);

  return { status, waitSeconds, failed, pending, refresh };
};
