import { randomBytes } from "node:crypto";
import { afterAll, describe, it, vi } from "vitest";
import { authorizationOf, engineSend } from "./engine-request";
import { SEARCH_CONNECTORS } from "./search-connectors";
import { searchIndexContract } from "./search-index-contract";

/**
 * The conformance suite (205) against a real Solr (207) in SolrCloud mode: `RONNE_TEST_SOLR_URL`,
 * its address with `/solr` (CI's search job starts it). Skipped without one. A secured Solr takes
 * `RONNE_TEST_SOLR_USERNAME` and `_PASSWORD`, sent through the registered connector. Each test gets
 * a collection of its own, made here as an operator would (Ronne never creates one) from the
 * `_default` configset, copied for it; every one is deleted after.
 */
// A real engine, cold on CI's runner: creating a collection can take seconds.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const url = process.env.RONNE_TEST_SOLR_URL;
const username = process.env.RONNE_TEST_SOLR_USERNAME;
const password = process.env.RONNE_TEST_SOLR_PASSWORD;
const credentials = username && password ? { kind: "basic" as const, username, password } : null;
const label = `solr at a real cluster${credentials ? ", with a username and password" : ""} (207)`;

if (!url) {
  describe.skip(label, () => {
    it("needs Solr's address", () => {});
  });
} else {
  const connector = SEARCH_CONNECTORS.solr;
  if (!connector) throw new Error("no connector for solr");
  const send = engineSend({
    url: new URL(url),
    addresses: null,
    authorization: authorizationOf(credentials),
  });
  const made: string[] = [];
  afterAll(async () => {
    for (const name of made)
      await send({
        method: "GET",
        path: `/admin/collections?action=DELETE&name=${name}&wt=json`,
        timeoutMs: 60_000,
      }).catch(() => {});
  });
  searchIndexContract(label, {
    create: async () => {
      const name = `ronne_test_${randomBytes(6).toString("hex")}`;
      // No `collection.configName`: Solr copies `_default` for this collection alone, so Ronne's
      // fields never reach another collection's schema.
      const created = await send({
        method: "GET",
        path: `/admin/collections?action=CREATE&name=${name}&numShards=1&replicationFactor=1&wt=json`,
        timeoutMs: 60_000,
      });
      if (created.status !== 200) throw new Error(`creating ${name}: ${created.status}`);
      made.push(name);
      const index = connector.open({
        url: new URL(url),
        addresses: null,
        indexName: name,
        credentials,
      });
      await index.ensure("test-instance");
      return index;
    },
  });
}
