import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { accountMetadata } from "@/features/account/metadata";
import { EmailSection } from "@/features/account-email/EmailSection";
import { AccountTabs } from "@/features/account-security/AccountTabs";
import { requestChoosableLocales } from "@/i18n/server";
import { emailChangeStatus } from "@/server/domains/identity/actions/email-change";
import { SIGN_IN_PATH } from "@/server/domains/identity/models/route-guard";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../../hold";

export const generateMetadata = accountMetadata("email");

/** Account › Email (197): the person changes their own address with a code sent to the new one. */
const EmailPage = async () => {
  await holdPage();
  const t = await getTranslations("account");
  const status = await emailChangeStatus(await requestHeaders());
  if (!status) redirect(SIGN_IN_PATH);
  return (
    <>
      <PageHeader title={t("header.title")} description={t("header.description")} />
      <AccountTabs current="email" language={(await requestChoosableLocales()).length > 1} />
      <Panel padding="lg">
        <EmailSection status={status} />
      </Panel>
    </>
  );
};

export default EmailPage;
