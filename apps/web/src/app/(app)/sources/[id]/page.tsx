import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Notice } from "@/components/ui/Notice";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { ImportUnavailable } from "@/features/import/ImportUnavailable";
import { RefreshButton } from "@/features/sources/RefreshButton";
import { OpenRepository, ReadLine, SourceItems } from "@/features/sources/SourceItems";
import { errorText } from "@/i18n/errors";
import { pageTitle } from "@/i18n/page-title";
import { GitError } from "@/server/domains/git/exceptions/errors";
import { sourcePage } from "@/server/domains/imports/actions/sources";
import {
  ImportError,
  ImportNotAllowedError,
  ImportsOffError,
} from "@/server/domains/imports/exceptions/errors";
import type { SourceQuery } from "@/server/domains/imports/services/sources";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../../hold";

export const generateMetadata = async () => {
  const t = await getTranslations("author.sources");
  return { title: pageTitle(t("title")) };
};

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** The source, or why not: imports off, not allowed, not a source, or no look left (201). */
const load = async (headers: Headers, id: string, query: SourceQuery) => {
  try {
    return { view: await sourcePage(headers, id, query), why: null, error: null };
  } catch (error) {
    if (error instanceof ImportsOffError) return { view: null, why: "off" as const, error: null };
    if (error instanceof ImportNotAllowedError)
      return { view: null, why: "notAllowed" as const, error: null };
    // A git error a read didn't turn into a reason (as the repository changing meanwhile).
    if (error instanceof ImportError || error instanceof GitError)
      return { view: null, why: null, error: await errorText(error) };
    throw error;
  }
};

/** A source (201): what one of root's read repositories holds, to tick and import. */
const Source = async ({ params, searchParams }: { params: Params; searchParams: SearchParams }) => {
  await holdPage();
  const t = await getTranslations("author.sources");
  const { id } = await params;
  const asked = await searchParams;
  const page = Number(first(asked.page) ?? 1);
  const { view, why, error } = await load(await requestHeaders(), id, {
    type: first(asked.type) ?? null,
    state: first(asked.state) ?? null,
    q: first(asked.q) ?? null,
    page: Number.isFinite(page) ? page : 1,
  });
  return (
    <>
      <nav aria-label={t("crumb")} className="pb-2 text-sm text-muted">
        <Link
          href="/sources"
          className="inline-flex items-center gap-1 hover:text-fg hover:underline"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          {t("crumb")}
        </Link>
      </nav>
      <PageHeader
        title={view ? view.source.name : t("title")}
        titleAside={view ? <OpenRepository source={view.source} /> : undefined}
        description={
          view ? (
            <span className="font-mono text-xs">
              {t("where", {
                where: `${view.source.host}${view.source.path}`,
                branch: view.source.branch,
              })}
            </span>
          ) : undefined
        }
        actions={
          view ? (
            <RefreshButton id={view.source.id} status={<ReadLine source={view.source} />} />
          ) : undefined
        }
      />
      <Panel padding="lg">
        {view ? <SourceItems view={view} /> : null}
        {why ? <ImportUnavailable why={why} /> : null}
        {error ? <Notice kind="error" title={error} /> : null}
      </Panel>
    </>
  );
};

export default Source;
