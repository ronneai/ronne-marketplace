import { useTranslations } from "next-intl";
import { TabLinks } from "@/components/ui/TabLinks";

/**
 * The Account pages (006, 105, 129, 162, 192, 197): Password, Email, Two-factor sign-in, Sign-in
 * methods, Access tokens and Language, each with its own address.
 */
export const ACCOUNT_TABS = [
  { id: "password", href: "/account/password" },
  { id: "email", href: "/account/email" },
  { id: "security", href: "/account/security" },
  { id: "methods", href: "/account/sign-in-methods" },
  { id: "tokens", href: "/account/tokens" },
  { id: "language", href: "/account/language" },
] as const;

export const AccountTabs = ({
  current,
  language = true,
}: {
  current: (typeof ACCOUNT_TABS)[number]["id"];
  /** Whether the Language tab shows: not while root has turned choosing off (141). */
  language?: boolean;
}) => {
  const t = useTranslations("account.tabs");
  return (
    <TabLinks
      label={t("label")}
      tabs={ACCOUNT_TABS.filter((tab) => language || tab.id !== "language").map((tab) => ({
        ...tab,
        label: t(tab.id),
      }))}
      current={current}
    />
  );
};
