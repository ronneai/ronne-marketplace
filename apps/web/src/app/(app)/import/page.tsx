import { scopeRefFrom } from "@ronneai/core";
import { getTranslations } from "next-intl/server";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { ImportFlow } from "@/features/import/ImportFlow";
import { ImportUnavailable } from "@/features/import/ImportUnavailable";
import { allScopes } from "@/features/submissions/all-scopes";
import { pageTitle } from "@/i18n/page-title";
import { importPage } from "@/server/domains/imports/actions/imports";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../hold";
import { loadShell } from "../shell";

export const generateMetadata = async () => {
  const t = await getTranslations("author.import");
  return { title: pageTitle(t("title")) };
};

/**
 * Import from another marketplace (154): a git repository's skills, agents, commands, rules and MCP
 * servers, as drafts. Off unless root turned imports on; only for who root's settings allow.
 */
const ImportItems = async () => {
  await holdPage();
  const t = await getTranslations("author.import");
  const headers = await requestHeaders();
  const [view, scopes, { current }] = await Promise.all([
    importPage(headers),
    allScopes(headers),
    loadShell(),
  ]);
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
          <ImportFlow
            scopes={scopes}
            initialScope={initialScope}
            repositories={view.repositories}
            root={view.root}
            permissionNotes={view.permissionNotes}
          />
        )}
      </Panel>
    </>
  );
};

export default ImportItems;
