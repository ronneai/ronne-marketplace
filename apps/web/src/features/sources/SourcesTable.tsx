import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/Badge";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { Table, Td, Th } from "@/components/ui/Table";
import type { SourceSummary } from "@/server/domains/imports/services/sources";

/** A count's cell: right-aligned figures that line up row to row; none before the first read. */
const Count = ({ value }: { value: number | undefined }) => (
  <Td className="py-2 text-right tabular-nums">{value ?? null}</Td>
);

/**
 * External sources (201): root's repositories with the Read use, one line each: where it is, its
 * last read (and a badge when the last try failed: the source's page says why), and how many items
 * it holds, can be imported and are here. Nothing to show says where root adds one (root gets the
 * link).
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
          <Th className="text-right">{t("columns.items")}</Th>
          <Th className="text-right">{t("columns.importable")}</Th>
          <Th className="text-right">{t("columns.imported")}</Th>
        </tr>
      </thead>
      <tbody>
        {sources.map((source) => (
          <tr key={source.id} className="whitespace-nowrap">
            <Td className="py-2">
              <Link href={`/sources/${source.id}`} className="font-semibold text-link underline">
                {source.name}
              </Link>
            </Td>
            <Td mono className="py-2 text-muted">
              {source.host}
              {source.path}
            </Td>
            <Td mono className="py-2">
              {source.branch}
            </Td>
            <Td className="py-2">
              <span className="inline-flex items-center gap-2">
                {source.readAt && source.commit ? (
                  <span>
                    {t.rich("lastRead", {
                      time: () => <LocalTime value={source.readAt ?? new Date(0)} />,
                      commit: source.commit.slice(0, 7),
                    })}
                  </span>
                ) : (
                  <span className="text-muted">{t("neverRead")}</span>
                )}
                {source.lastError ? <Badge tone="warning">{t("readFailed")}</Badge> : null}
              </span>
            </Td>
            <Count value={source.counts?.total} />
            <Count value={source.counts?.importable} />
            <Count value={source.counts?.imported} />
          </tr>
        ))}
      </tbody>
    </Table>
  );
};
