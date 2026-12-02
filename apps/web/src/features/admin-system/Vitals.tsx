import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Panel } from "@/components/ui/Panel";
import type { SystemStatus } from "@/server/domains/operations/models/system-status";
import { Gauge } from "./Gauge";
import { LevelBadge } from "./PanelCard";
import { useSystemFormat } from "./useSystemFormat";

const Vital = ({
  label,
  badge,
  children,
}: {
  label: string;
  badge?: ReactNode;
  children: ReactNode;
}) => (
  <Panel padding="md" className="flex min-w-0 flex-col justify-between gap-3">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
      {badge}
    </div>
    {children}
  </Panel>
);

const Big = ({ value, unit }: { value: string; unit?: string }) => (
  <p className="flex flex-wrap items-baseline gap-x-1.5">
    <span className="text-2xl font-semibold tabular-nums text-fg">{value}</span>
    {unit ? <span className="text-sm text-muted">{unit}</span> : null}
  </p>
);

/**
 * The four figures to look at first (202), from the panels below: host memory, load, latency and
 * storage. A figure whose panel couldn't be read isn't shown here; the panel says why.
 */
export const Vitals = ({ status }: { status: SystemStatus }) => {
  const t = useTranslations("adminSystem");
  const { number, bytes } = useSystemFormat();
  const { host, instance, database, storage } = status;
  return (
    <section
      aria-label={t("kpi.vitals")}
      className="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {host.ok ? (
        <>
          <Vital label={t("kpi.memory")}>
            <Big
              value={bytes(host.data.memory.total - host.data.memory.free)}
              unit={t("host.memoryOf", { total: bytes(host.data.memory.total) })}
            />
            <div className="grid gap-1">
              <Gauge
                label={t("kpi.memory")}
                percent={
                  ((host.data.memory.total - host.data.memory.free) /
                    Math.max(1, host.data.memory.total)) *
                  100
                }
              />
              <span className="text-xs tabular-nums text-muted">
                {t("kpi.memoryFree", { free: bytes(host.data.memory.free) })}
              </span>
            </div>
          </Vital>
          <Vital label={t("kpi.load", { cpus: host.data.cpus })}>
            <Big value={number(host.data.loadAverage[0] ?? 0, 2)} unit={t("kpi.loadAvg")} />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2 text-xs tabular-nums text-muted">
              <span>{t("kpi.load5", { value: number(host.data.loadAverage[1] ?? 0, 2) })}</span>
              <span>{t("kpi.load15", { value: number(host.data.loadAverage[2] ?? 0, 2) })}</span>
              <span>
                {t("kpi.loadRatio", {
                  ratio: number((host.data.loadAverage[0] ?? 0) / Math.max(1, host.data.cpus), 2),
                })}
              </span>
            </div>
          </Vital>
        </>
      ) : null}
      {instance.ok || database.ok ? (
        <Vital
          label={t("kpi.latency")}
          badge={
            <LevelBadge
              level={
                instance.ok
                  ? instance.levels.eventLoop
                  : database.ok
                    ? database.levels.latency
                    : undefined
              }
            />
          }
        >
          <Big
            value={
              instance.ok && instance.data.eventLoop ? number(instance.data.eventLoop.p50Ms) : "–"
            }
            unit={`ms ${t("kpi.loopMedian")}`}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2 text-xs tabular-nums text-muted">
            <span>
              {instance.ok && instance.data.eventLoop
                ? t("kpi.loopP99", { ms: number(instance.data.eventLoop.p99Ms) })
                : t("instance.eventLoopNone")}
            </span>
            {database.ok ? (
              <span>{t("kpi.dbMs", { ms: number(database.data.latencyMs, 0) })}</span>
            ) : null}
          </div>
        </Vital>
      ) : null}
      {storage.ok ? (
        <Vital
          label={t("kpi.storage")}
          badge={
            <LevelBadge
              level={
                storage.levels.writable === "ok" ? storage.levels.space : storage.levels.writable
              }
            />
          }
        >
          {storage.data.space ? (
            <>
              <Big value={bytes(storage.data.space.free)} unit={t("kpi.free")} />
              <div className="grid gap-1">
                <Gauge
                  label={t("kpi.storage")}
                  level={storage.levels.space}
                  percent={
                    ((storage.data.space.total - storage.data.space.free) /
                      Math.max(1, storage.data.space.total)) *
                    100
                  }
                />
                <span className="text-xs tabular-nums text-muted">
                  {t("kpi.storageUsed", {
                    used: bytes(storage.data.space.total - storage.data.space.free),
                    total: bytes(storage.data.space.total),
                  })}
                </span>
              </div>
            </>
          ) : (
            <Big value={storage.data.writable ? t("storage.writable") : t("storage.notWritable")} />
          )}
        </Vital>
      ) : null}
    </section>
  );
};
