import { createHash } from "node:crypto";
import type { Resolver } from "../../../net/endpoint";
import {
  checkSearchAddress,
  type SearchEngineSetup,
} from "../../settings/services/search-engine-setup";
import { SearchEngineFailure } from "../models/external-search";
import type { SearchEngine } from "../models/search-state";
import type { SearchConnector } from "../repositories/search-connectors";
import type { ChosenEngine } from "./shared-search";

export type ChosenEngineDeps = {
  connectors: Partial<Record<Exclude<SearchEngine, "builtin">, SearchConnector>>;
  resolve: Resolver;
};

/**
 * The engine chosen, as searches use it (205). The key holds the index name and a digest of the
 * engine and the address, so another address is another index to build, never one to trust. Each
 * connection checks the address again first (203's rule: DNS may have changed since root saved
 * it), and the connector gets only the addresses checked.
 */
export const chosenEngine = (setup: SearchEngineSetup, deps: ChosenEngineDeps): ChosenEngine => {
  if (setup.engine === "builtin") return { engine: "builtin" };
  const engine = setup.engine;
  // The mapping's version too: a connector's new mapping is a new index to build (206).
  const mapping = deps.connectors[engine]?.mappingVersion ?? 0;
  const where = createHash("sha256")
    .update(`${engine} ${setup.url ?? ""}${mapping ? ` m${mapping}` : ""}`)
    .digest("base64url")
    .slice(0, 12);
  return {
    engine,
    key: `${setup.indexName}@${where}`,
    connect: async () => {
      const connector = deps.connectors[engine];
      if (!connector) throw new SearchEngineFailure("no_connector");
      if (!setup.url) throw new SearchEngineFailure("not_allowed");
      const checked = await checkSearchAddress(setup.url, {
        allowedHosts: setup.allowedHosts,
        resolve: deps.resolve,
      }).catch(() => {
        throw new SearchEngineFailure("not_allowed");
      });
      return connector.open({
        url: checked.url,
        addresses: checked.addresses,
        indexName: setup.indexName,
        credentials: setup.credentials,
      });
    },
  };
};
