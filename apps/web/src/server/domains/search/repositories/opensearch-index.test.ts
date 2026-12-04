import { describe, expect, it } from "vitest";
import { SearchEngineFailure } from "../models/external-search";
import type { EngineAnswer, EngineRequest, EngineSend } from "./engine-request";
import {
  hitsOf,
  isSupported,
  OPENSEARCH_MAPPING_VERSION,
  OPENSEARCH_SETTINGS,
  type OpenSearchFlavour,
  openSearchIndex,
  openSearchMapping,
  sameShape,
  searchBody,
  versionOf,
} from "./opensearch-index";
import { doc } from "./search-index-contract";

/** `GET /` as each engine answers it (recorded: OpenSearch 3.10.1; Elasticsearch's documented). */
const ROOT = {
  opensearch: (number: string) => ({
    name: "node-1",
    cluster_name: "docker-cluster",
    version: { distribution: "opensearch", number, build_type: "tar" },
    tagline: "The OpenSearch Project: https://opensearch.org/",
  }),
  elasticsearch: (number: string) => ({
    name: "node-1",
    cluster_name: "docker-cluster",
    version: { number, build_flavor: "default", build_type: "docker" },
    tagline: "You Know, for Search",
  }),
};
const NOT_FOUND = {
  status: 404,
  body: { error: { type: "index_not_found_exception", reason: "no such index [x]" }, status: 404 },
};
const mappingWith = (instance: string, mapping = OPENSEARCH_MAPPING_VERSION) => ({
  status: 200,
  body: {
    "ronne-x": {
      mappings: { ...openSearchMapping(instance), _meta: { ronne: { instance, mapping } } },
    },
  },
});

/** A slow log turned off at every level. */
const OFF = { warn: "-1", info: "-1", debug: "-1", trace: "-1" };

const ALIAS_PUT = "PUT /ronne-x/_alias/ronne-x.ronne-write";
const ALIAS_GET = "GET /_alias/ronne-x.ronne-write";
const SETTINGS_GET = "GET /ronne-x/_settings";
const ALIASES_GET = "GET /ronne-x/_alias";
const ONLY_WRITE_ALIAS: EngineAnswer = {
  status: 200,
  body: { "ronne-x": { aliases: { "ronne-x.ronne-write": { is_write_index: true } } } },
};
const PLAIN_SETTINGS: EngineAnswer = {
  status: 200,
  body: {
    "ronne-x": {
      settings: {
        index: {
          default_pipeline: "_none",
          final_pipeline: "_none",
          analysis: OPENSEARCH_SETTINGS.analysis,
        },
      },
    },
  },
};
const PIPELINE_SETTINGS: EngineAnswer = {
  status: 200,
  body: { "ronne-x": { settings: { index: { default_pipeline: "elsewhere" } } } },
};
const ALIAS_OURS: EngineAnswer = {
  status: 200,
  body: { "ronne-x": { aliases: { "ronne-x.ronne-write": {} } } },
};
const ALIAS_ELSEWHERE: EngineAnswer = {
  status: 200,
  body: { "someone-else": { aliases: { "ronne-x.ronne-write": { is_write_index: true } } } },
};
const ACKNOWLEDGED: EngineAnswer = { status: 200, body: { acknowledged: true } };

/** A scripted engine: each request answered by the first route whose method and path match. */
const engine = (routes: [string, EngineAnswer | ((r: EngineRequest) => EngineAnswer)][]) => {
  const sent: EngineRequest[] = [];
  const send: EngineSend = async (request) => {
    sent.push(request);
    const route =
      routes.find(([key]) => key === `${request.method} ${request.path}`) ??
      // The write alias, on this index, unless a test scripts it.
      (`${request.method} ${request.path}` === ALIAS_PUT
        ? [ALIAS_PUT, ACKNOWLEDGED]
        : `${request.method} ${request.path}` === ALIAS_GET
          ? [ALIAS_GET, ALIAS_OURS]
          : `${request.method} ${request.path}` === SETTINGS_GET
            ? [SETTINGS_GET, PLAIN_SETTINGS]
            : `${request.method} ${request.path}` === ALIASES_GET
              ? [ALIASES_GET, ONLY_WRITE_ALIAS]
              : undefined);
    if (!route) throw new Error(`unexpected ${request.method} ${request.path}`);
    return typeof route[1] === "function" ? route[1](request) : route[1];
  };
  return { send, sent, paths: () => sent.map((r) => `${r.method} ${r.path}`) };
};

