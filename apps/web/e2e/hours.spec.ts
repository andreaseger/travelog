import { expect, test, type Locator } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// The demo's Day 35: teamLab Planets at 10:00 opens at 10:30, and Tsukiji Outer Market is closed on that
// weekday. On Day 21 the okonomiyaki place is open 11:30–15:00 and 17:00–23:00, and nobody knows Shinsekai's.

const dayAfter = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

/** A row without a role of its own, by the button that is its name. */
const rowOf = (list: Locator, name: RegExp) =>
  list.getByRole("button", { name }).first().locator("xpath=../..");

test("a Visit on a closed day or before opening says so, until the plan fits", async ({ page }, info) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  const date = dayAfter(today, 14);
  await page.goto(`/trips/${tripId}/days/${date}`);
  const plan = page.getByRole("list", { name: /^(Day Plan|Visits on)/ });
  await expect(rowOf(plan, /teamLab Planets/)).toContainText("Closed at 10:00, open 10:30–20:00");
  await expect(rowOf(plan, /Tsukiji/)).toContainText(/Closed on \w+days/);

  await plan
    .getByRole("button", { name: /Tsukiji Outer Market/ })
    .first()
    .click();
  await expect(page.getByText(/^From OpenStreetMap, checked/)).toBeVisible();
  // The other days to put it on say when it is closed too.
  await expect(page.getByRole("button", { name: /^Day 42 .*, closed/ })).toBeVisible();
  if (info.project.name === "phone") return;

  await page
    .getByRole("button", { name: /^Day 36 / })
    .last()
    .click();
  await expect(plan).not.toContainText("Closed on");
  await plan
    .getByRole("button", { name: /teamLab Planets/ })
    .first()
    .click();
  await page.getByLabel("Anchor time").fill("11:00");
  await page.getByLabel("Anchor time").press("Tab");
  await expect(rowOf(plan, /teamLab Planets/)).toContainText("10:30–20:00");
  await expect(plan).not.toContainText("Closed at");
});

test("phone: Out now has today's hours by the clock there, and says when they aren't known", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "phone", "Out now is a phone screen");
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.clock.install({ time: new Date(`${today}T16:58:30+09:00`) });
  await page.goto(`/trips/${tripId}/map`);
  const day = page.getByRole("region", { name: "Visits, Today" });
  await expect(rowOf(day, /okonomiyaki/)).toContainText("Opens at 17:00");
  await expect(rowOf(day, /Shinsekai/)).toContainText("Hours unknown");
  // Nobody touches it, and it goes on.
  await page.clock.runFor(2 * 60_000);
  await expect(rowOf(day, /okonomiyaki/)).toContainText("Open until 23:00");

  await page.getByRole("button", { name: /^Nearby/ }).click();
  const nearby = page.getByRole("region", { name: "Nearby" });
  await expect(rowOf(nearby, /^Kasuga Taisha/)).toContainText("Closed since 17:00");
  await expect(rowOf(nearby, /^Naramachi/)).toContainText("Hours unknown");
});
