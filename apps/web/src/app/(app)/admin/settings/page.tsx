import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { SearchParams } from "@/components/ui/data-table/list-query";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { TabLinks } from "@/components/ui/TabLinks";
import {
  AuthenticationTab,
  authSectionTabs,
} from "@/features/admin-settings/authentication/AuthenticationTab";
import { ProviderPage } from "@/features/admin-settings/authentication/providers/ProviderPage";
import { EmailTab } from "@/features/admin-settings/email/EmailTab";
import { PluginFeedsPanel } from "@/features/admin-settings/feeds/PluginFeedsPanel";
import { GitTab } from "@/features/admin-settings/git/GitTab";
import { ImportsTab } from "@/features/admin-settings/imports/ImportsTab";
import { LanguagesTab } from "@/features/admin-settings/languages/LanguagesTab";
import { NoticeTab } from "@/features/admin-settings/notice/NoticeTab";
import { PrivacyTab } from "@/features/admin-settings/privacy/PrivacyTab";
import { ScanTab } from "@/features/admin-settings/scan/ScanTab";
import { SearchTab } from "@/features/admin-settings/search/SearchTab";
import { SETTINGS_TABS, settingsTab } from "@/features/admin-settings/tabs";
import { UpdatesTab } from "@/features/admin-settings/updates/UpdatesTab";
import { UsageMinimumForm } from "@/features/admin-settings/usage/UsageMinimumForm";
import { UsagePolicyForm } from "@/features/admin-settings/usage/UsagePolicyForm";
import { pluginFeedStats } from "@/server/domains/feeds/actions/feeds";
import { getCurrentUser } from "@/server/domains/identity/actions/session";
import { can } from "@/server/domains/identity/models/permissions";
import { instanceSettings } from "@/server/domains/settings/actions/settings";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../../hold";
import { settingsTitle } from "../metadata";

export const generateMetadata = settingsTitle;

/**
 * Root only (`settings.manage`): anyone else gets a 404. In tabs (122), by `?tab=`: Usage (046's
 * policy and 047's minimum, the default), Plugin feeds (079's last builds) and Authentication,
 * whose identity providers each have a page (`&provider=`, 106), Email (189), Git repositories (152), Privacy (102's retention) and

 * Notice (124's message for every signed-in page), Security scan (135), Search (205), Updates (140)
 * and Languages (141).
 * Only the tab shown reads its data.
 */
const AdminSettings = async ({ searchParams }: { searchParams: Promise<SearchParams> }) => {
  await holdPage();
  const request = await requestHeaders();
  if (!can(await getCurrentUser(request), "settings.manage")) notFound();
  const query = await searchParams;
  const tab = settingsTab(query);
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const provider = tab === "authentication" ? one(query.provider) : undefined;
  const content = async () => {
    if (tab === "feeds")
      return (
        <Panel padding="lg">
          <PluginFeedsPanel rows={await pluginFeedStats(request)} />
        </Panel>
      );
    // A provider's page (106): `&provider=<id>`, or `new`.
    // Under the Providers sub-tab (192), which stays in view.
    if (tab === "authentication" && provider)
      return (
        <>
          {await authSectionTabs("providers")}
          {await ProviderPage({ id: provider, test: one(query.test), preset: one(query.preset) })}
        </>
      );
    if (tab === "authentication") return await AuthenticationTab({ section: one(query.section) });
    if (tab === "email") return await EmailTab();
    if (tab === "git") return await GitTab();
    if (tab === "imports") return await ImportsTab();
    if (tab === "privacy") return await PrivacyTab();
    if (tab === "notice") return await NoticeTab();
    if (tab === "scan") return await ScanTab();
    if (tab === "search") return await SearchTab();
    if (tab === "updates") return await UpdatesTab();
    if (tab === "languages") return await LanguagesTab();
    const settings = await instanceSettings(request);
    return (
      <>
        <Panel padding="lg">
          <UsagePolicyForm policy={settings.usagePolicy} />
        </Panel>
        <Panel padding="lg">
          <UsageMinimumForm minimum={settings.usageMinimum} />
        </Panel>
      </>
    );
  };
  const t = await getTranslations("admin.settings");
  const tabs = SETTINGS_TABS.map((entry) => ({ ...entry, label: t(`tabs.${entry.id}`) }));
  return (
    <>
      <PageHeader title={t("page.title")} description={t("page.description")} />
      <TabLinks label={t("page.tabsLabel")} tabs={tabs} current={tab} />
      <div className="grid gap-4">{await content()}</div>
    </>
  );
};

export default AdminSettings;
