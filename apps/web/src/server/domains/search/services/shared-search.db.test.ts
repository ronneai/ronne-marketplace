import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toDbDate } from "../../../db/dates";
import { newId } from "../../../db/ids";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import type { Logger } from "../../../log";
import { createRoot } from "../../identity/actions/root-account";
import { seedReleasedItem, seedUser, seedWorkspace } from "../../shelves/repositories/test-seed";
import { type Viewer, visibleWorkspaces } from "../../workspaces/models/viewer";
import { GLOBAL_WORKSPACE_ID, type WorkspaceVisibility } from "../../workspaces/models/workspace";
import {
  type ExternalSearchIndex,
  SearchEngineFailure,
  type SearchFailureKind,
} from "../models/external-search";
import { fakeSearchIndex } from "../repositories/fake-search-index";
import { kyselySearchSourceRepository } from "../repositories/kysely-search-source-repository";
import { kyselySearchStateRepository } from "../repositories/kysely-search-state-repository";
import { kyselySearchViewRepository } from "../repositories/kysely-search-view-repository";
import { miniSearchIndex } from "../repositories/minisearch-index";
import { doc } from "../repositories/search-index-contract";
import {
  keepEverythingCurrent,
  matchedIdsByType,
  newSearchState,
  type SearchDeps,
  searchItems,
} from "./search";
import {
  type ChosenEngine,
  dropChosenIndex,
  newSharedSearchState,
  rebuildSearchIndex,
  SEARCH_RECHECK_MS,
  SHARED_RETRY_MS,
  type SharedSearchDeps,
  searchEngineStatus,
  testSearchConnection,
} from "./shared-search";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
let root: string;
let clock: number;
let lines: { event: string; fields: Record<string, unknown> }[];
let chosen: ChosenEngine;

const log: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  event: (event, fields = {}) => {
    lines.push({ event, fields: fields as Record<string, unknown> });
  },
  child: () => log,
};

beforeEach(async () => {
  t = await createTestDb();
  ({ id: root } = await createRoot(t.db, t.dialect, {
    email: "root@example.com",
    name: "Root",
    password: "correct horse battery",
  }));
  clock = 1_000_000;
  lines = [];
  chosen = { engine: "builtin" };
});
afterEach(() => t.cleanup());

/** An external engine's index, as a connector would give it, that a test can make misbehave. */
const externalEngine = () => {
  const inner = fakeSearchIndex("shared");
  const ctl = {
    ensured: 0,
    dropped: 0,
    /** The instance each drop was for (207: a connector refuses another's collection). */
    droppedFor: [] as string[],
    owner: null as string | null,
    searches: 0,
    failPut: null as SearchFailureKind | null,
    failSearch: null as SearchFailureKind | null,
    slowMs: 0,
    onPut: null as (() => void) | null,
    onRemove: null as (() => Promise<void>) | null,
    connectMs: 0,
  };
  const index: ExternalSearchIndex = {
    kind: "shared",
    supports: { snippets: false },
    ensure: async (instanceId) => {
      if (ctl.owner !== null && ctl.owner !== instanceId)
        throw new SearchEngineFailure("foreign_index");
      ctl.owner = instanceId;
      ctl.ensured += 1;
    },
    drop: async (instanceId) => {
      ctl.dropped += 1;
      ctl.droppedFor.push(instanceId);
      inner.documents.clear();
    },
    inspect: async (instanceId) => ({
      version: "2.19.0",
      supported: true,
      index: ctl.owner === null ? "missing" : ctl.owner === instanceId ? "ours" : "foreign",
    }),
    stats: () => inner.stats(),
    fingerprints: () => inner.fingerprints(),
    put: async (documents) => {
      ctl.onPut?.();
      if (ctl.failPut) throw new SearchEngineFailure(ctl.failPut);
      await inner.put(documents);
    },
    remove: async (ids) => {
      await ctl.onRemove?.();
      await inner.remove(ids);
    },
    search: async (query) => {
      ctl.searches += 1;
      if (ctl.slowMs) await new Promise((resolve) => setTimeout(resolve, ctl.slowMs));
      if (ctl.failSearch) throw new SearchEngineFailure(ctl.failSearch);
      return inner.search(query);
    },
  };
  return { index, ctl, documents: inner.documents };
};

