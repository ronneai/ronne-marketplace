import { scopeRefFrom } from "@ronneai/core";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/ui/Panel";
import { allScopes } from "@/features/submissions/all-scopes";
import { NewDraftForm } from "@/features/submissions/NewDraftForm";
import { pageTitle } from "@/i18n/page-title";
import { importPage } from "@/server/domains/imports/actions/imports";
import { listMySubmissions } from "@/server/domains/submissions/actions/drafts";
import { itemNameOf } from "@/server/domains/submissions/models/submission";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../../hold";
import { loadShell } from "../../shell";

export const generateMetadata = async () => {
  const t = await getTranslations("author.newDraft");
  return { title: pageTitle(t("title")) };
};

const NewItem = async () => {
  await holdPage();
  const t = await getTranslations("author.newDraft");
  const crumbs = await getTranslations("item.breadcrumb");
  const headers = await requestHeaders();
  const [scopes, mine, { current }, imports] = await Promise.all([
    allScopes(headers),
    listMySubmissions(headers),
    loadShell(),
    importPage(headers),
  ]);
  // It starts in the current workspace (120), on its first scope.
  const initialScope = current
    ? scopes.find((option) => scopeRefFrom(option.name)?.workspace === current)?.name
    : undefined;
  return (
    <>
      <nav aria-label={crumbs("label")} className="pb-3">
        <ol className="flex items-center gap-2 text-xs text-muted">
          <li>
            <Link
              href="/submissions"
              className="inline-flex items-center gap-1 hover:text-fg hover:underline"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              {t("crumb")}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="font-semibold text-fg">
            {t("title")}
          </li>
        </ol>
      </nav>
      <PageHeader
        title={t("title")}
        description={t.rich("description", {
          code: (chunks) => (
            <code className="rounded-control bg-inline-code px-1.5 py-0.5 font-mono text-xs text-fg">
              {chunks}
            </code>
          ),
        })}
      />
      {imports.mayImport ? (
        <p className="pb-4 text-sm text-muted">
          {t.rich(imports.repositories.length > 0 ? "importOrSources" : "importInstead", {
            link: (chunks) => (
              <Link href="/import" className="text-link underline">
                {chunks}
              </Link>
            ),
            sources: (chunks) => (
              <Link href="/sources" className="text-link underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      ) : null}
      <NewDraftForm scopes={scopes} mine={mine.map(itemNameOf)} initialScope={initialScope} />
    </>
  );
};

export default NewItem;
