import { afterAll } from "vitest";
import { releaseSharedTestDb } from "./test-db";

// The db project's setup file (112): after each test file, its shared database is put back to just
// migrated for the worker's next file, or dropped when it can't be.
afterAll(releaseSharedTestDb);
