import { CalendarClock, Cpu, Database, HardDrive, Server } from "lucide-react";
import { useTranslations } from "next-intl";
import { Help } from "@/components/help/Help";
import { LocalTime } from "@/components/ui/LocalTime";
import { Table, Td, Th } from "@/components/ui/Table";
import type { SystemStatus } from "@/server/domains/operations/models/system-status";
import { Gauge } from "./Gauge";
import { LevelBadge, PanelCard, Row, Rows, Well } from "./PanelCard";
import { useSystemFormat } from "./useSystemFormat";

export const InstanceCard = ({ result }: { result: SystemStatus["instance"] }) => {
  const t = useTranslations("adminSystem");
  const { number, bytes, uptime } = useSystemFormat();
  return (
    <PanelCard id="instance" title={t("instance.title")} icon={Cpu} result={result}>
      {(data, levels) => (
        <>
          <Well>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-fg">{t("instance.heap")}</span>
              <span className="tabular-nums text-muted">
                {t("instance.heapValue", {
                  used: bytes(data.memory.heapUsed),
                  total: bytes(data.memory.heapTotal),
                })}
              </span>
            </div>
            <Gauge
              label={t("instance.heap")}
              percent={(data.memory.heapUsed / Math.max(1, data.memory.heapTotal)) * 100}
            />
          </Well>
          <Rows>
            <Row label={t("instance.version")}>
              <span className="font-mono">{data.version}</span>
            </Row>
            <Row label={t("instance.startedAs")}>{t(`instance.runtime.${data.runtime}`)}</Row>
            <Row label={t("instance.serviceManager")}>
              {t(`instance.manager.${data.service ?? "none"}`)}
            </Row>
            <Row label={t("instance.node")}>
              <span className="font-mono">{data.node}</span>
            </Row>
            <Row label={t("instance.copy")}>
              <span className="font-mono">
                {t("instance.copyValue", { host: data.hostName, pid: data.pid })}
              </span>
            </Row>
            <Row label={t("instance.uptime")}>{uptime(data.uptimeSeconds)}</Row>
            <Row label={t("instance.memory")}>
              {t("instance.memoryValue", {
                rss: bytes(data.memory.rss),
                used: bytes(data.memory.heapUsed),
                total: bytes(data.memory.heapTotal),
              })}
            </Row>
            <Row label={t("instance.cpu")}>
              {data.cpuPercent === null
                ? t("instance.cpuFirst")
                : t("instance.cpuValue", { percent: number(data.cpuPercent) })}
            </Row>
            <Row label={t("instance.eventLoop")} level={levels.eventLoop}>
              {data.eventLoop
                ? t("instance.eventLoopValue", {
                    p50: number(data.eventLoop.p50Ms),
                    p99: number(data.eventLoop.p99Ms),
                  })
                : t("instance.eventLoopNone")}
            </Row>
          </Rows>
        </>
      )}
    </PanelCard>
  );
};

export const HostCard = ({ result }: { result: SystemStatus["host"] }) => {
  const t = useTranslations("adminSystem");
  const { number, bytes } = useSystemFormat();
  return (
    <PanelCard id="host" title={t("host.title")} icon={Server} result={result}>
      {(data) => (
        <>
          <Well>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-fg">{t("host.physical")}</span>
              <span className="tabular-nums text-muted">
                {t("host.memoryValue", {
                  used: bytes(data.memory.total - data.memory.free),
                  total: bytes(data.memory.total),
                })}
              </span>
            </div>
            <Gauge
              label={t("host.physical")}
              percent={
                ((data.memory.total - data.memory.free) / Math.max(1, data.memory.total)) * 100
              }
            />
          </Well>
          <Rows>
            <Row label={t("host.system")}>{data.platform}</Row>
            <Row label={t("host.cpus")}>{number(data.cpus, 0)}</Row>
            <Row label={t("host.load")}>
              {data.loadAverage.map((load) => number(load, 2)).join(" · ")}
            </Row>
            <Row label={t("host.memory")}>
              {t("host.memoryValue", {
                used: bytes(data.memory.total - data.memory.free),
                total: bytes(data.memory.total),
              })}
            </Row>
            {data.container ? (
              <Row label={t("host.container")} help={<Help id="system-container" iconOnly />}>
                {t("host.containerValue", {
                  memory:
                    data.container.memoryMax === null
                      ? t("noLimit")
                      : bytes(data.container.memoryMax),
                  cpu:
                    data.container.cpuMax === null
                      ? t("noLimit")
                      : t("host.cores", { cores: data.container.cpuMax }),
                })}
              </Row>
            ) : null}
          </Rows>
        </>
      )}
    </PanelCard>
  );
};

