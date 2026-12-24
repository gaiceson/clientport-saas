import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, SERVER_ENV } from "./tests/e2e/env";

export default defineConfig({
  testDir: "./tests/e2e",
  // The specs share one database and build on each other's state, so they run in order.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"]],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Resets the E2E database, then builds and serves the production app.
    command: "npm run e2e:serve",
    url: `${BASE_URL}/login`,
    timeout: 300_000,
    reuseExistingServer: false,
    env: SERVER_ENV,
    stdout: "pipe",
    stderr: "pipe",
  },
});
