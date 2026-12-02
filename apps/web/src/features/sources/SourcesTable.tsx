import Link from "next/link";
import { useTranslations } from "next-intl";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { Table, Td, Th } from "@/components/ui/Table";
import { TypeBadge } from "@/components/ui/TypeBadge";
import type { SourceSummary } from "@/server/domains/imports/services/sources";

/** What the source holds, from its stored listing: items by type, how many can come in, how many are here. */
export const Holds = ({ counts }: { counts: NonNullable<SourceSummary["counts"]> }) => {
  const t = useTranslations("author.sources");
  return (
    <div className="grid gap-1">
      <span>{t("items", { count: counts.total })}</span>
      {counts.total > 0 ? (
        <span className="flex flex-wrap gap-1">
          {Object.entries(counts.byType)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([type, count]) => (
              <span key={type} className="inline-flex items-center gap-1 text-xs text-muted">
                <TypeBadge type={type} />
                {count}
              </span>
            ))}
        </span>
      ) : null}
      <span className="text-xs text-muted">
        {t("counts", { importable: counts.importable, here: counts.imported })}
      </span>
    </div>
  );
};

/**
 * Sources (201): root's repositories with the Read use, each with its last read and what it holds;
 * nothing to show says where root adds one (root gets the link).
 */
export const SourcesTable = ({
  sources,
  root,
}: {
  sources: readonly SourceSummary[];
  root: boolean;
}) => {
  const t = useTranslations("author.sources");
  if (sources.length === 0)
    return (
      <Notice kind="info" title={t("empty")}>
        {root ? (
          <p>
            {t.rich("emptyRoot", {
              link: (chunks) => (
                <Link href="/admin/settings?tab=git" className="text-link underline">
                  {chunks}
                </Link>
              ),
            })}
          </p>
        ) : null}
      </Notice>
    );
  return (
    <Table>
      <thead>
        <tr>
          <Th>{t("columns.name")}</Th>
          <Th>{t("columns.where")}</Th>
          <Th>{t("columns.branch")}</Th>
          <Th>{t("columns.read")}</Th>
          <Th>{t("columns.holds")}</Th>
        </tr>
      </thead>
      <tbody>
        {sources.map((source) => (
          <tr key={source.id} className="align-top">
            <Td className="py-2">
              <Link href={`/sources/${source.id}`} className="font-semibold text-link underline">
                {source.name}
              </Link>
            </Td>
            <Td mono className="py-2">
              {source.host}
              {source.path}
            </Td>
            <Td mono className="py-2">
              {source.branch}
            </Td>
            <Td className="py-2">
              {source.readAt && source.commit ? (
                <span className="grid gap-0.5">
                  <LocalTime value={source.readAt} />
                  <span className="font-mono text-xs text-muted">
                    {t("commit", { commit: source.commit.slice(0, 7) })}
                  </span>
                </span>
              ) : (
                <span className="text-muted">{t("neverRead")}</span>
              )}
              {source.lastError ? (
                <span className="block text-xs text-warning-text">
                  {t("failed", { reason: t(`errors.${source.lastError}`) })}
                </span>
              ) : null}
            </Td>
            <Td className="py-2">{source.counts ? <Holds counts={source.counts} /> : null}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
};
