import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { accountMetadata } from "@/features/account/metadata";
import { SignInMethodsSection } from "@/features/account/SignInMethodsSection";
import { AccountTabs } from "@/features/account-security/AccountTabs";
import { requestChoosableLocales } from "@/i18n/server";
import { signInMethods } from "@/server/domains/identity/actions/sign-in-methods";
import { SIGN_IN_PATH } from "@/server/domains/identity/models/route-guard";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../../hold";

export const generateMetadata = accountMetadata("methods");

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/**
 * Account › Sign-in methods (192): the password and each linked provider, Link for the providers
 * on, and Unlink while another way in remains. The (app) layout already requires a signed-in user.
 */
const SignInMethodsPage = async ({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) => {
  await holdPage();
  const t = await getTranslations("account");
  const methods = await signInMethods(await requestHeaders());
  if (!methods) redirect(SIGN_IN_PATH);
  const params = await searchParams;
  return (
    <>
      <PageHeader title={t("header.title")} description={t("header.description")} />
      <AccountTabs current="methods" language={(await requestChoosableLocales()).length > 1} />
      <Panel padding="lg">
        <SignInMethodsSection
          methods={methods}
          outcome={{
            linked: one(params.linked) ?? null,
            unlinked: one(params.unlinked) ?? null,
            error: one(params.error) ?? null,
            provider: one(params.provider) ?? null,
            passwordSet: one(params.passwordSet) === "1",
          }}
        />
      </Panel>
    </>
  );
};

export default SignInMethodsPage;
