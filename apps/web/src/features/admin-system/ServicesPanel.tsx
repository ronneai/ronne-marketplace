import { useTranslations } from "next-intl";
import { Help } from "@/components/help/Help";
import { Badge } from "@/components/ui/Badge";
import { LocalTime } from "@/components/ui/LocalTime";
import { Panel } from "@/components/ui/Panel";
import {
  type ServiceRow,
  type SystemStatus,
  serviceKey,
} from "@/server/domains/operations/models/system-status";
import { useSystemFormat } from "./useSystemFormat";

/**
 * Services Ronne reaches (203): a small card for each service Ronne is set up to use, below the
 * vital signs and checked from Ronne itself. Words and numbers only: no address, no response, no
 * exception message ever arrives here.
 */
export const ServicesStrip = ({ result }: { result: SystemStatus["services"] }) => {
  const t = useTranslations("adminSystem");
  const { number } = useSystemFormat();

  const nameOf = (row: ServiceRow) =>
    row.kind === "oidc"
      ? t("services.name.oidc", { provider: row.id })
      : t(`services.name.${row.kind}`);

  const detailOf = (row: ServiceRow) => {
    if (row.code) return t(`services.code.${row.code}`);
    if (row.mail)
      return [
        t("services.mail.queued", { count: row.mail.queued }),
        t("services.mail.failed", { count: row.mail.failedLastHour }),
        row.mail.last
          ? t(`services.mail.last.${row.mail.last.status}`)
          : t("services.mail.noResult"),
      ].join(" · ");
    return null;
  };

  return (
    <section aria-labelledby="system-services" className="grid gap-3">
      <div className="flex items-center gap-1">
        <h2 id="system-services" className="text-base font-semibold text-fg">
          {t("services.title")}
        </h2>
        <Help id="system-services" iconOnly />
      </div>
      {!result.ok ? (
        <p role="status" className="text-sm text-muted">
          <span className="font-medium text-fg">{t("couldNotRead")}</span>
          {" · "}
          {t(`failure.${result.code}`)}
        </p>
      ) : result.data.rows.length === 0 ? (
        <p role="status" className="text-sm text-muted">
          {t("services.none")}
        </p>
      ) : (
        <ul className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8">
          {result.data.rows.map((row) => {
            const level = result.levels[serviceKey(row)];
            const detail = detailOf(row);
            return (
              <li key={serviceKey(row)} className="min-w-0">
                <Panel padding="md" className="flex h-full min-w-0 flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-xs font-medium uppercase tracking-wide text-muted [overflow-wrap:anywhere]">
                      {nameOf(row)}
                    </span>
                    <Badge
                      tone={
                        level === "error" ? "error" : level === "warning" ? "warning" : "accent"
                      }
                    >
                      {t(`services.state.${row.state}`)}
                    </Badge>
                  </div>
                  {row.latencyMs === null ? null : (
                    <p className="text-xl font-semibold tabular-nums text-fg">
                      {t("services.latencyValue", { ms: number(row.latencyMs, 0) })}
                    </p>
                  )}
                  <div className="grid gap-1 border-t border-hairline pt-2 text-xs text-muted">
                    {detail ? <span className="[overflow-wrap:anywhere]">{detail}</span> : null}
                    <span>
                      {t("services.checkedAt")} <LocalTime value={row.checkedAt} />
                    </span>
                  </div>
                </Panel>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
