import { Network } from "lucide-react";
import { useTranslations } from "next-intl";
import { Help } from "@/components/help/Help";
import { Badge } from "@/components/ui/Badge";
import { LocalTime } from "@/components/ui/LocalTime";
import { Table, Td, Th } from "@/components/ui/Table";
import {
  type ServiceRow,
  type SystemStatus,
  serviceKey,
} from "@/server/domains/operations/models/system-status";
import { PanelCard } from "./PanelCard";
import { useSystemFormat } from "./useSystemFormat";

/**
 * Services Ronne reaches (203): one row per service Ronne is set up to use, checked from Ronne
 * itself. Words and numbers only: no address, no response, no exception message ever arrives here.
 */
export const ServicesCard = ({ result }: { result: SystemStatus["services"] }) => {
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
    return "";
  };

  return (
    <PanelCard
      id="services"
      title={t("services.title")}
      icon={Network}
      result={result}
      titleAside={<Help id="system-services" iconOnly />}
    >
      {(data, levels) =>
        data.rows.length === 0 ? (
          <p role="status" className="text-sm text-muted">
            {t("services.none")}
          </p>
        ) : (
          <Table>
            <caption className="sr-only">{t("services.title")}</caption>
            <thead>
              <tr>
                <Th>{t("services.colService")}</Th>
                <Th>{t("services.colState")}</Th>
                <Th>{t("services.colLatency")}</Th>
                <Th>{t("services.colChecked")}</Th>
                <Th>{t("services.colDetail")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => {
                const level = levels[serviceKey(row)];
                return (
                  <tr key={serviceKey(row)}>
                    <Td>{nameOf(row)}</Td>
                    <Td>
                      <Badge
                        tone={
                          level === "error" ? "error" : level === "warning" ? "warning" : "accent"
                        }
                      >
                        {t(`services.state.${row.state}`)}
                      </Badge>
                    </Td>
                    <Td className="tabular-nums">
                      {row.latencyMs === null
                        ? ""
                        : t("services.latencyValue", { ms: number(row.latencyMs, 0) })}
                    </Td>
                    <Td>
                      <LocalTime value={row.checkedAt} />
                    </Td>
                    <Td className="[overflow-wrap:anywhere]">{detailOf(row)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )
      }
    </PanelCard>
  );
};
