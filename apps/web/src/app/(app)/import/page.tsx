import { scopeRefFrom } from "@ronneai/core";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Notice } from "@/components/ui/Notice";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { ImportFlow } from "@/features/import/ImportFlow";
import { ImportUnavailable } from "@/features/import/ImportUnavailable";
import { allScopes } from "@/features/submissions/all-scopes";
import { errorText } from "@/i18n/errors";
import { pageTitle } from "@/i18n/page-title";
import { GitError } from "@/server/domains/git/exceptions/errors";
import { importPage } from "@/server/domains/imports/actions/imports";
import { sourceHandoff } from "@/server/domains/imports/actions/sources";
import { ImportError } from "@/server/domains/imports/exceptions/errors";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../hold";
import { loadShell } from "../shell";

export const generateMetadata = async () => {
  const t = await getTranslations("author.import");
  return { title: pageTitle(t("title")) };
};

type SearchParams = Promise<{ source?: string | string[]; item?: string | string[] }>;
const list = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

/** Import… from a source (201): the items handed over, each checked again, or why not. */
const handedOver = async (headers: Headers, source: string, items: readonly string[]) => {
  try {
    return { handoff: await sourceHandoff(headers, source, items), error: null };
  } catch (error) {
    if (error instanceof ImportError || error instanceof GitError)
      return { handoff: null, error: await errorText(error) };
    throw error;
  }
};

/**
 * Import from another marketplace (154): a git repository's skills, agents, commands, rules and MCP
 * servers, as drafts. Off unless root turned imports on; only for who root's settings allow.
 */
const ImportItems = async ({ searchParams }: { searchParams: SearchParams }) => {
  await holdPage();
  const t = await getTranslations("author.import");
  const s = await getTranslations("author.sources");
  const headers = await requestHeaders();
  const params = await searchParams;
  const source = list(params.source)[0] ?? "";
  const [view, scopes, { current }] = await Promise.all([
    importPage(headers),
    allScopes(headers),
    loadShell(),
  ]);
  // From a source's page (201): only when this person may import at all.
  const from =
    source && view.enabled && view.mayImport
      ? await handedOver(headers, source, list(params.item))
      : null;
  const handoff = from?.handoff ?? null;
  const initialScope = current
    ? scopes.find((option) => scopeRefFrom(option.name)?.workspace === current)?.name
    : undefined;
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel padding="lg">
        {!view.enabled ? (
          <ImportUnavailable why="off" />
        ) : !view.mayImport ? (
          <ImportUnavailable why="notAllowed" />
        ) : (
          <div className="grid gap-4">
            {view.repositories.length > 0 ? (
              <p className="text-sm text-muted">
                {s.rich("fromImport", {
                  link: (chunks) => (
                    <Link href="/sources" className="text-link underline">
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            ) : null}
            {from?.error ? <Notice kind="error" title={from.error} /> : null}
            <ImportFlow
              scopes={scopes}
              initialScope={initialScope}
              repositories={view.repositories}
              root={view.root}
              permissionNotes={view.permissionNotes}
              {...(handoff
                ? { handoff: { name: handoff.repository.name, left: handoff.left } }
                : {})}
              {...(handoff?.preview
                ? {
                    initialLook: {
                      preview: handoff.preview,
                      asked: { source: "", repository: handoff.repository.id, ref: "", path: "" },
                    },
                    initialChosen: handoff.preview.items.map((item) => item.key),
                  }
                : {})}
            />
          </div>
        )}
      </Panel>
    </>
  );
};

export default ImportItems;
