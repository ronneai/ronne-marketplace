export type ByteUnit = "B" | "KB" | "MB" | "GB" | "TB";

const UNITS: readonly ByteUnit[] = ["B", "KB", "MB", "GB", "TB"];

/** A byte count in the largest unit it fills at least once (1024 to the step): 1536 is 1.5 KB. */
export const bytesIn = (bytes: number): { value: number; unit: ByteUnit } => {
  let value = Math.max(0, bytes);
  let step = 0;
  while (value >= 1024 && step < UNITS.length - 1) {
    value /= 1024;
    step += 1;
  }
  return { value, unit: UNITS[step] as ByteUnit };
};

export type UptimeParts =
  | { unit: "days"; days: number; hours: number }
  | { unit: "hours"; hours: number; minutes: number }
  | { unit: "minutes"; minutes: number; seconds: number }
  | { unit: "seconds"; seconds: number };

/** A duration as its two largest units: "2d 3h", "4h 5min", "7min 8s", "9s". */
export const uptimeParts = (totalSeconds: number): UptimeParts => {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return { unit: "days", days, hours };
  if (hours > 0) return { unit: "hours", hours, minutes };
  if (minutes > 0) return { unit: "minutes", minutes, seconds: seconds % 60 };
  return { unit: "seconds", seconds };
};
