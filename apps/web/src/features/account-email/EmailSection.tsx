import Link from "next/link";
import { useTranslations } from "next-intl";
import { Help } from "@/components/help/Help";
import { Notice } from "@/components/ui/Notice";
import { SIGN_IN_METHODS_PATH } from "@/server/domains/identity/actions/sso-link";
import type { EmailChangeStatus } from "@/server/domains/identity/services/email-change";
import { CodeStep } from "./CodeStep";
import { RequestForm } from "./RequestForm";

/**
 * Account › Email (197): the address, then what stands in the way of changing it (a provider that
 * owns it, email that isn't working, no password), or the form, or the code step of an open change.
 */
export const EmailSection = ({ status }: { status: EmailChangeStatus }) => {
  const t = useTranslations("account.email");
  return (
    <section aria-labelledby="email-title" className="grid gap-4">
      <div className="grid gap-1">
        <div className="flex items-center gap-2">
          <h2 id="email-title" className="text-base font-semibold text-fg">
            {t("title")}
          </h2>
          <Help id="change-email" />
        </div>
        <p className="text-sm text-muted">{t("intro")}</p>
      </div>
      <dl className="grid gap-1">
        <dt className="text-sm text-muted">{t("current")}</dt>
        <dd className="font-mono text-sm text-fg">{status.email}</dd>
      </dl>
      <Body status={status} />
    </section>
  );
};

const Body = ({ status }: { status: EmailChangeStatus }) => {
  const t = useTranslations("account.email");
  if (status.owner)
    return (
      <Notice kind="info" title={t("owner.title", { provider: status.owner.provider })}>
        {t("owner.body", { provider: status.owner.provider })}
      </Notice>
    );
  if (!status.mailWorking)
    return (
      <Notice kind="info" title={t("noEmail.title")}>
        {t("noEmail.body")}
      </Notice>
    );
  if (!status.hasPassword)
    return (
      <Notice kind="info" title={t("noPassword.title")}>
        <p>{t("noPassword.body")}</p>
        <p className="mt-2">
          <Link
            href={SIGN_IN_METHODS_PATH}
            className="text-link underline-offset-2 hover:underline"
          >
            {t("noPassword.link")}
          </Link>
        </p>
      </Notice>
    );
  if (status.open)
    return <CodeStep email={status.open.newEmail} expiresAt={status.open.expiresAt} />;
  return <RequestForm twoFactor={status.twoFactor} />;
};
