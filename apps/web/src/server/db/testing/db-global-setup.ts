import { dropStaleTestDbs, startTestDbRun } from "./test-db";

// The db project's global setup (112): test databases an interrupted run left behind are dropped
// before a new run starts (only those older than two hours, so runs in progress are left alone).
// Then the run is named, so each worker keeps one migrated database across its files, and the
// teardown drops them.
const setup = async () => {
  await dropStaleTestDbs();
  return startTestDbRun();
};

export default setup;
