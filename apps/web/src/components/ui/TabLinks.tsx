import Link from "next/link";
import { ViewTransition } from "react";
import { cn } from "./cn";
import { ScrollStrip } from "./ScrollStrip";
import { stripTab } from "./scroll-strip";

/**
 * Tabs that are links (feature 122): each has its own address, so the back button, a bookmark and
 * the Documentation can point at one. The current tab has `aria-current="page"`; the row is a
 * `ScrollStrip` (066), so it scrolls sideways on a phone instead of squeezing the labels. The
 * workspace page and Admin › Settings use it; `Tabs` is for tabs that only switch what's shown.
 * `pills` draws them as a segmented control in a track (the look of `Tabs`), for tabs one level
 * below a page's own (192: Authentication's sub-tabs), so the two rows never look alike.
 */
export const TabLinks = ({
  label,
  tabs,
  current,
  className,
  variant = "underline",
}: {
  /** The nav's accessible name. */
  label: string;
  tabs: readonly { id: string; label: string; href: string }[];
  /** The `id` of the tab being shown. */
  current: string;
  className?: string;
  /** `underline`, a page's own tabs; `pills`, a segmented control for tabs one level below. */
  variant?: "underline" | "pills";
}) => {
  const pills = variant === "pills";
  return (
    <ScrollStrip
      label={label}
      className={cn(
        pills
          ? "mb-4 max-w-full justify-self-start gap-1 rounded-control border border-hairline bg-canvas p-1"
          : "mb-4 gap-1 border-b border-hairline",
        className,
      )}
    >
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.id === current ? "page" : undefined}
          data-variant={variant}
          className={
            pills
              ? `${stripTab} relative h-8 justify-center rounded-control px-3 text-sm font-semibold text-muted transition-colors hover:text-fg aria-[current=page]:text-fg outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none`
              : `${stripTab} -mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted hover:text-fg aria-[current=page]:border-accent aria-[current=page]:text-fg outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus`
          }
        >
          {pills && tab.id === current ? (
            // The current pill's highlight, named: on a navigation to another tab the browser slides
            // it to the new one (React's <ViewTransition>, the View Transitions API); without it,
            // or with reduced motion, it simply moves (globals.css).
            <ViewTransition name={`${label}-tab-pill`.replace(/\W+/g, "-")}>
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-control border border-hairline bg-surface"
              />
            </ViewTransition>
          ) : null}
          {pills ? <span className="relative">{tab.label}</span> : tab.label}
        </Link>
      ))}
    </ScrollStrip>
  );
};
