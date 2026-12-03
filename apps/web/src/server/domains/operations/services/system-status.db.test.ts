import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "../../../db/testing/test-db";
import { SCHEDULED_JOBS } from "../../../jobs/scheduler";
import { createMemoryRateLimitStore } from "../../../rate-limit/memory-store";
import { localStorage } from "../../../storage/local-storage";
import { kyselySystemRepository } from "../repositories/kysely-system-repository";
import { readDatabase } from "./readers/database";
import { readHost } from "./readers/host";
import { readInstance } from "./readers/instance";
import { readJobs } from "./readers/jobs";
import { readStorage } from "./readers/storage";
import { createSystemLimiter } from "./system-limiter";
import { systemStatus } from "./system-status";

let t: TestDb;
let folder: string;
beforeEach(async () => {
  t = await createTestDb();
  folder = await mkdtemp(join(tmpdir(), "ronne-system-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await t.cleanup();
  await rm(folder, { recursive: true, force: true });
});

// What a configured instance holds in its environment: none of it may reach the page.
const SECRETS = {
  AUTH_SECRET: "auth-secret-0123456789abcdef",
  DATABASE_URL: "postgres://ronne:hunter2-db-password@db.internal:5432/ronne",
  PUBLIC_URL: "https://marketplace.example.com",
  RONNE_ROOT_PASSWORD: "root-password-0123456789",
  RONNE_SKILL_SCANNER_ENV_API_KEY: "sk-scanner-key-0123456789",
  SMTP_PASSWORD: "smtp-password-0123456789",
  OTEL_EXPORTER_OTLP_HEADERS: "authorization=Bearer%20otel-token-0123456789",
};

describe("systemStatus on a configured instance (202)", () => {
  it("reads every panel for real, and its result holds no secret, URL or environment value", async () => {
    for (const [name, value] of Object.entries(SECRETS)) vi.stubEnv(name, value);
    vi.stubEnv("RONNE_RUNTIME", "docker");
    const repo = kyselySystemRepository(t.db, t.dialect);
    const status = await systemStatus(
      {
        readers: {
          instance: () => readInstance(),
          host: () => readHost(),
          database: () => readDatabase(repo),
          storage: () => readStorage(localStorage(folder), repo, folder),
          jobs: () => readJobs(repo, SCHEDULED_JOBS, false),
          services: async () => ({ rows: [] }),
        },
        limiter: createSystemLimiter(createMemoryRateLimitStore()),
      },
      { user: { id: "u", email: "root@example.com", name: "Root", role: "root", workspaces: {} } },
    );

    for (const panel of [
      status.instance,
      status.host,
      status.database,
      status.storage,
      status.jobs,
    ])
      expect(panel.ok).toBe(true);
    expect(status.instance).toMatchObject({ ok: true, data: { runtime: "docker" } });
    expect(status.storage).toMatchObject({ ok: true, data: { writable: true, path: folder } });
    expect(status.database).toMatchObject({ ok: true, data: { dialect: t.dialect } });
    expect(status.jobs).toMatchObject({
      ok: true,
      data: { jobs: SCHEDULED_JOBS.map((name) => expect.objectContaining({ name })) },
    });

    const text = JSON.stringify(status);
    // Every value the environment holds that looks like a secret or an address, planted or the
    // machine's own: none is in the answer.
    const held = Object.entries(process.env).filter(
      ([name, value]) =>
        (value?.length ?? 0) >= 8 && /SECRET|PASSWORD|TOKEN|KEY|HEADERS|URL|DSN/i.test(name),
    );
    expect(held.length).toBeGreaterThanOrEqual(Object.keys(SECRETS).length);
    for (const [name, value] of held) expect(text, name).not.toContain(value as string);
    for (const word of [
      "hunter2",
      "sk-scanner",
      "otel-token",
      "marketplace.example.com",
      "db.internal",
    ])
      expect(text).not.toContain(word);
  });
});
