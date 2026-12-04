import { describe, expect, it } from "vitest";
import type { EngineAnswer, EngineRequest } from "./engine-request";
import { doc } from "./search-index-contract";
import {
  escapeSolr,
  isSolrSupported,
  onlySwapped,
  SOLR_FIELD_TYPE,
  SOLR_FIELDS,
  SOLR_MARKER_ID,
  SOLR_SCHEMA_VERSION,
  solrIndex,
  solrSearchParams,
  solrVersionOf,
} from "./solr-index";

/** Solr's answers as recorded from Solr 9.10 and 10.1 (207, task 2): only what the adapter reads. */
type Collection = {
  version?: string;
  missing?: boolean;
  marker?: { ronne_instance: unknown; ronne_schema: unknown } | null;
  documents?: number;
  fields?: Record<string, unknown>[];
  types?: Record<string, unknown>[];
  uniqueKey?: string;
  classic?: boolean;
};

const BASE_FIELDS = [
  { name: "id", type: "string", multiValued: false, indexed: true, required: true, stored: true },
  { name: "_version_", type: "plong", indexed: false, stored: false },
];
const BASE_TYPES = [
  { name: "string", class: "solr.StrField", sortMissingLast: true },
  { name: "pint", class: "solr.IntPointField" },
];

const solr = (state: Collection) => {
  const sent: EngineRequest[] = [];
  const fields = [...(state.fields ?? BASE_FIELDS)];
  const types = [...(state.types ?? BASE_TYPES)];
  let marker = state.marker ?? null;
  const answer = (status: number, body: unknown): EngineAnswer => ({ status, body });
  const send = async (request: EngineRequest): Promise<EngineAnswer> => {
    sent.push(request);
    const path = request.path;
    if (path.startsWith("/admin/info/system"))
      return answer(200, {
        mode: "solrcloud",
        lucene: { "solr-spec-version": state.version ?? "10.1.0" },
      });
    if (state.missing) return answer(404, { error: { msg: "Not Found" } });
    if (path.startsWith("/c/get"))
      return answer(200, { doc: marker ? { id: SOLR_MARKER_ID, ...marker } : null });
    if (path.startsWith("/c/config/schemaFactory"))
      return answer(200, {
        config: { schemaFactory: state.classic ? { class: "ClassicIndexSchemaFactory" } : null },
      });
    if (path.startsWith("/c/schema") && request.method === "GET")
      return answer(200, {
        schema: { uniqueKey: state.uniqueKey ?? "id", fields, fieldTypes: types },
      });
    if (path.startsWith("/c/schema") && request.method === "POST") {
      if (state.classic) return answer(400, { error: { msg: "This IndexSchema is not mutable." } });
      const body = request.body as { "add-field-type"?: never; "add-field"?: never[] };
      if (body["add-field-type"]) types.push(body["add-field-type"]);
      fields.push(...(body["add-field"] ?? []));
      return answer(200, { responseHeader: { status: 0 } });
    }
    if (path.startsWith("/c/update")) {
      const body = request.body;
      if ((body as { delete?: { query?: string } }).delete?.query?.includes("id:ronne\\-marker"))
        marker = null;
      if (Array.isArray(body))
        for (const document of body as { id: string }[])
          if (document.id === SOLR_MARKER_ID)
            marker = document as unknown as typeof marker & object;
      return answer(200, { responseHeader: { status: 0 } });
    }
    if (path.startsWith("/c/select"))
      return answer(200, {
        response: { numFound: state.documents ?? 0, docs: [] },
        nextCursorMark: "*",
        highlighting: {},
      });
    return answer(500, null);
  };
  const setMarker = (next: typeof marker) => {
    marker = next;
  };
  return { sent, send, fields, types, marker: () => marker, setMarker };
};

const kindOf = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { kind?: string }) => error.kind,
  );