const failure = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SearchEngineFailure);
  return (error as SearchEngineFailure).kind;
};

describe("the engine's version and flavour (206)", () => {
  it.each<[OpenSearchFlavour, string, boolean]>([
    ["opensearch", "3.10.1", true],
    ["opensearch", "3.0.0", true],
    ["opensearch", "2.19.3", true],
    ["opensearch", "2.18.0", false],
    ["opensearch", "4.0.0", false],
    ["opensearch", "1.3.20", false],
    ["elasticsearch", "9.5.7", true],
    ["elasticsearch", "8.19.22", true],
    ["elasticsearch", "8.18.0", false],
    ["elasticsearch", "10.0.0", false],
    ["elasticsearch", "7.17.29", false],
  ])("%s %s supported: %s", (flavour, number, supported) => {
    const version = versionOf(ROOT[flavour](number));
    expect(version?.flavour).toBe(flavour);
    expect(isSupported(version as NonNullable<typeof version>, flavour)).toBe(supported);
  });

  it("refuses the other flavour than the one chosen", () => {
    const os = versionOf(ROOT.opensearch("3.10.1"));
    const es = versionOf(ROOT.elasticsearch("9.5.7"));
    expect(isSupported(os as NonNullable<typeof os>, "elasticsearch")).toBe(false);
    expect(isSupported(es as NonNullable<typeof es>, "opensearch")).toBe(false);
  });

  it("reads nothing from an answer neither engine gives", () => {
    for (const body of [null, {}, { version: {} }, { version: { number: "x" } }, "text"])
      expect(versionOf(body)).toBeNull();
  });
});

