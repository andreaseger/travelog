import { expect, test, type Page } from "@playwright/test";
import { pickDates, signInWithDemoTrip } from "./fixtures.ts";

const search = (page: Page) => page.getByRole("combobox", { name: /^Find (or add )?a place/ });
test("a Trip starts with places: collect them, make their area a Stop, and they are there", async ({
  page,
}) => {
  await signInWithDemoTrip(page);
  const created = await page.request.post("/api/trips", {
    data: { name: "Someday", startDate: "2030-04-01", endDate: "2030-04-20", homeTimeZone: "Europe/Berlin" },
  });
  const { id: tripId } = await created.json();
  await page.goto(`/trips/${tripId}/route`);
  await expect(page.getByRole("heading", { name: "Where would you like to go?" })).toBeVisible();

  for (const name of ["Lantern Alley Café", "Lantern Museum"]) {
    await search(page).fill(name);
    await page
      .getByRole("grid", { name: "Found" })
      .getByRole("button", { name: `Add ${name} as an Idea only` })
      .click();
    await expect(page.getByRole("status").filter({ hasText: `${name} added` })).toBeVisible();
  }
  await search(page).press("Escape");
  await expect(
    page.getByRole("region", { name: "By area" }).getByRole("list", { name: "Ideas in Osaka" }),
  ).toContainText("Lantern Museum");

  await page.getByRole("button", { name: "Make Osaka a Stop" }).click();
  const form = page.getByRole("form", { name: "New Stop" });
  await expect(form.getByLabel("Name", { exact: true })).toHaveValue("Osaka");
  await expect(form.getByLabel("Time zone")).toHaveValue("Asia/Tokyo");
  await pickDates(form, "2030-04-03", "2030-04-06");
  await form.getByRole("button", { name: "Add Stop" }).click();

  // Its area is settled now; the Stop has the Ideas.
  await page.getByRole("button", { name: "Open Osaka" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Osaka/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Ideas in Osaka" }).getByRole("listitem")).toHaveCount(2);
});
