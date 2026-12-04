import { describe, expect, it, vi } from "vitest";
import type { Resolver } from "../../../net/endpoint";
import type { SearchEngineSetup } from "../../settings/services/search-engine-setup";
import { type ExternalSearchIndex, SearchEngineFailure } from "../models/external-search";
import type { SearchConnection } from "../repositories/search-connectors";
import { chosenEngine } from "./chosen-engine";

const setup = (over: Partial<SearchEngineSetup> = {}): SearchEngineSetup => ({
  engine: "opensearch",
  url: "https://search.example.com",
  indexName: "ronne-test",
  credentials: { kind: "apiKey", apiKey: "k" } as SearchEngineSetup["credentials"],
  allowedHosts: new Set(),
  shown: {} as SearchEngineSetup["shown"],
  ...over,
});

/** A connector that records what it was given; it never reaches a network. */
const fakeConnector = () => {
  const calls: SearchConnection[] = [];
  const connector = vi.fn((connection: SearchConnection) => {
    calls.push(connection);
    return {} as ExternalSearchIndex;
  });
  return { connector, calls };
};

const dnsOf =
  (answers: Record<string, string[]>): Resolver =>
  async (host) => {
    const found = answers[host];
    if (!found) throw new Error("ENOTFOUND");
    return found;
  };

const failureOf = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SearchEngineFailure);
  return (error as SearchEngineFailure).kind;
};

describe("connecting to the chosen engine checks its address again (205, witness task 4)", () => {
  it("gives the connector only the addresses just checked", async () => {
    const { connector, calls } = fakeConnector();
    const chosen = chosenEngine(setup(), {
      connectors: { opensearch: { mappingVersion: 1, open: connector } },
      resolve: dnsOf({ "search.example.com": ["93.184.215.14"] }),
    });
    if (chosen.engine === "builtin") throw new Error("expected an external engine");
    await chosen.connect();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url.href).toBe("https://search.example.com/");
    expect(calls[0]?.addresses).toEqual(["93.184.215.14"]);
    expect(calls[0]?.indexName).toBe("ronne-test");
  });

  it.each([
    ["a name now answering inside", { "search.example.com": ["10.9.9.9"] }],
    ["a name answering a metadata address", { "search.example.com": ["169.254.169.254"] }],
    [
      "a name answering both a public and a loopback address",
      {
        "search.example.com": ["93.184.215.14", "127.0.0.1"],
      },
    ],
    ["a name that no longer resolves", {}],
  ])("refuses %s, and never calls the connector", async (_, answers) => {
    const { connector } = fakeConnector();
    const chosen = chosenEngine(setup(), {
      connectors: { opensearch: { mappingVersion: 1, open: connector } },
      resolve: dnsOf(answers),
    });
    if (chosen.engine === "builtin") throw new Error("expected an external engine");
    expect(await failureOf(chosen.connect())).toBe("not_allowed");
    expect(connector).not.toHaveBeenCalled();
  });

  it("refuses an internal host once it's dropped from the operator's list", async () => {
    const { connector } = fakeConnector();
    const internal = setup({ url: "http://search.internal:9200" });
    const listed = chosenEngine(
      { ...internal, allowedHosts: new Set(["search.internal"]) },
      {
        connectors: { opensearch: { mappingVersion: 1, open: connector } },
        resolve: dnsOf({ "search.internal": ["10.1.2.3"] }),
      },
    );
    if (listed.engine === "builtin") throw new Error("expected an external engine");
    await listed.connect();
    expect(connector).toHaveBeenCalledTimes(1);
    const dropped = chosenEngine(internal, {
      connectors: { opensearch: { mappingVersion: 1, open: connector } },
      resolve: dnsOf({ "search.internal": ["10.1.2.3"] }),
    });
    if (dropped.engine === "builtin") throw new Error("expected an external engine");
    expect(await failureOf(dropped.connect())).toBe("not_allowed");
    expect(connector).toHaveBeenCalledTimes(1);
  });

  it("refuses a stored address the save would refuse now, and one with no address", async () => {
    const { connector } = fakeConnector();
    const resolve = dnsOf({ "search.example.com": ["93.184.215.14"] });
    for (const url of ["https://search.example.com/?", "https://u:p@search.example.com", null]) {
      const chosen = chosenEngine(setup({ url }), {
        connectors: { opensearch: { mappingVersion: 1, open: connector } },
        resolve,
      });
      if (chosen.engine === "builtin") throw new Error("expected an external engine");
      expect(await failureOf(chosen.connect())).toBe("not_allowed");
    }
    expect(connector).not.toHaveBeenCalled();
  });

  it("says no_connector for an engine without one, and Built-in connects to nothing", async () => {
    const chosen = chosenEngine(setup({ engine: "solr" }), { connectors: {}, resolve: dnsOf({}) });
    if (chosen.engine === "builtin") throw new Error("expected an external engine");
    expect(await failureOf(chosen.connect())).toBe("no_connector");
    expect(
      chosenEngine(setup({ engine: "builtin" }), { connectors: {}, resolve: dnsOf({}) }),
    ).toEqual({ engine: "builtin" });
  });

  it("keys the index on the connector's mapping version: a new mapping is a new index (206)", () => {
    const keyOf = (mappingVersion: number) => {
      const chosen = chosenEngine(setup(), {
        connectors: { opensearch: { mappingVersion, open: () => ({}) as ExternalSearchIndex } },
        resolve: dnsOf({}),
      });
      if (chosen.engine === "builtin") throw new Error("expected an external engine");
      return chosen.key;
    };
    expect(keyOf(1)).toBe(keyOf(1));
    expect(keyOf(2)).not.toBe(keyOf(1));
    expect(keyOf(1).startsWith("ronne-test@")).toBe(true);
  });
});