describe("ensure: Ronne's index, created or checked (206)", () => {
  it.each<OpenSearchFlavour>(["opensearch", "elasticsearch"])(
    "%s: creates a missing index with the mapping and this instance's marker",
    async (flavour) => {
      const e = engine([
        [
          "GET /",
          { status: 200, body: ROOT[flavour](flavour === "opensearch" ? "3.10.1" : "9.5.7") },
        ],
        ["GET /ronne-x/_mapping", NOT_FOUND],
        ["PUT /ronne-x", { status: 200, body: { acknowledged: true } }],
      ]);
      await openSearchIndex(e.send, flavour, "ronne-x").ensure("inst-1");
      const created = e.sent.find((r) => r.method === "PUT")?.body as {
        settings: { analysis: { tokenizer: Record<string, { pattern: string }> } };
        mappings: { _meta: unknown; properties: Record<string, { type: string; index?: boolean }> };
      };
      expect(created.mappings._meta).toEqual({
        ronne: { instance: "inst-1", mapping: OPENSEARCH_MAPPING_VERSION },
      });
      expect(created.mappings.properties.workspace?.type).toBe("keyword");
      expect(created.mappings.properties.fingerprint).toEqual({ type: "keyword", index: false });
      expect(created.settings.analysis.tokenizer.ronne_words?.pattern).toBe("[\\s\\p{Z}\\p{P}]+");
      // One shard and no slow log, whatever a template says (witness, task 3).
      expect(
        (created.settings as unknown as { index: Record<string, unknown> }).index,
      ).toMatchObject({
        number_of_shards: 1,
        indexing: { slowlog: { source: false, threshold: { index: OFF } } },
        // Readers' words never logged either.
        search: { slowlog: { threshold: { query: OFF, fetch: OFF } } },
      });
      // No ingest pipeline, whatever a template says (witness, task 3).
      expect((created.settings as { index?: unknown }).index).toMatchObject({
        default_pipeline: "_none",
        final_pipeline: "_none",
      });
    },
  );

  it("accepts its own index, and writes nothing", async () => {
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
    ]);
    await openSearchIndex(e.send, "opensearch", "ronne-x").ensure("inst-1");
    // Only its write alias put on it again.
    expect(e.paths()).toEqual([
      "GET /",
      "GET /ronne-x/_mapping",
      ALIAS_GET,
      SETTINGS_GET,
      "GET /ronne-x/_mapping",
      ALIASES_GET,
      ALIAS_PUT,
    ]);
    // As its write index, so the engine refuses a second one added on another index.
    expect(e.sent.find((r) => `${r.method} ${r.path}` === ALIAS_PUT)?.body).toEqual({
      is_write_index: true,
    });
  });

  it("refuses a write alias someone put on another index, and writes nothing (witness, task 3)", async () => {
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [ALIAS_GET, ALIAS_ELSEWHERE],
    ]);
    const index = openSearchIndex(e.send, "opensearch", "ronne-x");
    expect(await failure(index.ensure("inst-1"))).toBe("foreign_index");
    expect(await failure(index.put([doc("a")]))).toBe("foreign_index");
    expect(await failure(index.remove(["a"]))).toBe("foreign_index");
    expect((await index.inspect("inst-1")).index).toBe("foreign");
    expect(e.paths().filter((path) => path.includes("_bulk") || path === ALIAS_PUT)).toEqual([]);
  });

  it("refuses an index with an ingest pipeline, and writes nothing (witness, task 3)", async () => {
    let piped = false;
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [SETTINGS_GET, () => (piped ? PIPELINE_SETTINGS : PLAIN_SETTINGS)],
    ]);
    const index = openSearchIndex(e.send, "opensearch", "ronne-x");
    await index.ensure("inst-1");
    piped = true;
    expect(await failure(index.put([doc("a")]))).toBe("foreign_index");
    expect((await index.inspect("inst-1")).index).toBe("foreign");
    expect(await failure(index.ensure("inst-1"))).toBe("foreign_index");
    expect(e.paths().filter((path) => path.includes("_bulk"))).toEqual([]);
  });

  it.each([
    [
      "a search pipeline",
      SETTINGS_GET,
      {
        status: 200,
        body: { "ronne-x": { settings: { index: { search: { default_pipeline: "sp" } } } } },
      },
    ],
    [
      "an alias of someone else's",
      ALIASES_GET,
      {
        status: 200,
        body: { "ronne-x": { aliases: { "ronne-x.ronne-write": {}, reader: {} } } },
      },
    ],
  ] as const)("refuses an index with %s (witness, task 3)", async (_, path, answer) => {
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [path, answer],
    ]);
    const index = openSearchIndex(e.send, "opensearch", "ronne-x");
    expect(await failure(index.ensure("inst-1"))).toBe("foreign_index");
    expect(await failure(index.put([doc("a")]))).toBe("foreign_index");
    expect((await index.inspect("inst-1")).index).toBe("foreign");
  });

  it("creates the index with no search pipeline on OpenSearch, and searches with none", async () => {
    for (const flavour of ["opensearch", "elasticsearch"] as const) {
      const e = engine([
        [
          "GET /",
          { status: 200, body: ROOT[flavour](flavour === "opensearch" ? "3.10.1" : "9.5.7") },
        ],
        ["GET /ronne-x/_mapping", NOT_FOUND],
        ["PUT /ronne-x", ACKNOWLEDGED],
        [
          "POST /ronne-x/_search?search_pipeline=_none",
          { status: 200, body: { hits: { hits: [] } } },
        ],
        ["POST /ronne-x/_search", { status: 200, body: { hits: { hits: [] } } }],
      ]);
      const index = openSearchIndex(e.send, flavour, "ronne-x");
      await index.ensure("inst-1");
      await index.search({ text: "x", workspaceIds: ["w1"], limit: 5 });
      const created = e.sent.find((r) => r.path === "/ronne-x")?.body as {
        settings: { index: { search?: unknown } };
      };
      // Elasticsearch has no search pipelines, and refuses the setting.
      expect(
        (created.settings.index.search as { default_pipeline?: unknown }).default_pipeline,
      ).toBe(flavour === "opensearch" ? "_none" : undefined);
      expect(e.paths().filter((path) => path.includes("_search"))).toEqual([
        flavour === "opensearch"
          ? "POST /ronne-x/_search?search_pipeline=_none"
          : "POST /ronne-x/_search",
      ]);
    }
  });

  it("compares settings and mappings as the engine answers them, any difference counting", () => {
    const sent = OPENSEARCH_SETTINGS.analysis;
    // As the engine answers: values as text.
    const answered = JSON.parse(JSON.stringify(sent));
    expect(sameShape(answered, sent)).toBe(true);
    expect(sameShape({ a: "1", b: ["x"] }, { b: ["x"], a: 1 })).toBe(true);
    for (const changed of [
      { ...answered, analyzer: { ...answered.analyzer, default_search: { type: "custom" } } },
      {
        ...answered,
        tokenizer: { ronne_words: { ...answered.tokenizer.ronne_words, group: "0" } },
      },
      { ...answered, filter: {} },
      { tokenizer: answered.tokenizer },
    ])
      expect(sameShape(changed, sent)).toBe(false);
    expect(sameShape({ a: ["x", "y"] }, { a: ["x"] })).toBe(false);
    expect(sameShape({ a: { b: "1" } }, { a: "1" })).toBe(false);
  });

  const analysisWith = (analysis: unknown): EngineAnswer => ({
    status: 200,
    body: { "ronne-x": { settings: { index: { analysis } } } },
  });
  it.each([
    [
      "a default search analyzer from a template",
      SETTINGS_GET,
      analysisWith({
        ...OPENSEARCH_SETTINGS.analysis,
        analyzer: {
          ...OPENSEARCH_SETTINGS.analysis.analyzer,
          default_search: { type: "custom", tokenizer: "standard" },
        },
      }),
    ],
    [
      "a key a template added to its tokenizer",
      SETTINGS_GET,
      analysisWith({
        ...OPENSEARCH_SETTINGS.analysis,
        tokenizer: {
          ronne_words: { ...OPENSEARCH_SETTINGS.analysis.tokenizer.ronne_words, group: "0" },
        },
      }),
    ],
    [
      "a similarity from a template",
      SETTINGS_GET,
      {
        status: 200,
        body: {
          "ronne-x": {
            settings: {
              index: {
                analysis: OPENSEARCH_SETTINGS.analysis,
                similarity: { default: { type: "boolean" } },
              },
            },
          },
        },
      },
    ],
    [
      "a field a template added to its mapping",
      "GET /ronne-x/_mapping",
      {
        status: 200,
        body: {
          "ronne-x": {
            mappings: {
              ...openSearchMapping("inst-1"),
              properties: { ...openSearchMapping("inst-1").properties, extra: { type: "keyword" } },
            },
          },
        },
      },
    ],
  ] as const)("refuses an index with %s (witness, task 3)", async (_, path, answer) => {
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      [path, answer],
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
    ]);
    const index = openSearchIndex(e.send, "opensearch", "ronne-x");
    expect(await failure(index.ensure("inst-1"))).toBe("foreign_index");
    expect(await failure(index.put([doc("a")]))).toBe("foreign_index");
    expect((await index.inspect("inst-1")).index).toBe("foreign");
    expect(e.paths().filter((p) => p.includes("_bulk"))).toEqual([]);
  });

  it("fails a batch any item of which landed in another index (witness, task 3)", async () => {
    const e = engine([
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [
        "POST /ronne-x.ronne-write/_bulk?refresh=wait_for&require_alias=true&pipeline=_none",
        {
          status: 200,
          body: { errors: false, items: [{ index: { status: 201, _index: "someone-else" } }] },
        },
      ],
    ]);
    expect(await failure(openSearchIndex(e.send, "opensearch", "ronne-x").put([doc("a")]))).toBe(
      "failed",
    );
  });

  it("writes nothing once its write alias is moved to another index (witness, task 3)", async () => {
    let moved = false;
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [ALIAS_GET, () => (moved ? ALIAS_ELSEWHERE : ALIAS_OURS)],
    ]);
    const index = openSearchIndex(e.send, "opensearch", "ronne-x");
    await index.ensure("inst-1");
    moved = true;
    expect(await failure(index.put([doc("a")]))).toBe("foreign_index");
    expect(await failure(index.remove(["a"]))).toBe("foreign_index");
    expect(e.paths().filter((path) => path.includes("_bulk"))).toEqual([]);
  });

  it("fails when the write alias can't be put on it (deleted meanwhile)", async () => {
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [ALIAS_PUT, NOT_FOUND],
    ]);
    expect(await failure(openSearchIndex(e.send, "opensearch", "ronne-x").ensure("inst-1"))).toBe(
      "failed",
    );
  });

  it.each([
    ["another Ronne's", mappingWith("inst-2")],
    ["one with no marker", { status: 200, body: { "ronne-x": { mappings: { properties: {} } } } }],
    ["a newer Ronne's mapping", mappingWith("inst-1", OPENSEARCH_MAPPING_VERSION + 1)],
  ])("refuses %s as foreign, and writes nothing", async (_, answer) => {
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", answer],
    ]);
    expect(await failure(openSearchIndex(e.send, "opensearch", "ronne-x").ensure("inst-1"))).toBe(
      "foreign_index",
    );
    expect(e.sent.some((r) => r.method !== "GET")).toBe(false);
  });

  it("builds an older mapping of its own again, from nothing", async () => {
    let created = false;
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", () => (created ? mappingWith("inst-1") : mappingWith("inst-1", 0))],
      ["DELETE /ronne-x", { status: 200, body: { acknowledged: true } }],
      [
        "PUT /ronne-x",
        () => {
          created = true;
          return { status: 200, body: { acknowledged: true } };
        },
      ],
    ]);
    await openSearchIndex(e.send, "opensearch", "ronne-x").ensure("inst-1");
    expect(e.paths()).toEqual([
      "GET /",
      "GET /ronne-x/_mapping",
      "DELETE /ronne-x",
      "PUT /ronne-x",
      ALIAS_GET,
      SETTINGS_GET,
      "GET /ronne-x/_mapping",
      ALIASES_GET,
      ALIAS_PUT,
    ]);
  });

  it("checks again when another process created it first", async () => {
    let calls = 0;
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", () => (calls++ === 0 ? NOT_FOUND : mappingWith("inst-1"))],
      [
        "PUT /ronne-x",
        { status: 400, body: { error: { type: "resource_already_exists_exception" } } },
      ],
    ]);
    await openSearchIndex(e.send, "opensearch", "ronne-x").ensure("inst-1");
    // Its marker twice, then its mapping compared with Ronne's.
    expect(calls).toBe(3);
  });

  it.each([
    ["an unsupported version", ROOT.opensearch("1.3.20")],
    ["the other flavour", ROOT.elasticsearch("9.5.7")],
  ])("refuses %s before writing anything", async (_, root) => {
    const e = engine([["GET /", { status: 200, body: root }]]);
    expect(await failure(openSearchIndex(e.send, "opensearch", "ronne-x").ensure("inst-1"))).toBe(
      "unsupported_version",
    );
    expect(e.paths()).toEqual(["GET /"]);
  });
});