describe("the Solr connector's fields and marker (207)", () => {
  it("adds its field type and fields to an empty collection, then marks it", async () => {
    const engine = solr({});
    await solrIndex(engine.send, "c").ensure("inst");
    const added = engine.sent.find((r) => r.method === "POST" && r.path.startsWith("/c/schema"));
    expect(added?.body).toEqual({ "add-field-type": SOLR_FIELD_TYPE, "add-field": SOLR_FIELDS });
    expect(engine.marker()).toEqual({
      id: SOLR_MARKER_ID,
      ronne_instance: "inst",
      ronne_schema: SOLR_SCHEMA_VERSION,
    });
    // Ronne never creates or deletes a collection: the operator's.
    expect(engine.sent.some((r) => r.path.includes("/admin/collections"))).toBe(false);
  });

  it("finds its own collection again without adding anything", async () => {
    const engine = solr({});
    await solrIndex(engine.send, "c").ensure("inst");
    engine.sent.length = 0;
    await solrIndex(engine.send, "c").ensure("inst");
    expect(engine.sent.filter((r) => r.method === "POST")).toEqual([]);
    expect(await solrIndex(engine.send, "c").inspect("inst")).toEqual({
      version: "10.1.0",
      supported: true,
      index: "ours",
    });
  });

  it("refuses a collection holding documents and no marker, and changes nothing", async () => {
    const engine = solr({ documents: 3 });
    expect(await kindOf(solrIndex(engine.send, "c").ensure("inst"))).toBe("foreign_index");
    expect(engine.sent.filter((r) => r.method === "POST" && !r.path.includes("/select"))).toEqual(
      [],
    );
    expect((await solrIndex(engine.send, "c").inspect("inst")).index).toBe("foreign");
  });

  it("refuses another instance's marker and a later Ronne's schema", async () => {
    for (const marker of [
      { ronne_instance: "other", ronne_schema: SOLR_SCHEMA_VERSION },
      { ronne_instance: "inst", ronne_schema: SOLR_SCHEMA_VERSION + 1 },
      { ronne_instance: "inst", ronne_schema: "1" },
    ]) {
      const engine = solr({ marker });
      expect(await kindOf(solrIndex(engine.send, "c").ensure("inst"))).toBe("foreign_index");
      expect((await solrIndex(engine.send, "c").inspect("inst")).index).toBe("foreign");
    }
  });

  it("refuses a field of its name defined otherwise, and a type of its name", async () => {
    for (const state of [
      { fields: [...BASE_FIELDS, { name: "name", type: "string", indexed: true, stored: true }] },
      { types: [...BASE_TYPES, { ...SOLR_FIELD_TYPE, analyzer: { tokenizer: { class: "x" } } }] },
      { uniqueKey: "key" },
    ]) {
      const engine = solr(state);
      expect(await kindOf(solrIndex(engine.send, "c").ensure("inst"))).toBe("foreign_index");
      expect(engine.marker()).toBeNull();
    }
  });

  it("adds a new schema version's fields and moves its marker", async () => {
    // An older Ronne's collection: its marker one version back, a field it didn't have.
    const engine = solr({
      marker: { ronne_instance: "inst", ronne_schema: SOLR_SCHEMA_VERSION - 1 },
      fields: [...BASE_FIELDS, ...SOLR_FIELDS.filter((field) => field.name !== "contents")],
      types: [...BASE_TYPES, SOLR_FIELD_TYPE],
    });
    expect((await solrIndex(engine.send, "c").inspect("inst")).index).toBe("foreign");
    await solrIndex(engine.send, "c").ensure("inst");
    const added = engine.sent.find((r) => r.method === "POST" && r.path.startsWith("/c/schema"));
    expect(added?.body).toEqual({ "add-field": SOLR_FIELDS.filter((f) => f.name === "contents") });
    expect(engine.marker()?.ronne_schema).toBe(SOLR_SCHEMA_VERSION);
  });

  it("says a classic schema can't take its fields, at the test and at the build", async () => {
    const engine = solr({ classic: true });
    expect(await kindOf(solrIndex(engine.send, "c").inspect("inst"))).toBe("schema_not_managed");
    expect(await kindOf(solrIndex(engine.send, "c").ensure("inst"))).toBe("schema_not_managed");
    expect(engine.marker()).toBeNull();
  });

  it("takes a classic schema whose fields were added by hand", async () => {
    const engine = solr({
      classic: true,
      fields: [...BASE_FIELDS, ...SOLR_FIELDS],
      types: [...BASE_TYPES, SOLR_FIELD_TYPE],
    });
    await solrIndex(engine.send, "c").ensure("inst");
    expect(engine.marker()?.ronne_instance).toBe("inst");
  });

  it("says a missing collection is the operator's to create", async () => {
    const engine = solr({ missing: true });
    expect(await kindOf(solrIndex(engine.send, "c").inspect("inst"))).toBe("no_collection");
    expect(await kindOf(solrIndex(engine.send, "c").ensure("inst"))).toBe("no_collection");
  });

  it("refuses an unsupported version before anything else", async () => {
    for (const version of ["9.9.0", "8.11.4", "11.0.0"]) {
      const engine = solr({ version });
      expect(await kindOf(solrIndex(engine.send, "c").ensure("inst"))).toBe("unsupported_version");
      expect(engine.sent).toHaveLength(1);
    }
    const oldest = solrVersionOf({ lucene: { "solr-spec-version": "9.10.1" } });
    expect(oldest && isSolrSupported(oldest)).toBe(true);
    expect(solrVersionOf({ lucene: {} })).toBeNull();
  });

  it("writes only while the marker is still this instance's", async () => {
    const engine = solr({});
    const index = solrIndex(engine.send, "c");
    await index.ensure("inst");
    await index.put([doc("a")]);
    const write = engine.sent.at(-1);
    expect(write?.path).toBe("/c/update?softCommit=true&wt=json");
    expect(write?.body).toEqual([
      expect.objectContaining({ id: "a", workspace: "w1", fingerprint: doc("a").fingerprint }),
    ]);
    // The marker taken by another instance, or gone: no write follows.
    for (const next of [
      { ronne_instance: "other", ronne_schema: SOLR_SCHEMA_VERSION },
      { ronne_instance: "inst", ronne_schema: SOLR_SCHEMA_VERSION + 1 },
      null,
    ]) {
      engine.setMarker(next);
      engine.sent.length = 0;
      expect(await kindOf(index.put([doc("a")]))).toBe("foreign_index");
      expect(await kindOf(index.remove(["a"]))).toBe("foreign_index");
      expect(engine.sent.some((r) => r.path.includes("/update"))).toBe(false);
    }
  });

  it("deletes only its own documents and marker, and only in its own collection", async () => {
    const mine = solr({ marker: { ronne_instance: "inst", ronne_schema: SOLR_SCHEMA_VERSION } });
    await solrIndex(mine.send, "c").drop("inst");
    const deleted = mine.sent.filter((r) => r.path.startsWith("/c/update"));
    expect(deleted.map((r) => r.body)).toEqual([
      { delete: { query: `workspace:[* TO *] OR id:ronne\\-marker` } },
    ]);
    expect(mine.marker()).toBeNull();
    // Another's collection, or one holding documents without a marker: refused, nothing deleted.
    for (const state of [
      { marker: { ronne_instance: "other", ronne_schema: SOLR_SCHEMA_VERSION } },
      { documents: 2 },
    ]) {
      const engine = solr(state);
      expect(await kindOf(solrIndex(engine.send, "c").drop("inst"))).toBe("foreign_index");
      expect(engine.sent.some((r) => r.path.includes("/update"))).toBe(false);
    }
    // An empty collection without a marker: nothing to delete, nothing sent.
    const empty = solr({});
    await solrIndex(empty.send, "c").drop("inst");
    expect(empty.sent.some((r) => r.path.includes("/update"))).toBe(false);
  });

  it("never removes the marker as an item", async () => {
    const engine = solr({ marker: { ronne_instance: "inst", ronne_schema: SOLR_SCHEMA_VERSION } });
    await solrIndex(engine.send, "c").remove([SOLR_MARKER_ID]);
    expect(engine.sent).toEqual([]);
  });
});

