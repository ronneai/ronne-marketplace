import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { SEARCH_LEASE_MS } from "../models/search-state";
import { kyselySearchStateRepository } from "./kysely-search-state-repository";

// Runs on the database in TEST_DATABASE_URL (in-memory SQLite by default; 004 runs all of them).
let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

const at = (ms: number) => new Date(Date.UTC(2026, 11, 4, 12) + ms);
const indexed = (revision: number) => ({
  engine: "opensearch" as const,
  indexName: "ronne-test",
  revision,
});

describe("search_state (205)", () => {
  it("starts on the built-in engine, with no index, revision, holder or error", async () => {
    const state = await kyselySearchStateRepository(t.db, t.dialect).read();
    expect(state).toMatchObject({
      engine: "builtin",
      indexName: null,
      revision: null,
      holder: null,
      leaseExpiresAt: null,
      lastErrorKind: null,
      lastErrorAt: null,
    });
    expect(state.updatedAt).toBeInstanceOf(Date);
  });
});

describe("the shared index's lease (205)", () => {
  it("lets one holder take it, renew it and record what it indexed", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    expect(await repo.takeLease("a", at(0))).toBe(true);
    expect((await repo.read()).leaseExpiresAt?.getTime()).toBe(at(SEARCH_LEASE_MS).getTime());
    // Renewed before it passes: held until 30 s after the renewal.
    expect(await repo.takeLease("a", at(20_000))).toBe(true);
    expect((await repo.read()).leaseExpiresAt?.getTime()).toBe(
      at(20_000 + SEARCH_LEASE_MS).getTime(),
    );
    expect(await repo.recordIndexed("a", at(21_000), indexed(7))).toBe(true);
    expect(await repo.read()).toMatchObject({
      engine: "opensearch",
      indexName: "ronne-test",
      revision: 7,
      holder: "a",
    });
    expect((await repo.read()).updatedAt.getTime()).toBe(at(21_000).getTime());
  });

  it("gives it to exactly one of two processes taking it at once", async () => {
    for (let round = 0; round < 20; round++) {
      await t.db
        .updateTable("search_state")
        .set({ holder: null, lease_expires_at: null })
        .execute();
      // Two repositories, as two processes would have; on a server database, two connections.
      const one = kyselySearchStateRepository(t.db, t.dialect);
      const two = kyselySearchStateRepository(t.db, t.dialect);
      const won = await Promise.all([one.takeLease("a", at(0)), two.takeLease("b", at(0))]);
      expect(won.filter(Boolean)).toHaveLength(1);
      const holder = (await one.read()).holder;
      expect(holder).toBe(won[0] ? "a" : "b");
    }
  });

  it("keeps it from another holder until it passes, then lets that one take it", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    expect(await repo.takeLease("a", at(0))).toBe(true);
    expect(await repo.takeLease("b", at(1_000))).toBe(false);
    expect(await repo.takeLease("b", at(SEARCH_LEASE_MS - 1))).toBe(false);
    // "a" stopped renewing: at the moment its lease ends, "b" takes it.
    expect(await repo.takeLease("b", at(SEARCH_LEASE_MS))).toBe(true);
    expect((await repo.read()).holder).toBe("b");
  });

  it("goes on from the revision the last holder recorded", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    await repo.takeLease("a", at(0));
    await repo.recordIndexed("a", at(1_000), indexed(41));
    expect(await repo.takeLease("b", at(SEARCH_LEASE_MS + 1))).toBe(true);
    expect((await repo.read()).revision).toBe(41);
  });

  it("stops a holder that lost it from recording, renewing or releasing", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    await repo.takeLease("a", at(0));
    await repo.recordIndexed("a", at(1_000), indexed(5));
    await repo.takeLease("b", at(SEARCH_LEASE_MS + 1));
    await repo.recordIndexed("b", at(SEARCH_LEASE_MS + 2), indexed(6));
    // "a" comes back late, after its batches: nothing it says is kept.
    expect(await repo.recordIndexed("a", at(SEARCH_LEASE_MS + 3), indexed(99))).toBe(false);
    expect(await repo.takeLease("a", at(SEARCH_LEASE_MS + 3))).toBe(false);
    await repo.releaseLease("a");
    expect(await repo.read()).toMatchObject({ holder: "b", revision: 6 });
  });

  it("stops a holder whose lease passed from recording, even with no one else holding it", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    await repo.takeLease("a", at(0));
    expect(await repo.recordIndexed("a", at(SEARCH_LEASE_MS), indexed(3))).toBe(false);
    expect((await repo.read()).revision).toBeNull();
    // It renews, then records: it held the lease again with no one between.
    expect(await repo.takeLease("a", at(SEARCH_LEASE_MS))).toBe(true);
    expect(await repo.recordIndexed("a", at(SEARCH_LEASE_MS + 1), indexed(3))).toBe(true);
  });

  it("lets only its holder give it up, comparing the holder exactly (witness, task 3)", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    await repo.takeLease("a", at(0));
    // MySQL's collation would match these in SQL.
    for (const other of ["A", "a ", "b"]) await repo.releaseLease(other);
    expect((await repo.read()).holder).toBe("a");
  });

  it("lets a holder give it up, so another needn't wait", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    await repo.takeLease("a", at(0));
    await repo.releaseLease("a");
    expect(await repo.read()).toMatchObject({ holder: null, leaseExpiresAt: null });
    expect(await repo.takeLease("b", at(1))).toBe(true);
  });

  it("records the last error's kind and time, whoever holds the lease", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    await repo.recordError("credentials", at(5));
    const state = await repo.read();
    expect(state.lastErrorKind).toBe("credentials");
    expect(state.lastErrorAt?.getTime()).toBe(at(5).getTime());
  });
});

describe("Rebuild (205)", () => {
  it("forgets the external index's revision, and does nothing while Built-in answers", async () => {
    const repo = kyselySearchStateRepository(t.db, t.dialect);
    expect(await repo.requestRebuild(at(1))).toBe(false);
    expect((await repo.read()).engine).toBe("builtin");
    await repo.takeLease("a", at(2));
    await repo.recordIndexed("a", at(3), indexed(9));
    expect(await repo.requestRebuild(at(4))).toBe(true);
    const state = await repo.read();
    expect(state).toMatchObject({ engine: indexed(9).engine, indexName: indexed(9).indexName });
    expect(state.revision).toBeNull();
    expect(state.updatedAt.getTime()).toBe(at(4).getTime());
  });
});
