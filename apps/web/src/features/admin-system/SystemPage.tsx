"use client";

import { useTranslations } from "next-intl";
import { Help } from "@/components/help/Help";
import { Button } from "@/components/ui/Button";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { PageHeader } from "@/components/ui/Panel";
import { useSystemStatus } from "./hooks";
import { DatabaseCard, HostCard, InstanceCard, JobsCard, StorageCard } from "./panels";
import { ServicesCard } from "./ServicesPanel";
import type { SystemRead } from "./types";
import { Vitals } from "./Vitals";

/**
 * Admin › System (202): the instance's status, read now. Root only (the page checks). Refresh reads
 * again, and so does a slow refresh while the tab is visible; each panel shows its own figures or its
 * own reason it couldn't be read.
 */
export const SystemPage = ({ initial }: { initial: SystemRead }) => {
  const t = useTranslations("adminSystem");
  const { status, waitSeconds, failed, pending, refresh } = useSystemStatus(initial);
  return (
    <>
      <PageHeader
        title={t("title")}
        titleAside={<Help id="system-page" iconOnly />}
        description={t("intro")}
        actions={
          <>
            {status ? (
              <span className="text-sm text-muted">
                {t("readLabel")} <LocalTime value={status.at} precision="second" />
              </span>
            ) : null}
            <Button variant="secondary" onClick={refresh} disabled={pending}>
              {pending ? t("refreshing") : t("refresh")}
            </Button>
          </>
        }
      />
      <div className="grid gap-4">
        {waitSeconds !== null ? (
          <Notice kind="warn">{t("tooMany", { seconds: waitSeconds })}</Notice>
        ) : null}
        {failed ? <Notice kind="warn">{t("readFailed")}</Notice> : null}
        {status ? <Vitals status={status} /> : null}
        {status ? (
          <div className="grid items-stretch gap-4 lg:grid-cols-2">
            <InstanceCard result={status.instance} />
            <HostCard result={status.host} />
            <DatabaseCard result={status.database} />
            <StorageCard result={status.storage} />
            <div className="lg:col-span-2">
              <ServicesCard result={status.services} />
            </div>
            <div className="lg:col-span-2">
              <JobsCard result={status.jobs} />
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
};
