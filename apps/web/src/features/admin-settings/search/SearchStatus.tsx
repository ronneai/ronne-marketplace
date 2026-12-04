"use client";

import { useTranslations } from "next-intl";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { useSystemFormat } from "@/features/admin-system/useSystemFormat";
import type { SearchEngineStatus } from "@/server/domains/search/services/shared-search";
import { engineKey, failureKey } from "./failures";

/** How long after a failure the tab still warns about it. */
const RECENT_MS = 60 * 60_000;

/**
 * The Search tab's Status (205): the engine answering now, a build and its progress, the revision
 * and item count, the last change, and the last error by kind and time, never a response. A
 * warning while an external engine is chosen and failed in the last hour: searches fell back.
 */
export const SearchStatus = ({ status, now }: { status: SearchEngineStatus; now: number }) => {
  const t = useTranslations("admin.settings.search");
  const { bytes } = useSystemFormat();
  const engine = (name: string) => t(`engines.${engineKey(name)}`);
  const error = status.lastError;
  const recent = error !== null && now - Date.parse(error.at) < RECENT_MS;
  const reason = error ? t(`failures.${failureKey(error.kind)}`) : "";
  return (
    <div className="grid gap-3">
      <h2 className="text-base font-semibold text-fg">{t("status.title")}</h2>
      <p className="text-sm text-fg">
        {t("status.answering", { engine: engine(status.answering) })}
      </p>
      {status.building ? (
        <Notice kind="info" title={t("status.building", { engine: engine(status.chosen) })}>
          {status.progress !== null ? (
            <p className="mt-1">{t("status.progress", { count: status.progress })}</p>
          ) : null}
        </Notice>
      ) : null}
      {status.chosen !== "builtin" && recent && error ? (
        <Notice
          kind={status.building ? "error" : "warn"}
          title={status.building ? t("status.buildFailed") : t("status.fellBack")}
        >
          <p className="mt-1">
            {t.rich("status.lastError", {
              reason,
              date: () => <LocalTime value={error.at} />,
            })}
          </p>
          {!status.building ? (
            <p className="mt-1">
              {status.builtinFallback ? t("status.fallbackBuiltin") : t("status.fallbackLike")}
            </p>
          ) : null}
        </Notice>
      ) : null}
      <dl className="grid gap-1 text-sm sm:grid-cols-[max-content_1fr] sm:gap-x-6">
        <dt className="text-muted">{t("status.items")}</dt>
        <dd className="text-fg">
          {status.documents === null
            ? t("status.noCount")
            : t("status.count", { count: status.documents })}
        </dd>
        <dt className="text-muted">
          {status.answering === "builtin" ? t("status.textIndexed") : t("status.size")}
        </dt>
        <dd className="text-fg">
          {status.bytes === null ? t("status.noSize") : bytes(status.bytes)}
        </dd>
        <dt className="text-muted">{t("status.revision")}</dt>
        <dd className="font-mono text-fg">{status.revision ?? "—"}</dd>
        <dt className="text-muted">{t("status.updated")}</dt>
        <dd className="text-fg">
          {status.updatedAt ? <LocalTime value={status.updatedAt} /> : t("status.notBuilt")}
        </dd>
        <dt className="text-muted">{t("status.lastErrorLabel")}</dt>
        <dd className="text-fg">
          {error
            ? t.rich("status.lastError", { reason, date: () => <LocalTime value={error.at} /> })
            : t("status.none")}
        </dd>
      </dl>
    </div>
  );
};
