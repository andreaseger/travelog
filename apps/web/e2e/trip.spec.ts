import { expect, test } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

test("a Trip opens in its shell: Route on desktop, Days on a phone", async ({ page }, info) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}`);
  if (info.project.name === "phone") {
    await expect(page).toHaveURL(new RegExp(`/trips/${tripId}/days$`));
    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Days" }),
    ).toBeVisible();
  } else {
    await expect(page).toHaveURL(new RegExp(`/trips/${tripId}/route$`));
    await expect(page.getByRole("link", { name: "Korea → Japan, All Trips" })).toBeVisible();
  }
});
