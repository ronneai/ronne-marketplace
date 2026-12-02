import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrations } from "../../../db/migrations";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { kyselyItemRepository } from "../../items/repositories/kysely-item-repository";
import { seedItem, seedUser } from "../../shelves/repositories/test-seed";
import { UNFILTERED } from "../../workspaces/models/viewer";
import { kyselySystemRepository } from "./kysely-system-repository";

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.cleanup());

const repo = () => kyselySystemRepository(t.db, t.dialect);

const publish = async (name: string, size: number, by: string) => {
  const itemId = await seedItem(t, name);
  await kyselyItemRepository(t.db, t.dialect, UNFILTERED).insertVersion({
    itemId,
    version: "1.0.0",
    manifest: { name: `@s-${name}/${name}`, description: name },
    readme: null,
    files: [],
    notes: null,
    artifactPath: `s-${name}/${name}/1.0.0.tgz`,
    sha256: "0".repeat(64),
    size,
    publishedBy: by,
    publishedAt: new Date(),
    submissionId: null,
    dependencies: [],
    riskFlags: [],
  });
};

describe("kyselySystemRepository (202)", () => {
  it("reads the server's version", async () => {
    expect(await repo().serverVersion()).toMatch(/\d+\.\d+/);
  });

  it("reports the database's size in bytes", async () => {
    const size = await repo().size();
    expect(size).not.toBeNull();
    expect(size).toBeGreaterThan(0);
  });

  it("counts the migrations applied, and names the newest", async () => {
    const names = Object.keys(migrations).sort();
    expect(await repo().migrations()).toEqual({
      applied: names.length,
      latest: names.at(-1),
    });
  });

  it("totals the published versions and their recorded sizes", async () => {
    expect(await repo().publishedVersions()).toEqual({ versions: 0, bytes: 0 });
    const by = await seedUser(t);
    await publish("one", 1_000, by);
    await publish("two", 2_500, by);
    expect(await repo().publishedVersions()).toEqual({ versions: 2, bytes: 3_500 });
  });

  it("reads a job that never ran as never run", async () => {
    expect(await repo().jobStatus("retention_purge")).toEqual({
      lastRunAt: null,
      lastResult: null,
      running: false,
    });
  });
});
