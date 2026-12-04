import { randomBytes } from "node:crypto";
import { afterAll, describe, it } from "vitest";
import { engineSend } from "./engine-request";
import { type OpenSearchFlavour, openSearchIndex } from "./opensearch-index";
import { searchIndexContract } from "./search-index-contract";

/**
 * The conformance suite (205) against a real engine (206): `RONNE_TEST_OPENSEARCH_URL` and, for
 * Elasticsearch, `RONNE_TEST_ELASTICSEARCH_URL`, each a cluster with its security off on this
 * machine (CI's search job starts them). Skipped without one. Every index made is deleted after.
 */
const made: { send: ReturnType<typeof engineSend>; name: string }[] = [];
afterAll(async () => {
  await Promise.all(
    made.map(({ send, name }) => send({ method: "DELETE", path: `/${name}` }).catch(() => {})),
  );
});

const engines: [OpenSearchFlavour, string | undefined][] = [
  ["opensearch", process.env.RONNE_TEST_OPENSEARCH_URL],
  ["elasticsearch", process.env.RONNE_TEST_ELASTICSEARCH_URL],
];

for (const [flavour, url] of engines) {
  const label = `${flavour} at a real cluster (206)`;
  if (!url) {
    describe.skip(label, () => {
      it("needs a cluster's address", () => {});
    });
    continue;
  }
  const send = engineSend({ url: new URL(url), addresses: null, authorization: null });
  searchIndexContract(label, {
    create: async () => {
      const name = `ronne-test-${randomBytes(6).toString("hex")}`;
      made.push({ send, name });
      const index = openSearchIndex(send, flavour, name);
      await index.ensure("test-instance");
      return index;
    },
  });
}
