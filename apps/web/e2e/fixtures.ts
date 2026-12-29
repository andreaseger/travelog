import { spawn } from "node:child_process";
import { once } from "node:events";
import { test as base, type Locator, type Page } from "@playwright/test";

export { expect, type CDPSession, type Locator, type Page } from "@playwright/test";

/** E2E_PORT lets several checkouts run their e2e servers side by side: one for each worker, from here up. */
const PORT = Number(process.env.E2E_PORT ?? 3100);

/** Starts the server on an empty database in memory; returns how to stop it. */
async function serve(port: number) {
  const url = `http://localhost:${port}`;
  const taken = await fetch(url).then(
    () => true,
    () => false,
  );
  if (taken) throw new Error(`Port ${port} is taken, perhaps by another checkout: set E2E_PORT`);
  const server = spawn("bun", ["../server/src/main.ts"], {
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      ...process.env,
      PORT: String(port),
      BASE_URL: url,
      DATABASE_PATH: ":memory:",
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
  });
  const exited = once(server, "exit");
  const ready = async () => {
    while (
      !(await fetch(`${url}/api/health`).then(
        (r) => r.ok,
        () => false,
      ))
    ) {
      if (server.exitCode !== null) throw new Error(`The server on port ${port} stopped`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  await ready();
  return {
    url,
    stop: async () => {
      server.kill();
      await exited;
    },
  };
}

/** Each worker has a server of its own, and each test finds it without Trips and Ideas. */
export const test = base.extend<object, { server: string }>({
  server: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads what a fixture needs from this pattern
    async ({}, use, { parallelIndex }) => {
      const { url, stop } = await serve(PORT + parallelIndex);
      await use(url);
      await stop();
    },
    { scope: "worker", timeout: 30_000 },
  ],
  baseURL: async ({ server }, use) => {
    await fetch(`${server}/api/test/reset`, { method: "POST" });
    await use(server);
  },
});

/**
 * Signs a fresh user in (E2E-only endpoints) and gives them the demo Trip "Korea → Japan",
 * under way so that today is Day 21. Each call uses its own email, so tests stay independent.
 */
export async function signInWithDemoTrip(
  page: Page,
  name = "Ana",
  email = `${name.toLowerCase()}-${crypto.randomUUID()}@example.com`,
) {
  const login = await page.request.post("/api/test/login", { data: { email, name } });
  if (!login.ok()) throw new Error(`test login failed: ${login.status()}`);
  const seed = await page.request.post("/api/test/seed");
  if (!seed.ok()) throw new Error(`test seed failed: ${seed.status()}`);
  const trip = (await seed.json()) as { tripId: string; startDate: string; endDate: string; today: string };
  return { ...trip, email };
}

/** A day on a range calendar inside `scope`, by its `YYYY-MM-DD` date. */
export const calendarDay = (scope: Locator, date: string) =>
  scope.locator(`[role="gridcell"][data-date="${date}"]`);

/** Pages the calendar inside `scope` until the day is shown, and returns it. */
export async function showDay(scope: Locator, date: string) {
  const day = calendarDay(scope, date);
  for (let i = 0; i < 36 && !(await day.isVisible()); i++) {
    const first = await scope.locator('[role="gridcell"]').first().getAttribute("data-date");
    await scope.getByRole("button", { name: date < first! ? "Previous month" : "Next month" }).click();
  }
  return day;
}

/** Picks a range on the calendar inside `scope` by clicking its two days, paging months as needed. */
export async function pickDates(scope: Locator, start: string, end: string) {
  for (const date of [start, end]) await (await showDay(scope, date)).click();
}