const opensearch = (
  index: ExternalSearchIndex,
  key = "ronne-test@abc",
  connectMs = () => 0,
): ChosenEngine => ({
  engine: "opensearch",
  key,
  connect: async () => {
    const ms = connectMs();
    if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
    return index;
  },
});

const depsWith = (
  options: Partial<Pick<SharedSearchDeps, "builtinFallback" | "holder">> = {},
): SearchDeps & { external: SharedSearchDeps } => ({
  state: newSearchState(),
  source: kyselySearchSourceRepository(t.db),
  createIndex: miniSearchIndex,
  log,
  now: () => clock,
  external: {
    shared: newSharedSearchState(),
    chosen: async () => chosen,
    stateRepo: kyselySearchStateRepository(t.db, t.dialect),
    holder: options.holder ?? "process-1",
    builtinFallback: options.builtinFallback ?? true,
    timeoutMs: 50,
  },
});

/** Waits for what a search started in the background: the built-in build and the holder's turn. */
const settle = async (deps: SearchDeps & { external: SharedSearchDeps }) => {
  for (let i = 0; i < 5; i++) {
    await deps.state.running;
    await deps.external.shared.running;
  }
};

const viewerOf = async (
  user: { id: string; role: "user" | "root" } | null,
  memberOf: string[] = [],
): Promise<Viewer> => {
  const rows = await t.db.selectFrom("workspaces").select(["id", "visibility"]).execute();
  return visibleWorkspaces(
    user && {
      id: user.id,
      role: user.role,
      workspaces: Object.fromEntries(memberOf.map((id) => [id, "user" as const])),
    },
    rows.map((row) => ({ id: row.id, visibility: row.visibility as WorkspaceVisibility })),
  );
};

const scope = async (name: string, workspaceId: string) => {
  await t.db
    .insertInto("scopes")
    .values({
      id: newId(),
      name,
      description: "",
      created_by: null,
      created_at: toDbDate(new Date(), t.dialect),
      workspace_id: workspaceId,
    })
    .execute();
};

/** A public item and a private workspace's item, and a user in neither workspace. */
const seed = async () => {
  const vic = await seedUser(t, "Vic");
  const lab = await seedWorkspace(t, "lab", "private");
  await scope("team", GLOBAL_WORKSPACE_ID);
  await scope("secret", lab);
  const shared = (await seedReleasedItem(t, "team", "deploy-shared", root)).itemId;
  const labItem = (await seedReleasedItem(t, "secret", "deploy-lab", root)).itemId;
  return { vic, lab, shared, labItem };
};

const search = async (deps: SearchDeps, q = "deploy", viewer?: Viewer) =>
  searchItems(
    deps,
    kyselySearchViewRepository(
      t.db,
      t.dialect,
      viewer ?? (await viewerOf({ id: root, role: "root" })),
    ),
    { q },
  );
const ids = async (deps: SearchDeps, q = "deploy", viewer?: Viewer) => {
  const answer = await search(deps, q, viewer);
  if (answer.status !== "ready") throw new Error("not ready");
  return answer.hits.map((hit) => hit.id).sort();
};

const stateNow = () => kyselySearchStateRepository(t.db, t.dialect).read();
const events = (name: string) => lines.filter((line) => line.event === name);

/** Built-in built, then the external engine chosen and built: the external one answering. */
const switched = async () => {
  const s = await seed();
  const engine = externalEngine();
  const deps = depsWith();
  await search(deps);
  await settle(deps);
  chosen = opensearch(engine.index);
  await search(deps);
  await settle(deps);
  return { s, engine, deps };
};

