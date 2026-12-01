import { Panel } from "@/components/ui/Panel";
import { LICENCES } from "@/server/domains/imports/licences/catalogue";
import { adminImportSettings } from "@/server/domains/settings/actions/imports";
import { requestHeaders } from "@/server/http/request-headers";
import { ImportsForm } from "./ImportsForm";

/**
 * Admin › Settings › Imports (154). Root only: the page already refused anyone else, and the
 * service checks again.
 */
export const ImportsTab = async () => (
  <Panel padding="lg">
    <ImportsForm
      policy={await adminImportSettings(await requestHeaders())}
      licences={LICENCES.map(({ id, name, kind }) => ({ id, name, kind }))}
    />
  </Panel>
);
