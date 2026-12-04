"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Dialog } from "../ui/Dialog";
import { MenuList } from "./MenuList";
import { NavCount } from "./NavCount";
import type { NavGroup, NavItem, ShellUser, ShellWorkspace } from "./nav";

/** Tailwind's `lg`: from here the sidebar shows, so the menu isn't used. */
export const DESKTOP_QUERY = "(min-width: 64rem)";

const buttonClasses =
  "flex min-h-11 items-center gap-2 rounded-control border border-hairline px-3 text-sm text-fg hover:border-strong outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus";

/**
 * The header's menu on phones and tablets (066): below `lg` the header is the logo and this
 * button, which opens a side sheet with what the sidebar holds from `lg` (119): the workspace
 * switcher, + Propose item, the navigation, the account, the appearance switch and Sign out. Every row is 44px. The button shows the Reviews count, the one where someone else
 * is waiting.
 *
 * The sheet closes on a link, Esc, a tap outside, a change of page (back and forward too) and when
 * the window grows to `lg`. Without JavaScript the button is a link to `/menu`, the same list as a
 * page. Focus goes back to the button: the native dialog would do it, but
 * Safari doesn't focus a button on a click, so there it had nothing to go back to.
 */
export const MobileMenu = ({
  user,
  items,
  counts = {},
  workspaces = [],
  current = null,
  propose = false,
  closedGroups = [],
  appearance,
  signOutAction,
}: {
  user: ShellUser;
  items: NavItem[];
  /** Numbers by href, as in the sidebar. */
  counts?: Record<string, number>;
  workspaces?: ShellWorkspace[];
  current?: string | null;
  propose?: boolean;
  /** The navigation's closed groups (166). */
  closedGroups?: readonly NavGroup[];
  /** The theme switch: a server component, so the shell renders it and passes it in. */
  appearance: ReactNode;
  signOutAction?: () => Promise<void>;
}) => {
  const t = useTranslations("shell.menu");
  const [open, setOpen] = useState(false);
  const path = usePathname() ?? "/";
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const close = () => setOpen(false);
  // Until the script runs, Menu is a link to /menu; then it's a button that opens the sheet.
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);

  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus();
    wasOpen.current = open;
  }, [open]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on every change of page.
  useEffect(() => setOpen(false), [path]);

  useEffect(() => {
    const desktop = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener("change", onChange);
    return () => desktop.removeEventListener("change", onChange);
  }, []);

  const waiting = counts["/reviews"];
  const label = (
    <>
      <Menu size={18} aria-hidden />
      {/* Under 360px the word is for screen readers only: root's top bar also holds System (202). */}
      <span className="max-[359px]:sr-only">{t("title")}</span>
      {waiting ? <NavCount count={waiting} /> : null}
    </>
  );
  return (
    <>
      {enhanced ? (
        <button
          ref={button}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className={buttonClasses}
        >
          {label}
        </button>
      ) : (
        <Link href="/menu" className={buttonClasses}>
          {label}
        </Link>
      )}
      <Dialog open={open} onClose={close} title={t("title")} size="side" closeOnBackdrop>
        <MenuList
          user={user}
          items={items}
          counts={counts}
          workspaces={workspaces}
          current={current}
          propose={propose}
          closedGroups={closedGroups}
          appearance={appearance}
          signOutAction={signOutAction}
          onNavigate={close}
        />
      </Dialog>
    </>
  );
};
