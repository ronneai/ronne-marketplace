import { Panel } from "@/components/ui/Panel";
import { searchEngineStatusFor } from "@/server/domains/search/actions/search";
import { searchEngineSettings } from "@/server/domains/settings/actions/search-engine";
import { requestHeaders } from "@/server/http/request-headers";
import { SearchActions } from "./SearchActions";
import { SearchForm } from "./SearchForm";
import { SearchStatus } from "./SearchStatus";

/**
 * Admin › Settings › Search (205): the Status, the setup (never a credential: only which kind is
 * saved), and, with an external engine saved, Test connection and Rebuild. Root only: the page
 * already refused anyone else, and each action checks again.
 */
export const SearchTab = async () => {
  const headers = await requestHeaders();
  const [{ shown }, status] = await Promise.all([
    searchEngineSettings(headers),
    searchEngineStatusFor(headers),
  ]);
  return (
    <>
      <Panel padding="lg">
        <SearchStatus status={status} now={Date.now()} />
      </Panel>
      <Panel padding="lg">
        <SearchForm shown={shown} />
      </Panel>
      {shown.engine === "builtin" ? null : (
        <Panel padding="lg">
          <SearchActions engine={shown.engine} answering={status.answering !== "builtin"} />
        </Panel>
      )}
    </>
  );
};
