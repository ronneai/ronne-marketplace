import { Panel } from "@/components/ui/Panel";
import { listGitRepositories } from "@/server/domains/git/actions/git-repositories";
import { requestHeaders } from "@/server/http/request-headers";
import { GitRepositories } from "./GitRepositories";

/**
 * Admin › Settings › Git repositories (152). Root only: the page already refused anyone else, and
 * the service checks again.
 */
export const GitTab = async () => (
  <Panel padding="lg">
    <GitRepositories repositories={await listGitRepositories(await requestHeaders())} />
  </Panel>
);
