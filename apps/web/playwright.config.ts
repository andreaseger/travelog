import { defineConfig, devices } from "@playwright/test";

// E2E_PORT lets several checkouts run their own e2e server side by side.
const PORT = Number(process.env.E2E_PORT ?? 3100);

// Builds the web app, then runs the real server (serving the build) on a fresh database per run.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Recording every test costs about a quarter of the time. Locally: `bun run e2e --trace on`.
    trace: process.env.CI ? "on-first-retry" : "off",
    // Each test starts with an empty browser, which would install the app and its fonts anew.
    // offline.spec.ts allows it again.
    serviceWorkers: "block",
    screenshot: "only-on-failure",
  },
  // A test runs once, on the desktop, unless its tag says @phone, or @both when the steps differ.
  projects: [
    {
      name: "desktop",
      grepInvert: /@phone/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    { name: "phone", grep: /@phone|@both/, use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `vp build && rm -rf ../../.data/e2e && bun ../server/src/main.ts`,
    url: `http://localhost:${PORT}/api/health`,
    // Never reuse: a server already on the port may be another checkout's, built from other code.
    reuseExistingServer: false,
    env: {
      PORT: String(PORT),
      BASE_URL: `http://localhost:${PORT}`,
      DATABASE_PATH: "../../.data/e2e/travelog.sqlite",
      E2E: "1",
      // Never Google, even when the shell has keys: tests use the schematic map and made-up places (E2E_PLACES).
      GOOGLE_MAPS_API_KEY: "",
      GOOGLE_SERVER_API_KEY: "",
      OPEN_DATA: "0",
      // Nor GitHub: the Android app's release is made up (E2E_APP_RELEASES).
      GITHUB_TOKEN: "",
      // A made-up Paperless (fakePaperless); this user may search it.
      PAPERLESS_USER: "paperless@example.com",
    },
  },
});
