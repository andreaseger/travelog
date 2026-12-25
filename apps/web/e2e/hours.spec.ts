import { expect, test, type Locator } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// On the demo's Day 21 the okonomiyaki place is open 11:30–15:00 and 17:00–23:00, and nobody knows Shinsekai's.

/** A row without a role of its own, by the button that is its name. */
const rowOf = (list: Locator, name: RegExp) =>
  list.getByRole("button", { name }).first().locator("xpath=../..");

test(
  "Days has today's hours by the clock there, and says when they aren't known",
  { tag: "@phone" },
  async ({ page }) => {
    const { tripId, today } = await signInWithDemoTrip(page);
    await page.clock.install({ time: new Date(`${today}T16:58:30+09:00`) });
    await page.goto(`/trips/${tripId}/days`);
    const day = page.getByRole("region", { name: "Plan", exact: true });
    await expect(rowOf(day, /okonomiyaki/)).toContainText("Opens at 17:00");
    // Nobody touches it, and it goes on.
    await page.clock.runFor(2 * 60_000);
    await expect(rowOf(day, /okonomiyaki/)).toContainText("Open until 23:00");

    await page.getByRole("button", { name: /^Nearby/ }).click();
    const nearby = page.getByRole("region", { name: "Nearby", exact: true });
    await expect(rowOf(nearby, /^Kasuga Taisha/)).toContainText("Closed since 17:00");
    await expect(rowOf(nearby, /^Naramachi/)).toContainText("Hours unknown");
  },
);
