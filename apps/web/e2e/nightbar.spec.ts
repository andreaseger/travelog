import { expect, test } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

test("the night bar: a name opens the Stop, a block that day, a Visit dropped on a day lands there", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "the phone has no night bar");
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route`);
  const bar = page.getByRole("navigation", { name: "Stops, one block per night" });

  await bar.getByRole("link", { name: /^4 Kyoto/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Kyoto/ })).toBeVisible();
  const kyoto = page.getByRole("navigation", { name: "Scope of Kyoto" });
  await expect(kyoto.getByRole("button", { name: /^All of Kyoto/ })).toHaveAttribute("aria-current", "true");

  await page.getByRole("link", { name: "Route", exact: true }).click();
  const tonight = bar.getByRole("link", { name: /· Osaka, tonight/ });
  await expect(tonight).toHaveCount(1);
  // The night after tonight is tomorrow's day, by keyboard here and by mouse below.
  await tonight.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const scopes = page.getByRole("navigation", { name: "Scope of Osaka" });
  await expect(scopes.getByRole("button", { name: /^Day 22 · / })).toHaveAttribute("aria-current", "date");

  await page.getByRole("link", { name: "Route", exact: true }).click();
  await tonight.click();
  await expect(scopes.getByRole("button", { name: /^Day 21 · .*, 3 Visits/ })).toHaveAttribute(
    "aria-current",
    "date",
  );

  const plan = page.getByRole("list", { name: /^Day Plan/ });
  const visit = plan.getByRole("listitem").filter({ hasText: "Shinsekai kushikatsu" });
  const target = scopes.getByRole("button", { name: /^Day 23 · / });
  await visit.getByRole("button", { name: /^Move Shinsekai kushikatsu, / }).hover();
  await page.mouse.down();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 200, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await expect(target).toContainText("Move here");
  await page.mouse.up();
  await expect(visit).toHaveCount(0);
  await target.click();
  await expect(plan).toContainText("Shinsekai kushikatsu");
});
