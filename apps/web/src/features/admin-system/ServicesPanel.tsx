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
  const { number, bytes } = useSystemFormat();

  const nameOf = (row: ServiceRow) =>
    row.kind === "oidc"
      ? t("services.name.oidc", { provider: row.id })
      : row.kind === "search"
        ? t("services.name.search", { engine: row.id })
        : t(`services.name.${row.kind}`);

  /** The search index's state (205): a build, or its items, size and last update. */
  const indexOf = (index: NonNullable<ServiceRow["search"]>) => (
    <>
      {index.building ? <span className="block">{t("services.search.building")}</span> : null}
      <span className="block">
        {[
          index.documents === null
            ? t("services.search.noCount")
            : t("services.search.items", { count: index.documents }),
          index.bytes === null
            ? null
            : index.answering === "builtin"
              ? t("services.search.textIndexed", { size: bytes(index.bytes) })
              : t("services.search.size", { size: bytes(index.bytes) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <span className="block">
        {index.updatedAt
          ? t.rich("services.search.updated", {
              date: () => <LocalTime value={index.updatedAt ?? ""} />,
            })
          : t("services.search.notBuilt")}
      </span>
    </>
  );

  const detailOf = (row: ServiceRow) => {
    if (row.search)
      return (
        <>
          {row.code ? <span className="block">{t(`services.code.${row.code}`)}</span> : null}
          {indexOf(row.search)}
        </>
      );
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
                  <div className="grid gap-1">
                    <span className="min-w-0 text-xs font-medium uppercase tracking-wide text-muted [overflow-wrap:anywhere]">
                      {nameOf(row)}
                    </span>
                    {detail ? (
                      <p className="text-xs text-muted [overflow-wrap:anywhere]">{detail}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {row.latencyMs === null ? null : (
                      <p className="text-xl font-semibold tabular-nums text-fg">
                        {t("services.latencyValue", { ms: number(row.latencyMs, 0) })}
                      </p>
                    )}
                    <Badge
                      className="ml-auto"
                      tone={
                        level === "error" ? "error" : level === "warning" ? "warning" : "accent"
                      }
                    >
                      {t(`services.state.${row.state}`)}
                    </Badge>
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