describe("inspect, drop and stats (206)", () => {
  it("says the version, whether it's supported, and whose index", async () => {
    for (const [answer, index] of [
      [NOT_FOUND, "missing"],
      [mappingWith("inst-1"), "ours"],
      [mappingWith("inst-2"), "foreign"],
      [mappingWith("inst-1", 0), "foreign"],
    ] as const) {
      const e = engine([
        ["GET /", { status: 200, body: ROOT.elasticsearch("8.19.22") }],
        ["GET /ronne-x/_mapping", answer],
      ]);
      expect(await openSearchIndex(e.send, "elasticsearch", "ronne-x").inspect("inst-1")).toEqual({
        version: "8.19.22",
        supported: true,
        index,
      });
    }
  });

  it("drops the index, and a missing one is no failure", async () => {
    for (const status of [200, 404]) {
      const e = engine([["DELETE /ronne-x", { status, body: null }]]);
      await openSearchIndex(e.send, "opensearch", "ronne-x").drop("inst");
    }
  });

  it("counts the items and reads the store's size", async () => {
    const e = engine([
      ["GET /ronne-x/_count", { status: 200, body: { count: 12 } }],
      [
        "GET /ronne-x/_stats/store",
        { status: 200, body: { _all: { primaries: { store: { size_in_bytes: 6665 } } } } },
      ],
    ]);
    expect(await openSearchIndex(e.send, "opensearch", "ronne-x").stats()).toEqual({
      documents: 12,
      bytes: 6665,
    });
  });
});