describe("switching to an external engine (205)", () => {
  it("builds the new index in the background while the current engine answers, then switches", async () => {
    const s = await seed();
    const engine = externalEngine();
    const deps = depsWith();
    expect((await search(deps)).status).toBe("building");
    await settle(deps);
    chosen = opensearch(engine.index);
    // The built-in engine answers while the external index is built.
    expect(await ids(deps)).toEqual([s.shared, s.labItem].sort());
    expect(engine.ctl.searches).toBe(0);
    await settle(deps);
    expect(engine.documents.size).toBe(2);
    expect(engine.ctl.owner).not.toBeNull();
    expect(await stateNow()).toMatchObject({
      engine: "opensearch",
      indexName: "ronne-test@abc",
      holder: null,
    });
    expect((await stateNow()).revision).not.toBeNull();
    // Now the external engine answers, and every hit is still read again in the database.
    expect(await ids(deps)).toEqual([s.shared, s.labItem].sort());
    expect(engine.ctl.searches).toBe(1);
    expect(events("search.switched")).toEqual([
      { event: "search.switched", fields: { engine: "opensearch" } },
    ]);
  });

  it("keeps the current engine when the build fails, records why, and tries again a minute later", async () => {
    const s = await seed();
    const engine = externalEngine();
    const deps = depsWith();
    await search(deps);
    await settle(deps);
    engine.ctl.failPut = "unauthorized";
    chosen = opensearch(engine.index);
    await search(deps);
    await settle(deps);
    expect(await stateNow()).toMatchObject({ engine: "builtin", lastErrorKind: "unauthorized" });
    expect(events("search.shared_failed")).toEqual([
      { event: "search.shared_failed", fields: { engine: "opensearch", kind: "unauthorized" } },
    ]);
    // Within the minute: no new try, the built-in engine answering.
    expect(await ids(deps)).toEqual([s.shared, s.labItem].sort());
    await settle(deps);
    expect(engine.ctl.ensured).toBe(1);
    // A minute later, the credentials fixed: it switches.
    engine.ctl.failPut = null;
    clock += SHARED_RETRY_MS;
    await search(deps);
    await settle(deps);
    expect((await stateNow()).engine).toBe("opensearch");
  });

  it("stops a build when root chooses another engine meanwhile, recording nothing", async () => {
    await seed();
    const engine = externalEngine();
    const deps = depsWith();
    await search(deps);
    await settle(deps);
    chosen = opensearch(engine.index);
    engine.ctl.onPut = () => {
      chosen = { engine: "builtin" };
    };
    await search(deps);
    await settle(deps);
    expect(await stateNow()).toMatchObject({ engine: "builtin", revision: null, holder: null });
    expect(events("search.build_cancelled")).toHaveLength(1);
    expect(events("search.shared_failed")).toEqual([]);
  });

  it("refuses an index that holds another Ronne's, keeping the current engine", async () => {
    await seed();
    const engine = externalEngine();
    engine.ctl.owner = "another-instance";
    const deps = depsWith();
    chosen = opensearch(engine.index);
    await search(deps);
    await settle(deps);
    expect(await stateNow()).toMatchObject({ engine: "builtin", lastErrorKind: "foreign_index" });
    expect(engine.documents.size).toBe(0);
  });

  it("records no build whose index stopped being Ronne's during it (206, witness task 3)", async () => {
    await seed();
    const engine = externalEngine();
    const deps = depsWith();
    chosen = opensearch(engine.index);
    // Deleted mid-build, and created again by the engine's next write, with no marker.
    engine.ctl.onPut = () => {
      engine.ctl.owner = "nobody";
    };
    await search(deps);
    await settle(deps);
    expect(await stateNow()).toMatchObject({
      engine: "builtin",
      revision: null,
      lastErrorKind: "foreign_index",
    });
  });

  it("answers from Built-in at once when root switches back, leaving the external index", async () => {
    const { s, engine, deps } = await switched();
    chosen = { engine: "builtin" };
    expect(await ids(deps)).toEqual([s.shared, s.labItem].sort());
    expect(engine.ctl.searches).toBe(0);
    await settle(deps);
    expect(await stateNow()).toMatchObject({ engine: "builtin", indexName: null, revision: null });
    expect(engine.documents.size).toBe(2);
    expect(events("search.switched").map((line) => line.fields.engine)).toEqual([
      "opensearch",
      "builtin",
    ]);
  });

  it("builds again from nothing for a new address, never trusting the old index", async () => {
    const { engine, deps } = await switched();
    const moved = externalEngine();
    chosen = opensearch(moved.index, "ronne-test@moved");
    // The old index isn't asked: it's another address's.
    await search(deps);
    expect(engine.ctl.searches).toBe(0);
    await settle(deps);
    expect(moved.documents.size).toBe(2);
    expect((await stateNow()).indexName).toBe("ronne-test@moved");
  });
});

