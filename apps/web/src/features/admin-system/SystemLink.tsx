"use client";

import { Activity } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

/**
 * The System link in the top bar (202), beside the notification bell, for root: an icon button whose
 * name is "System status", marked current on `/admin/system`. The bar only renders it for someone
 * who holds `system.view`, so nobody else sees a sign that the page exists.
 */
export const SystemLink = () => {
  const t = useTranslations("adminSystem");
  const path = usePathname();
  const current = path === "/admin/system" || path.startsWith("/admin/system/");
  return (
    <Link
      href="/admin/system"
      aria-label={t("link")}
      title={t("link")}
      aria-current={current ? "page" : undefined}
      className="relative inline-flex size-9 shrink-0 items-center justify-center rounded-control border border-hairline text-fg outline-offset-2 hover:border-strong focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:size-11 aria-[current=page]:border-accent aria-[current=page]:text-accent-strong"
    >
      <Activity size={18} aria-hidden />
    </Link>
  );
};
