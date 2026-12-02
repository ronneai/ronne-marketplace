import { cn } from "@/components/ui/cn";
import type { Level } from "@/server/domains/operations/models/system-status";

/**
 * A horizontal bar for a share of a whole (202): teal while fine, amber or red by its level, with
 * the figure beside it in words, so the colour is never the only sign. `label` names it for
 * assistive technology, with the percentage after it.
 */
export const Gauge = ({
  percent,
  level,
  label,
}: {
  percent: number;
  level?: Level;
  label: string;
}) => {
  const value = Math.min(100, Math.max(0, percent));
  const fill =
    level === "error" ? "bg-error" : level === "warning" ? "bg-warning" : "bg-accent-strong";
  return (
    <div
      role="img"
      aria-label={`${label}: ${Math.round(value)}%`}
      className="h-2 w-full overflow-hidden rounded-full bg-tint"
    >
      <div className={cn("h-full rounded-full", fill)} style={{ width: `${value}%` }} />
    </div>
  );
};
