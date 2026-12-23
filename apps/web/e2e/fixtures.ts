import type { Locator, Page } from "@playwright/test";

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