describe("falling back (205)", () => {
  it("answers with the built-in engine when the external one errors, warning once a minute", async () => {
    const { s, engine, deps } = await switched();
    engine.ctl.failSearch = "unreachable";
    expect(await ids(deps, "deploy")).toEqual([s.shared, s.labItem].sort());
    expect(await ids(deps, "deploy-sh")).toEqual([s.shared]);
    expect(events("search.fallback")).toEqual([
      {
        event: "search.fallback",
        fields: { engine: "opensearch", reason: "unreachable", to: "builtin" },
      },
    ]);
    expect(deps.external.shared.fallbacks).toBe(2);
    // Never the query.
    expect(JSON.stringify(lines)).not.toContain("deploy-sh");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect((await stateNow()).lastErrorKind).toBe("unreachable");
    clock += 60_000;
    await search(deps);
    expect(events("search.fallback")).toHaveLength(2);
  });

  it("answers with the built-in engine when the external one is slow", async () => {
    const { s, engine, deps } = await switched();
    engine.ctl.slowMs = 300;
    expect(await ids(deps)).toEqual([s.shared, s.labItem].sort());
    expect(events("search.fallback")[0]?.fields.reason).toBe("timeout");
  });

  it("falls back when connecting (the address's DNS lookup) is slow too", async () => {
    await seed();
    const engine = externalEngine();
    const deps = depsWith();
    await search(deps);
    await settle(deps);
    chosen = opensearch(engine.index, "ronne-test@abc", () => engine.ctl.connectMs);
    await search(deps);
    await settle(deps);
    engine.ctl.connectMs = 400;
    clock += 60_000;
    const started = Date.now();
    expect((await search(deps)).status).toBe("ready");
    expect(Date.now() - started).toBeLessThan(300);
    expect(events("search.fallback")[0]?.fields.reason).toBe("timeout");
  });

  it("carries the built-in index's revision when it answered, so cursors don't cross engines", async () => {
    const { engine, deps } = await switched();
    const viaExternal = await search(deps);
    engine.ctl.failSearch = "unreachable";
    const viaBuiltin = await search(deps);
    if (viaExternal.status !== "ready" || viaBuiltin.status !== "ready")
      throw new Error("not ready");
    expect(viaBuiltin.revision).toEqual(deps.state.revision);
    expect(viaExternal.revision.instance).not.toBe(viaBuiltin.revision.instance);
  });

  it("asks a failing engine once per catalogue page: its hits, then its type counts", async () => {
    const { s, engine, deps } = await switched();
    engine.ctl.slowMs = 300;
    const viewer = await viewerOf({ id: root, role: "root" });
    expect(await ids(deps, "deploy", viewer)).toEqual([s.shared, s.labItem].sort());
    const counts = await matchedIdsByType(
      deps,
      kyselySearchViewRepository(t.db, t.dialect, viewer),
      { q: "deploy" },
      ["skill", "agent", "rule"],
    );
    expect(counts).toEqual({ status: "ready", ids: expect.arrayContaining([s.shared]) });
    expect(engine.ctl.searches).toBe(1);
  });

  it("asks a failing engine once per request, the type counts included", async () => {
    const { s, engine, deps } = await switched();
    engine.ctl.failSearch = "unreachable";
    const viewer = await viewerOf({ id: root, role: "root" });
    const answer = await matchedIdsByType(
      deps,
      kyselySearchViewRepository(t.db, t.dialect, viewer),
      { q: "deploy" },
      ["skill", "agent", "rule"],
    );
    expect(answer).toEqual({ status: "ready", ids: expect.arrayContaining([s.shared]) });
    expect(engine.ctl.searches).toBe(1);
  });

  it("falls back to LIKE with RONNE_SEARCH_BUILTIN_FALLBACK=off, keeping no built-in index", async () => {
    await seed();
    const engine = externalEngine();
    const deps = depsWith({ builtinFallback: false });
    await search(deps);
    await settle(deps);
    chosen = opensearch(engine.index);
    await search(deps);
    await settle(deps);
    expect((await search(deps)).status).toBe("ready");
    expect(deps.state.index).toBeNull();
    engine.ctl.failSearch = "unreachable";
    expect(await search(deps)).toEqual({ status: "building" });
    expect(events("search.fallback")[0]?.fields.to).toBe("like");
    // A process starting then builds no built-in index (witness, task 6).
    engine.ctl.failSearch = null;
    const restarted = depsWith({ builtinFallback: false, holder: "process-2" });
    await keepEverythingCurrent(restarted);
    expect(restarted.state.index).toBeNull();
    expect(restarted.state.running).toBeNull();
  });
});