describe("failures by kind, never a body (206)", () => {
  it.each([
    [401, "unauthorized"],
    [403, "unauthorized"],
    [302, "bad_answer"],
    [500, "failed"],
    [503, "failed"],
    [418, "failed"],
  ])("a %s answers %s", async (status, kind) => {
    const e = engine([["GET /", { status, body: { error: "SECRET-BODY" } }]]);
    const error = await openSearchIndex(e.send, "opensearch", "ronne-x")
      .inspect("inst-1")
      .catch((thrown: unknown) => thrown);
    expect((error as SearchEngineFailure).kind).toBe(kind);
    expect(String((error as Error).message)).not.toContain("SECRET");
  });

  it("refuses a bulk write with an item that failed, and takes a missing delete as done", async () => {
    const failed = engine([
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [
        "POST /ronne-x.ronne-write/_bulk?refresh=wait_for&require_alias=true&pipeline=_none",
        { status: 200, body: { errors: true, items: [{ index: { status: 400 } }] } },
      ],
    ]);
    expect(
      await failure(openSearchIndex(failed.send, "opensearch", "ronne-x").put([doc("a")])),
    ).toBe("failed");
    const missing = engine([
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [
        "POST /ronne-x.ronne-write/_bulk?refresh=wait_for&require_alias=true&pipeline=_none",
        {
          status: 200,
          body: { errors: true, items: [{ delete: { status: 404, result: "not_found" } }] },
        },
      ],
    ]);
    await openSearchIndex(missing.send, "opensearch", "ronne-x").remove(["gone"]);
    // A delete's 404 with no `not_found`: the alias is gone, not the document.
    const noAlias = engine([
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [
        "POST /ronne-x.ronne-write/_bulk?refresh=wait_for&require_alias=true&pipeline=_none",
        {
          status: 200,
          body: {
            errors: true,
            items: [{ delete: { status: 404, error: { type: "index_not_found_exception" } } }],
          },
        },
      ],
    ]);
    expect(
      await failure(openSearchIndex(noAlias.send, "opensearch", "ronne-x").remove(["a"])),
    ).toBe("failed");
    // A 404 on a write is a missing index, never a success (witness, task 3).
    const gone = engine([
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [
        "POST /ronne-x.ronne-write/_bulk?refresh=wait_for&require_alias=true&pipeline=_none",
        { status: 200, body: { errors: true, items: [{ index: { status: 404 } }] } },
      ],
    ]);
    expect(await failure(openSearchIndex(gone.send, "opensearch", "ronne-x").put([doc("a")]))).toBe(
      "failed",
    );
  });
});

