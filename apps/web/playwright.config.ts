import { defineConfig, devices } from "@playwright/test";

// The real server, serving the build, on a fresh database.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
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
  // Builds the web app once; each worker then runs a server of its own (e2e/fixtures.ts).
  globalSetup: "./e2e/build.ts",
});
