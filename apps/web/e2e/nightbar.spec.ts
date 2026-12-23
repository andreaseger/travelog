import { expect, test } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

test("the night bar: a name opens the Stop, a block that day, a Visit dropped on a day lands there", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "the phone has no night bar");
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route`);
  const route = page.getByRole("link", { name: "Route", exact: true });
  await expect(route).toHaveAttribute("aria-current", "page");
  const bar = page.getByRole("navigation", { name: "Stops, one block per night" });

  await bar.getByRole("link", { name: /^4 Kyoto/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Kyoto/ })).toBeVisible();
  const kyoto = page.getByRole("navigation", { name: "Scope of Kyoto" });
  await expect(kyoto.getByRole("button", { name: /^All of Kyoto/ })).toHaveAttribute("aria-current", "true");
  await expect(route).not.toHaveAttribute("aria-current");

  // Inside a Stop its ends lead to the Stops beside it.
  await kyoto.getByRole("button", { name: "Previous Stop: Osaka" }).click();
  await page.getByRole("button", { name: "Next Stop: Kyoto" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Kyoto/ })).toBeVisible();

  await route.click();
  const tonight = bar.getByRole("link", { name: /· Osaka, tonight/ });
  await expect(tonight).toHaveCount(1);
  // The night after tonight is tomorrow's day, by keyboard here and by mouse below.
  await tonight.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const scopes = page.getByRole("navigation", { name: "Scope of Osaka" });
  await expect(scopes.getByRole("button", { name: /^Day 22 · / })).toHaveAttribute("aria-current", "date");
  // On a day the bar and the list both say which Stop it is, and lead to all of it.
  const whole = scopes.getByRole("button", { name: /^All of Osaka/ });
  await expect(whole).toContainText("3Osaka");
  await page
    .getByRole("region", { name: "Day plan" })
    .getByRole("link", { name: "Osaka", exact: true })
    .click();
  await expect(whole).toHaveAttribute("aria-current", "true");

  await route.click();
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
