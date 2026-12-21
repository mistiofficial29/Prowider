import { defineConfig, devices } from "@playwright/test";
import { testDatabaseUrl } from "./tests/helpers/test-db-url";

const port = 3100;
export const E2E_PASSWORD = "e2e-password-1234";

// Runs the production build against the isolated test database.
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  globalSetup: "./tests/e2e/setup.ts",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    // Optional: use an already installed Chromium instead of Playwright's download.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: `npx next start -H 127.0.0.1 -p ${port}`,
    url: `http://127.0.0.1:${port}/test-tools`,
    env: {
      DATABASE_URL: testDatabaseUrl(),
      APP_URL: `http://127.0.0.1:${port}`,
      PAYMENT_WEBHOOK_SECRET: "e2e-webhook-secret-0123456789abcdef",
      SESSION_SECRET: "e2e-session-secret-0123456789abcdef",
      TEST_TOOLS_PASSWORD: E2E_PASSWORD,
    },
  },
});
