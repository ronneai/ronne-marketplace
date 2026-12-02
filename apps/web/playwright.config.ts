import { defineConfig, devices } from "@playwright/test";
import { type Instance, prepareBlankInstance, prepareInstance } from "./e2e/harness";

// The config is loaded by the runner and again by each worker. The runner prepares the instances
// and hands them to the workers through the environment, so there's exactly one set per run.
if (!process.env.RONNE_E2E_INSTANCE) {
  process.env.RONNE_E2E_INSTANCE = JSON.stringify({
    main: prepareInstance(),
    // Two instances that aren't set up yet (feature 036): the wizard, and the form without JavaScript.
    wizard: prepareBlankInstance(),
    nojs: prepareBlankInstance(),
  });
}
const instances: {
  main: Instance;
  wizard: Instance & { dir: string };
  nojs: Instance & { dir: string };
} = JSON.parse(process.env.RONNE_E2E_INSTANCE);

// On a pull request, CI runs the phone tests on the iPhone (WebKit) only: the Pixel and the tablet
// are both Chromium, and the three took 56% of the run. `main`, the nightly and releases run all
// three (e2e.yml's `devices`). Locally every project runs.
const PULL_REQUEST_SKIPS = new Set(["phone", "tablet"]);
const allDevices = process.env.RONNE_E2E_DEVICES !== "pull-request";
// CI's two halves (e2e.yml), split by device rather than Playwright's --shard, which splits by
// test count: it put every iPhone test in the second half, 11.8 minutes against 4.9 (#350).
// `desktop` is Chromium and the tablet; `phones` the phones and the setup wizard. Unset, all run.
const DESKTOP_HALF = new Set(["chromium", "tablet"]);
const half = process.env.RONNE_E2E_HALF;
const inHalf = (name: string) =>
  half === "desktop" ? DESKTOP_HALF.has(name) : half === "phones" ? !DESKTOP_HALF.has(name) : true;

const server = (instance: Instance, url: string) => ({
  // The next binary directly: through `pnpm exec`, the stop signal didn't reach the server and the
  // run never ended. `exec` keeps it so; its output goes to a file the end of the run reads for
  // secrets (feature 100, e2e/log-check.ts).
  command: `exec node_modules/.bin/next start -p ${new URL(instance.baseURL).port} >> '${instance.logFile}' 2>&1`,
  url: `${instance.baseURL}${url}`,
  env: instance.env,
  reuseExistingServer: false,
  timeout: 60_000,
});

/** End-to-end tests (feature 006): a production build, fresh instances, Chromium; phones and a tablet (065). */
export default defineConfig({
  testDir: "./e2e",
  globalTeardown: "./e2e/log-check.ts",
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      testIgnore: ["**/setup-*.e2e.ts", "**/*.mobile.e2e.ts"],
      use: { ...devices["Desktop Chrome"], baseURL: instances.main.baseURL },
    },
    // Phones and tablets (feature 065): only the `*.mobile.e2e.ts` files, at each device's size,
    // with touch. WebKit stands in for iOS Safari (dependency exception E-5).
    {
      name: "phone",
      testMatch: "**/*.mobile.e2e.ts",
      use: { ...devices["Pixel 7"], baseURL: instances.main.baseURL },
    },
    {
      name: "phone-webkit",
      testMatch: "**/*.mobile.e2e.ts",
      use: { ...devices["iPhone 15"], baseURL: instances.main.baseURL },
    },
    {
      name: "tablet",
      testMatch: "**/*.mobile.e2e.ts",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 768, height: 1024 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        baseURL: instances.main.baseURL,
      },
    },
    {
      name: "wizard",
      testMatch: ["**/setup-wizard-languages.e2e.ts", "**/setup-wizard.e2e.ts"],
      use: { ...devices["Desktop Chrome"], baseURL: instances.wizard.baseURL },
    },
    {
      name: "wizard-nojs",
      testMatch: "**/setup-nojs.e2e.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: instances.nojs.baseURL,
        javaScriptEnabled: false,
      },
    },
  ].filter(
    (project) => (allDevices || !PULL_REQUEST_SKIPS.has(project.name)) && inHalf(project.name),
  ),
  webServer: [
    server(instances.main, "/api/health"),
    // Health answers 503 until setup, so the blank instances are ready when the setup page is.
    server(instances.wizard, "/setup"),
    server(instances.nojs, "/setup"),
  ],
});
