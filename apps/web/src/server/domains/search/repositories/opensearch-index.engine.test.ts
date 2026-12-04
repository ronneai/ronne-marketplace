import { randomBytes } from "node:crypto";
import { afterAll, describe, it, vi } from "vitest";
import { authorizationOf, engineSend } from "./engine-request";
import type { OpenSearchFlavour } from "./opensearch-index";
import { SEARCH_CONNECTORS } from "./search-connectors";
import { searchIndexContract } from "./search-index-contract";

/**
 * The conformance suite (205) against a real engine (206): `RONNE_TEST_OPENSEARCH_URL` and, for
 * Elasticsearch, `RONNE_TEST_ELASTICSEARCH_URL` (CI's search job starts them). Skipped without
 * one. A secured cluster takes credentials the way Ronne sends them, through the registered
 * connector: `RONNE_TEST_<ENGINE>_USERNAME` and `_PASSWORD`, or `RONNE_TEST_<ENGINE>_API_KEY`.
 * Every index made is deleted after.
 */
// A real engine, cold on CI's runner: creating the first index alone can take seconds.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const made: { send: ReturnType<typeof engineSend>; name: string }[] = [];
afterAll(async () => {
  await Promise.all(
    made.map(({ send, name }) => send({ method: "DELETE", path: `/${name}` }).catch(() => {})),
  );
});

const credentialsOf = (prefix: string) => {
  const apiKey = process.env[`${prefix}_API_KEY`];
  if (apiKey) return { kind: "apiKey" as const, apiKey };
  const username = process.env[`${prefix}_USERNAME`];
  const password = process.env[`${prefix}_PASSWORD`];
  if (username && password) return { kind: "basic" as const, username, password };
  return null;
};

const engines: [OpenSearchFlavour, string][] = [
  ["opensearch", "RONNE_TEST_OPENSEARCH"],
  ["elasticsearch", "RONNE_TEST_ELASTICSEARCH"],
];

for (const [flavour, prefix] of engines) {
  const url = process.env[`${prefix}_URL`];
  const credentials = credentialsOf(prefix);
  const label = `${flavour} at a real cluster${credentials ? `, with ${credentials.kind === "apiKey" ? "an API key" : "a username and password"}` : ""} (206)`;
  if (!url) {
    describe.skip(label, () => {
      it("needs a cluster's address", () => {});
    });
    continue;
  }
  const connector = SEARCH_CONNECTORS[flavour];
  if (!connector) throw new Error(`no connector for ${flavour}`);
  // Deleting after the run, with the same credentials.
  const send = engineSend({
    url: new URL(url),
    addresses: null,
    authorization: authorizationOf(credentials),
  });
  searchIndexContract(label, {
    create: async () => {
      const name = `ronne-test-${randomBytes(6).toString("hex")}`;
      made.push({ send, name });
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