describe("writing and reading (206)", () => {
  it.each([
    ["a missing index (deleted, and created again by the write)", NOT_FOUND, "failed"],
    ["another Ronne's", mappingWith("inst-2"), "foreign_index"],
    [
      "an index with no marker",
      { status: 200, body: { "ronne-x": { mappings: {} } } },
      "foreign_index",
    ],
    ["an older mapping", mappingWith("inst-1", 0), "foreign_index"],
  ])("writes nothing into %s (witness, task 3)", async (_, answer, kind) => {
    let created = false;
    const e = engine([
      ["GET /", { status: 200, body: ROOT.opensearch("3.10.1") }],
      ["GET /ronne-x/_mapping", () => (created ? answer : mappingWith("inst-1"))],
      [
        "POST /ronne-x.ronne-write/_bulk?refresh=wait_for&require_alias=true&pipeline=_none",
        { status: 200, body: { errors: false, items: [] } },
      ],
    ]);
    const index = openSearchIndex(e.send, "opensearch", "ronne-x");
    await index.ensure("inst-1");
    created = true;
    expect(await failure(index.put([doc("a")]))).toBe(kind);
    expect(await failure(index.remove(["a"]))).toBe(kind);
    expect(e.paths().filter((path) => path.includes("_bulk"))).toEqual([]);
  });

  it("writes each document by its id, its files' text kept out of the source", async () => {
    const e = engine([
      ["GET /ronne-x/_mapping", mappingWith("inst-1")],
      [
        "POST /ronne-x.ronne-write/_bulk?refresh=wait_for&require_alias=true&pipeline=_none",
        { status: 200, body: { errors: false, items: [] } },
      ],
    ]);
    await openSearchIndex(e.send, "opensearch", "ronne-x").put([
      doc("a", { contents: "kubectl", workspaceId: "w9" }),
    ]);
    const [action, body] = e.sent.find((r) => r.ndjson)?.ndjson ?? ([] as unknown[]);
    expect(action).toEqual({ index: { _id: "a" } });
    expect(body).toMatchObject({ id: "a", workspace: "w9", type: "skill", contents: "kubectl" });
  });

  it("pages the fingerprints by id until the last page", async () => {
    const page = (from: number, count: number) => ({
      status: 200,
      body: {
        hits: {
          hits: Array.from({ length: count }, (_, i) => ({
            _id: `d${from + i}`,
            sort: [`d${from + i}`],
            fields: { fingerprint: [`f${from + i}`] },
          })),
        },
      },
    });
    let call = 0;
    const e = engine([
      [
        "POST /ronne-x/_search?search_pipeline=_none",
        () => (call++ === 0 ? page(0, 1000) : page(1000, 3)),
      ],
    ]);
    const found = await openSearchIndex(e.send, "opensearch", "ronne-x").fingerprints();
    expect(found.size).toBe(1003);
    expect(found.get("d1002")).toBe("f1002");
    expect((e.sent[1]?.body as { search_after?: unknown } | undefined)?.search_after).toEqual([
      "d999",
    ]);
  });

  it("reads as many hits as asked, at least a thousand and at most ten thousand (witness, task 3)", () => {
    const size = (limit: number) => searchBody({ text: "x", workspaceIds: ["w1"], limit }).size;
    expect(size(10)).toBe(1000);
    expect(size(1001)).toBe(1001);
    expect(size(50_000)).toBe(10_000);
  });

  it("always sends the workspace filter, and the types when asked", () => {
    const body = searchBody({ text: "deploy kube", workspaceIds: ["w1", "w2"], limit: 10 });
    expect(body.query.bool.filter).toEqual([{ terms: { workspace: ["w1", "w2"] } }]);
    expect(body.query.bool.must).toHaveLength(2);
    const typed = searchBody({ text: "x", workspaceIds: ["w1"], types: ["skill"], limit: 10 });
    expect(typed.query.bool.filter).toContainEqual({ terms: { type: ["skill"] } });
  });

  it("asks nothing for no workspace or no words", async () => {
    const e = engine([]);
    const index = openSearchIndex(e.send, "opensearch", "ronne-x");
    expect(await index.search({ text: "x", workspaceIds: [], limit: 10 })).toEqual([]);
    expect(await index.search({ text: " ..., ", workspaceIds: ["w1"], limit: 10 })).toEqual([]);
    expect(e.sent).toEqual([]);
  });

  it("ranks by the best field matched, then the score, then the name, and folds the file words", () => {
    const S = "";
    const E = "";
    const hits = hitsOf(
      [
        {
          _id: "d",
          _score: 9,
          _source: { name: "@t/d" },
          highlight: { contents: [`a ${S}Déploy${E}`] },
        },
        { _id: "b", _score: 1, _source: { name: "@t/b" }, highlight: { name: [`${S}b${E}`] } },
        { _id: "a", _score: 1, _source: { name: "@t/a" }, highlight: { name: [`${S}a${E}`] } },
        { _id: "c", _score: 5, _source: { name: "@t/c" }, highlight: { keywords: ["k"] } },
      ],
      3,
    );
    expect(hits).toEqual([
      { id: "a", matches: ["name"] },
      { id: "b", matches: ["name"] },
      { id: "c", matches: ["keywords"] },
    ]);
    expect(
      hitsOf([{ _id: "d", _score: 1, highlight: { contents: [`${S}Déploy${E} ${S}x${E}`] } }], 5),
    ).toEqual([{ id: "d", matches: ["contents"], contentsTerms: ["deploy", "x"] }]);
  });
});
