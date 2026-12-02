import { getTranslations } from "next-intl/server";
import { Help } from "@/components/help/Help";
import { PageHeader, Panel } from "@/components/ui/Panel";
import { ImportUnavailable } from "@/features/import/ImportUnavailable";
import { SourcesTable } from "@/features/sources/SourcesTable";
import { pageTitle } from "@/i18n/page-title";
import { sourcesPage } from "@/server/domains/imports/actions/sources";
import { ImportNotAllowedError, ImportsOffError } from "@/server/domains/imports/exceptions/errors";
import { requestHeaders } from "@/server/http/request-headers";
import { holdPage } from "../hold";

export const generateMetadata = async () => {
  const t = await getTranslations("author.sources");
  return { title: pageTitle(t("title")) };
};

/** What the sources page shows, or why not: imports off, or this person not allowed (201). */
const load = async (headers: Headers) => {
  try {
    return { view: await sourcesPage(headers), why: null };
  } catch (error) {
    if (error instanceof ImportsOffError) return { view: null, why: "off" as const };
    if (error instanceof ImportNotAllowedError) return { view: null, why: "notAllowed" as const };
    throw error;
  }
};

/**
 * Sources (201): root's git repositories with the Read use, and what each holds, for the people
 * *Who may import* allows while imports are on; anyone else sees why, and no repository's name.
 */
const Sources = async () => {
  await holdPage();
  const t = await getTranslations("author.sources");
  const { view, why } = await load(await requestHeaders());
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<Help id="import-browse" />}
      />
      <Panel padding="lg">
        {view ? <SourcesTable sources={view.sources} root={view.root} /> : null}
        {why ? <ImportUnavailable why={why} /> : null}
      </Panel>
    </>
  );
};

export default Sources;
