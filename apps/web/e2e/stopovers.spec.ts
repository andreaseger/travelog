import { expect, test } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

test("going via a place: decided on the Leg, a mode per ride, a Visit there, and direct again with Undo", async ({
  page,
  isMobile,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  const openLeg = () => page.getByRole("button", { name: /^(Leg|Ride) Osaka to/ }).click();
  const details = isMobile ? page.getByRole("dialog") : page.getByRole("region", { name: "Details" });
  const route = page.getByRole("list", { name: "Route" });
  await page.goto(`/trips/${tripId}/route`);
  await openLeg();

  // Himeji lies the other way, but its castle is an Idea within reach.
  await expect(details.getByRole("button", { name: "Go via Himeji Castle" })).toBeVisible();
  await details.getByRole("combobox", { name: "Another place" }).fill("Himeji");
  await details
    .getByRole("group", { name: "Cities" })
    .getByRole("option", { name: /^Himeji/ })
    .first()
    .click();
  await expect(page.getByRole("status").filter({ hasText: "Osaka → Kyoto goes via Himeji." })).toBeVisible();
  await expect(details.getByRole("heading", { name: "Osaka → Himeji → Kyoto" })).toBeVisible();

  // The train for the whole Leg counts for both rides, until one of them is chosen on its own.
  const second = details.getByRole("region", { name: "Himeji → Kyoto" });
  await expect(second).toContainText("JR Special Rapid");
  await second.getByRole("button", { name: "Choose for Himeji → Kyoto alone" }).click();
  await second.getByRole("button", { name: "Bus" }).click();
  await expect(second.getByRole("article", { name: "Bus, selected" })).toBeVisible();
  await expect(
    details
      .getByRole("region", { name: "Osaka → Himeji" })
      .getByRole("article", { name: /JR Special Rapid/ }),
  ).toBeVisible();

  // On the day itself its Ideas come first.
  await details.getByRole("button", { name: /the day in Himeji$/ }).click();
  if (isMobile) {
    await page.getByRole("button", { name: /^Nearby · / }).click();
    await page.getByRole("button", { name: /^Add Himeji Castle to/ }).click();
    await page.getByRole("button", { name: /^Plan · / }).click();
  } else {
    const there = page.getByRole("region", { name: "Ideas at the Stopover Himeji" });
    await there.getByRole("button", { name: /^Add Himeji Castle to/ }).click();
    await expect(there).toContainText("Every Idea in Himeji has a day.");
  }
  const day = page.getByRole("list", { name: /^Day Plan/ });
  await expect(day.getByRole("listitem").filter({ hasText: /Himeji Castle|Himeji → Kyoto/ })).toContainText([
    "Himeji Castle",
    "Himeji → Kyoto",
  ]);

  await page.goto(`/trips/${tripId}/route`);
  const stopover = route.getByRole("button", { name: "Stopover Himeji, 1 Visit, no night" });
  await expect(stopover).toBeVisible();
  await expect(route.getByRole("button", { name: "Ride Himeji to Kyoto: Bus" })).toBeVisible();
  if (!isMobile)
    await expect(
      page
        .getByRole("region", { name: /^Map of the route/ })
        .getByRole("button", { name: "Himeji, Stopover" }),
    ).toBeVisible();

  // The Leg's own page has the same rides, each with its own Leg Options in full.
  await stopover.click();
  await details.getByRole("link", { name: "All details" }).click();
  const byBus = page.getByRole("region", { name: "Himeji → Kyoto" });
  await expect(byBus.getByRole("region", { name: "Leg Option Bus" })).toContainText("Selected");
  await expect(page.getByRole("region", { name: "Stopover Himeji" })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Osaka → Himeji" })
      .getByRole("region", { name: "Leg Option JR Special Rapid" }),
  ).toBeVisible();
  await page.goto(`/trips/${tripId}/route`);

  await stopover.click();
  await details.getByRole("button", { name: "Go direct instead of via Himeji" }).click();
  await expect(stopover).toBeHidden();
  const toast = page.getByRole("status").filter({ hasText: "The Visit stays as an Idea." });
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(details.getByRole("heading", { name: "Osaka → Himeji → Kyoto" })).toBeVisible();
  if (isMobile) await details.getByRole("button", { name: "Close" }).click();
  await expect(stopover).toBeVisible();
});