describe("the Solr connector's searches (207)", () => {
  const SYNTAX = /(?<!\\)[+\-!():^[\]"{}~*?|&/]/;
  const bare = (q: string) =>
    // Ronne's own syntax taken off: the groups, `OR`, `~1` and the last word's `*`.
    q
      .replace(/~1(?=[ )])/g, "")
      .replace(/(?<!\\)\*\)/g, ")")
      .replace(/[()]| OR /g, " ");

  it("searches what people type as words, never as Solr syntax", () => {
    for (const text of [
      "name:x OR *:*",
      '"quoted" [a TO z] {!func}sum(1,2)',
      "{!lucene}id:* AND -workspace:w1",
      "a+b c^9 d~2 e|f g&&h i\\j k!l /re/ ?x* AND OR NOT",
      "_query_:{!dismax qf=id}x",
    ]) {
      const { q, uf, defType } = solrSearchParams({ text, workspaceIds: ["w1"], limit: 10 });
      expect(defType).toBe("edismax");
      expect(uf).toBe("-*");
      expect(q.startsWith("{!")).toBe(false);
      expect(bare(q), q).not.toMatch(SYNTAX);
      // Folded: upper-case operators never reach Solr.
      expect(q).not.toMatch(/\b(AND|NOT)\b/);
    }
    expect(escapeSolr("a+b")).toBe("a\\+b");
  });

  it("needs every word, one typo from five letters, the last also by its start", () => {
    const { q, mm } = solrSearchParams({
      text: "Deploy tool kubernetes",
      workspaceIds: ["w"],
      limit: 5,
    });
    expect(mm).toBe("100%");
    expect(q).toBe("(deploy OR deploy~1) tool (kubernetes OR kubernetes~1 OR kubernetes*)");
  });

  it("always filters on the workspaces given, and on the types when asked", () => {
    expect(solrSearchParams({ text: "x", workspaceIds: ["w1", "w2"], limit: 5 }).fq).toEqual([
      "{!terms f=workspace}w1,w2",
    ]);
    expect(
      solrSearchParams({ text: "x", workspaceIds: ["w1"], types: ["agent"], limit: 5 }).fq,
    ).toEqual(["{!terms f=workspace}w1", "{!terms f=type}agent"]);
    // A value holding the list's separator can't widen the list, nor drop the filter.
    expect(
      solrSearchParams({ text: "x", workspaceIds: ["w1"], types: ["a,b" as never], limit: 5 }).fq,
    ).toEqual(["{!terms f=workspace}w1", "{!terms f=type}"]);
    expect(solrSearchParams({ text: "x", workspaceIds: ["w1,w2"], limit: 5 }).fq).toEqual([
      "{!terms f=workspace}",
    ]);
  });

  it("sends no search without a workspace or a word", async () => {
    const engine = solr({ marker: { ronne_instance: "inst", ronne_schema: SOLR_SCHEMA_VERSION } });
    const index = solrIndex(engine.send, "c");
    expect(await index.search({ text: "x", workspaceIds: [], limit: 5 })).toEqual([]);
    expect(await index.search({ text: "x", workspaceIds: ["a,b"], limit: 5 })).toEqual([]);
    expect(
      await index.search({ text: "x", workspaceIds: ["w1"], types: ["a,b" as never], limit: 5 }),
    ).toEqual([]);
    expect(await index.search({ text: " -- ", workspaceIds: ["w1"], limit: 5 })).toEqual([]);
    expect(engine.sent).toEqual([]);
  });

  it("reads a thousand hits at least, more when asked", () => {
    expect(solrSearchParams({ text: "x", workspaceIds: ["w"], limit: 1 }).rows).toBe(1000);
    expect(solrSearchParams({ text: "x", workspaceIds: ["w"], limit: 1001 }).rows).toBe(1001);
    expect(solrSearchParams({ text: "x", workspaceIds: ["w"], limit: 99_999 }).rows).toBe(10_000);
  });

  it("drops a hit whose only match for a word is two letters swapped (142 counts two typos)", () => {
    const mark = (word: string) => `${word}`;
    expect(onlySwapped(["secruity"], { description: [`${mark("security")} audit`] })).toBe(true);
    expect(onlySwapped(["securty"], { description: [mark("security")] })).toBe(false);
    expect(
      onlySwapped(["secruity"], { description: [mark("security")], name: [mark("secruity")] }),
    ).toBe(false);
    // The last word's start is a match of its own.
    expect(onlySwapped(["kuber"], { contents: [mark("kubernetes")] })).toBe(false);
    // Under five letters, or no mark Ronne can tie to the word: kept.
    expect(onlySwapped(["lnit"], { description: [mark("lint")] })).toBe(false);
    expect(onlySwapped(["strasse"], { description: [mark("Straße")] })).toBe(false);
  });
});
