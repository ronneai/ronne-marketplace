import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { toSystemRead } from "@/features/admin-system/read";
import { SystemPage } from "@/features/admin-system/SystemPage";
import { pageTitle } from "@/i18n/page-title";
import { getCurrentUser } from "@/server/domains/identity/actions/session";
import { can } from "@/server/domains/identity/models/permissions";
import { systemStatus } from "@/server/domains/operations/actions/system";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../../hold";

export const generateMetadata = async () => {
  const t = await getTranslations("adminSystem");
  return { title: pageTitle(t("title")) };
};

/**
 * Admin › System (202). Root only (`system.view`): anyone else gets a 404, as the rest of Admin, so
 * the page's existence isn't confirmed. The first read is made here; Refresh and the slow refresh
 * read again through the page's server action.
 */
const SystemStatusPage = async () => {
  await holdPage();
  const request = await requestHeaders();
  const me = await getCurrentUser(request);
  if (!me || !can(me, "system.view")) notFound();
  return <SystemPage initial={await toSystemRead(() => systemStatus(request))} />;
};

export default SystemStatusPage;