describe("keeping the shared index current (205)", () => {
  it("updates it when the catalogue changes, one process at a time", async () => {
    const { engine, deps } = await switched();
    await scope("ops", GLOBAL_WORKSPACE_ID);
    const added = (await seedReleasedItem(t, "ops", "deploy-ops", root)).itemId;
    // Another process holds the lease: this one waits.
    await kyselySearchStateRepository(t.db, t.dialect).takeLease("process-2", new Date(clock));
    await search(deps);
    await settle(deps);
    expect(engine.documents.has(added)).toBe(false);
    // Its lease passes; after a moment this process takes it and updates.
    clock += 30_001;
    await search(deps);
    await settle(deps);
    expect(engine.documents.has(added)).toBe(true);
    expect(await ids(deps, "deploy-ops")).toEqual([added]);
  });

  it("renews the lease before each batch, so a long build keeps it", async () => {
    await seed();
    const engine = externalEngine();
    // Something to remove: a second write after the put, in the same build.
    engine.documents.set("ghost", doc("ghost"));
    const deps = depsWith();
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    let taken: boolean | null = null;
    engine.ctl.onPut = () => {
      clock += 20_000;
    };
    engine.ctl.onRemove = async () => {
      clock += 20_000;
      // 40 s after the build took the lease: renewed before this batch, so still held.
      taken = await repo.takeLease("process-2", new Date(clock));
    };
    chosen = opensearch(engine.index);
    await search(deps);
    await settle(deps);
    expect(taken).toBe(false);
    expect((await stateNow()).engine).toBe("opensearch");
  });

  it("refills an index emptied from outside at the next full comparison", async () => {
    const { s, engine, deps } = await switched();
    engine.documents.clear();
    expect(await ids(deps)).toEqual([]);
    clock += SEARCH_RECHECK_MS;
    await search(deps);
    await settle(deps);
    expect(await ids(deps)).toEqual([s.shared, s.labItem].sort());
  });

  it("compares every fingerprint once after a process starts, as after a restore", async () => {
    const { engine } = await switched();
    // What a restore leaves: the revisions equal, the index holding something the database doesn't.
    engine.documents.set("ghost", doc("ghost", { name: "@team/deploy-ghost" }));
    const fresh = depsWith({ holder: "process-2" });
    await search(fresh);
    await settle(fresh);
    expect(engine.documents.has("ghost")).toBe(false);
  });

  it("shows nothing a stale or forged index holds that the database wouldn't", async () => {
    const { s, engine, deps } = await switched();
    // The lab's item as if public, and an item that doesn't exist.
    engine.documents.set(
      s.labItem,
      doc(s.labItem, { name: "@secret/deploy-lab", workspaceId: GLOBAL_WORKSPACE_ID }),
    );
    engine.documents.set("ghost", doc("ghost", { name: "@team/deploy-ghost" }));
    const vic = await viewerOf({ id: s.vic, role: "user" });
    expect(await ids(deps, "deploy", vic)).toEqual([s.shared]);
    expect(engine.ctl.searches).toBe(1);
  });
});