export const DatabaseCard = ({ result }: { result: SystemStatus["database"] }) => {
  const t = useTranslations("adminSystem");
  const { number, bytes } = useSystemFormat();
  return (
    <PanelCard id="database" title={t("database.title")} icon={Database} result={result}>
      {(data, levels) => (
        <Rows>
          <Row label={t("database.server")}>{data.server}</Row>
          <Row label={t("database.latency")} level={levels.latency}>
            {t("database.latencyValue", { ms: number(data.latencyMs, 0) })}
          </Row>
          <Row label={t("database.migrations")}>
            {t("database.migrationsValue", {
              applied: data.migrations.applied,
              latest: data.migrations.latest ?? t("notReported"),
            })}
          </Row>
          <Row label={t("database.size")}>
            {data.sizeBytes === null ? t("notReported") : bytes(data.sizeBytes)}
          </Row>
        </Rows>
      )}
    </PanelCard>
  );
};

export const StorageCard = ({ result }: { result: SystemStatus["storage"] }) => {
  const t = useTranslations("adminSystem");
  const { number, bytes } = useSystemFormat();
  return (
    <PanelCard id="storage" title={t("storage.title")} icon={HardDrive} result={result}>
      {(data, levels) => (
        <>
          {data.space ? (
            <Well>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-fg">{t("storage.capacity")}</span>
                <span className="tabular-nums text-muted">
                  {t("storage.usedValue", {
                    percent: number(
                      ((data.space.total - data.space.free) / Math.max(1, data.space.total)) * 100,
                      0,
                    ),
                  })}
                </span>
              </div>
              <Gauge
                label={t("storage.capacity")}
                level={levels.space}
                percent={
                  ((data.space.total - data.space.free) / Math.max(1, data.space.total)) * 100
                }
              />
            </Well>
          ) : null}
          <Rows>
            <Row label={t("storage.kind")}>{t(`storage.${data.kind}`)}</Row>
            <Row label={t("storage.folder")}>
              <span className="min-w-0 break-all font-mono">{data.path}</span>
            </Row>
            <Row label={t("storage.writes")} level={levels.writable}>
              {data.writable ? t("storage.writable") : t("storage.notWritable")}
            </Row>
            <Row label={t("storage.space")} level={levels.space}>
              {data.space
                ? t("storage.spaceValue", {
                    free: bytes(data.space.free),
                    total: bytes(data.space.total),
                    percent: number((data.space.free / Math.max(1, data.space.total)) * 100, 0),
                  })
                : t("notReported")}
            </Row>
            <Row label={t("storage.published")}>
              {t("storage.publishedValue", {
                count: data.published.versions,
                bytes: bytes(data.published.bytes),
              })}
            </Row>
          </Rows>
        </>
      )}
    </PanelCard>
  );
};

/** A job's name in words, or as it is stored when this screen doesn't know it yet. */
const KNOWN_JOBS = ["retention_purge", "skill_scan", "update_check", "mail_outbox"] as const;
const isKnownJob = (name: string): name is (typeof KNOWN_JOBS)[number] =>
  (KNOWN_JOBS as readonly string[]).includes(name);

export const JobsCard = ({ result }: { result: SystemStatus["jobs"] }) => {
  const t = useTranslations("adminSystem");
  const { number } = useSystemFormat();
  return (
    <PanelCard id="jobs" title={t("jobs.title")} icon={CalendarClock} result={result}>
      {(data, levels) => (
        <div className="grid gap-3">
          {data.schedulerOff ? (
            <p role="status" className="text-sm text-muted">
              {t("jobs.off")}
            </p>
          ) : null}
          <Table>
            <caption className="sr-only">{t("jobs.title")}</caption>
            <thead>
              <tr>
                <Th>{t("jobs.colJob")}</Th>
                <Th>{t("jobs.colLast")}</Th>
                <Th>{t("jobs.colTook")}</Th>
                <Th>{t("jobs.colResult")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.jobs.map((job) => (
                <tr key={job.name}>
                  <Td>{isKnownJob(job.name) ? t(`jobs.name.${job.name}`) : job.name}</Td>
                  <Td>{job.lastRunAt ? <LocalTime value={job.lastRunAt} /> : t("jobs.never")}</Td>
                  <Td>
                    {job.lastResult
                      ? t("jobs.tookValue", { ms: number(job.lastResult.ms, 0) })
                      : ""}
                  </Td>
                  <Td>
                    <span className="flex flex-wrap items-center gap-2">
                      {job.running
                        ? t("jobs.running")
                        : job.lastResult
                          ? job.lastResult.status === "ok"
                            ? t("jobs.ok")
                            : t("jobs.failed")
                          : ""}
                      <LevelBadge level={levels[job.name]} />
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </PanelCard>
  );
};
