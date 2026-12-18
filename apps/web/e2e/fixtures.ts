import type { Page } from "@playwright/test";

/**
 * Signs a fresh user in (E2E-only endpoints) and gives them the demo Trip "Korea → Japan",
 * under way so that today is Day 21. Each call uses its own email, so tests stay independent.
 */
export async function signInWithDemoTrip(page: Page, name = "Ana") {
  const email = `${name.toLowerCase()}-${crypto.randomUUID()}@example.com`;
  const login = await page.request.post("/api/test/login", { data: { email, name } });
  if (!login.ok()) throw new Error(`test login failed: ${login.status()}`);
  const seed = await page.request.post("/api/test/seed");
  if (!seed.ok()) throw new Error(`test seed failed: ${seed.status()}`);
  const trip = (await seed.json()) as { tripId: string; startDate: string; endDate: string; today: string };
  return { ...trip, email };
}