describe("the Search tab's status and actions (205)", () => {
  it("says what answers, what's built, how many items and the last error, never a body", async () => {
    const s = await seed();
    const engine = externalEngine();
    const deps = depsWith();
    await search(deps);
    await settle(deps);
    expect(await searchEngineStatus(deps, deps.external)).toMatchObject({
      chosen: "builtin",
      answering: "builtin",
      building: false,
      documents: 2,
      lastError: null,
      builtinFallback: true,
    });
    engine.ctl.failPut = "unauthorized";
    chosen = opensearch(engine.index);
    await search(deps);
    await settle(deps);
    const failing = await searchEngineStatus(deps, deps.external);
    expect(failing).toMatchObject({
      chosen: "opensearch",
      answering: "builtin",
      building: true,
      progress: null,
      lastError: { kind: "unauthorized" },
    });
    engine.ctl.failPut = null;
    clock += SHARED_RETRY_MS;
    await search(deps);
    await settle(deps);
    const built = await searchEngineStatus(deps, deps.external);
    expect(built).toMatchObject({ chosen: "opensearch", answering: "opensearch", building: false });
    expect(built.documents).toBe(2);
    expect(built.bytes).toBeGreaterThan(0);
    expect(built.revision).toBe((await stateNow()).revision);
    expect(s.shared).toBeTruthy();
  });

  it("tests the connection: the version, whether it's supported, whose index", async () => {
    await seed();
    const engine = externalEngine();
    const deps = depsWith();
    expect(await testSearchConnection(deps, deps.external)).toEqual({ ok: false, kind: "builtin" });
    chosen = opensearch(engine.index);
    expect(await testSearchConnection(deps, deps.external)).toEqual({
      ok: true,
      version: "2.19.0",
      supported: true,
      index: "missing",
    });
    engine.ctl.owner = "another-instance";
    expect(await testSearchConnection(deps, deps.external)).toMatchObject({ index: "foreign" });
    chosen = {
      engine: "solr",
      key: "x@y",
      connect: async () => {
        throw new SearchEngineFailure("no_connector");
      },
    };
    expect(await testSearchConnection(deps, deps.external)).toEqual({
      ok: false,
      kind: "no_connector",
    });
  });

  it("rebuilds from the database: dropped, built again, Built-in answering meanwhile", async () => {
    const { s, engine, deps } = await switched();
    engine.documents.set("ghost", doc("ghost", { name: "@team/deploy-ghost" }));
    expect(await rebuildSearchIndex(deps, deps.external)).toBe(true);
    expect((await searchEngineStatus(deps, deps.external)).building).toBe(true);
    // The next search starts it; Built-in answers this one.
    expect(await ids(deps)).toEqual([s.shared, s.labItem].sort());
    expect(engine.ctl.searches).toBe(0);
    await settle(deps);
    expect(engine.ctl.dropped).toBe(1);
    // For this instance, the one the marker names (witness, 207 task 3).
    expect(engine.ctl.droppedFor).toEqual([(await deps.source.revision()).instance]);
    expect([...engine.documents.keys()].sort()).toEqual([s.shared, s.labItem].sort());
    expect((await searchEngineStatus(deps, deps.external)).answering).toBe("opensearch");
    // Nothing to rebuild while Built-in answers.
    chosen = { engine: "builtin" };
    await search(deps);
    await settle(deps);
    expect(await rebuildSearchIndex(deps, deps.external)).toBe(false);
  });

  it("deletes the chosen engine's index, and does nothing for Built-in", async () => {
    const { engine, deps } = await switched();
    await dropChosenIndex(deps, deps.external);
    expect(engine.documents.size).toBe(0);
    expect(engine.ctl.droppedFor).toEqual([(await deps.source.revision()).instance]);
    chosen = { engine: "builtin" };
    await dropChosenIndex(deps, deps.external);
    expect(engine.ctl.dropped).toBe(1);
  });

  it("audits a rebuild asked for and a delete done, with the engine, and nothing else (210)", async () => {
    const { deps } = await switched();
    const events: [string, unknown][] = [];
    const audit = async (action: string, metadata: unknown) => {
      events.push([action, metadata]);
    };
    expect(await rebuildSearchIndex(deps, deps.external, audit)).toBe(true);
    await dropChosenIndex(deps, deps.external, audit);
    expect(events).toEqual([
      ["settings.search_index_rebuilt", { engine: "opensearch" }],
      ["settings.search_index_deleted", { engine: "opensearch" }],
    ]);
    // A delete the engine refused changed nothing: no event.
    chosen = {
      engine: "solr",
      key: "x@y",
      connect: async () => {
        throw new SearchEngineFailure("unreachable");
      },
    };
    await expect(dropChosenIndex(deps, deps.external, audit)).rejects.toThrow(SearchEngineFailure);
    // Built-in: nothing to rebuild or delete, nothing recorded.
    chosen = { engine: "builtin" };
    await dropChosenIndex(deps, deps.external, audit);
    await search(deps);
    await settle(deps);
    expect(await rebuildSearchIndex(deps, deps.external, audit)).toBe(false);
    expect(events).toHaveLength(2);
  });

  it("shows no last update for a state kept from before its time was recorded (a dev reload)", async () => {
    await seed();
    const deps = depsWith();
    await search(deps);
    await settle(deps);
    expect((await searchEngineStatus(deps, deps.external)).updatedAt).not.toBeNull();
    (deps.state as { updatedAt?: number | null }).updatedAt = undefined;
    expect((await searchEngineStatus(deps, deps.external)).updatedAt).toBeNull();
  });
});
