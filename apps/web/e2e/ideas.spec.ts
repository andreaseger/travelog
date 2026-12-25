import { expect, test, type Page } from "@playwright/test";
import { pickDates, signInWithDemoTrip } from "./fixtures.ts";

const search = (page: Page) => page.getByRole("combobox", { name: /^Find (or add )?a place/ });
const nextDay = (date: string, days = 1) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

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

test("an Idea near a Stop makes its day a day trip, and the reach decides what is near", async ({
  page,
  isMobile,
}) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const osaka = overview.stops.find((s: { number: number }) => s.number === 3);
  // The phone's Stop view is always all of it.
  await page.goto(`/trips/${tripId}/stops/${osaka.id}${isMobile ? "" : `?day=${nextDay(today, 2)}`}`);
  const near = page.getByRole("region", { name: "Near Osaka" });
  const himeji = near.getByRole("region", { name: "Himeji Castle" });
  await expect(himeji).toContainText(/7\d km from Osaka/);

  // City only: nothing is near any more. A free distance brings it back, also after a reload.
  await near.getByRole("button", { name: /^Within 130 km of Osaka/ }).click();
  await near.getByRole("button", { name: "50 km", exact: true }).click();
  await expect(himeji).toBeHidden();
  await near.getByLabel("Another distance").fill("90");
  await near.getByLabel("Another distance").press("Enter");
  await expect(himeji).toBeVisible();
  await expect(near.getByRole("button", { name: /^Within 90 km of Osaka/ })).toBeVisible();
  await page.reload();
  await expect(near.getByRole("button", { name: /^Within 90 km of Osaka/ })).toBeVisible();

  if (isMobile) {
    await page.goto(`/trips/${tripId}/days?date=${nextDay(today, 2)}`);
    await page.getByRole("button", { name: /^Nearby · / }).click();
    await page.getByRole("button", { name: /^Add Himeji Castle to / }).click();
    await page.getByRole("button", { name: /^Plan · / }).click();
    await expect(page.getByRole("list", { name: /^Day Plan/ })).toContainText("Himeji Castle");
    await expect(page.getByText("Day Trip to Himeji Castle")).toBeVisible();
    return;
  }
  await himeji.getByRole("button", { name: /^Himeji Castle/ }).click();
  await himeji.getByRole("button", { name: /^Add Himeji Castle to / }).click();
  await expect(page.getByRole("list", { name: /^Day Plan/ })).toContainText("Himeji Castle");
  await expect(page.getByText("Day Trip to Himeji Castle")).toBeVisible();
});

test("removing a Stop keeps its Ideas on the Trip, by area in the Ideas view", async ({ page, isMobile }) => {
  const { tripId, endDate } = await signInWithDemoTrip(page);
  const post = async (path: string, data: object) => {
    const response = await page.request.post(`/api/trips/${tripId}${path}`, { data });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).id as string;
  };
  const at = { lat: 38.207, lng: 128.5918 };
  const sokcho = await post("/destinations", { name: "Sokcho", timeZone: "Asia/Seoul", ...at });
  const dates = { arriveDate: nextDay(endDate, -2), departDate: nextDay(endDate, -1) };
  const stop = await post("/stops", { destinationId: sokcho, ...dates });
  await page.goto(`/trips/${tripId}/stops/${stop}`);
  await expect(page.getByRole("list", { name: "Ideas in Sokcho" }).getByRole("listitem")).toHaveCount(2);

  if (isMobile) {
    // The phone changes the route only in small ways: this happens on another device.
    expect((await page.request.delete(`/api/trips/${tripId}/stops/${stop}`)).ok()).toBe(true);
    await page.goto(`/trips/${tripId}/route`);
  } else {
    await page.goto(`/trips/${tripId}/route?stop=${stop}`);
    await page.getByRole("button", { name: "Delete Stop" }).click();
    const dialog = page.getByRole("dialog", { name: /^Delete/ });
    await expect(dialog).toContainText("Its Ideas stay on the Trip");
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(dialog).toBeHidden();
  }

  const tabs = isMobile
    ? page.getByRole("navigation", { name: "Main" })
    : page.getByRole("group", { name: "Show" });
  await tabs.getByRole("button", { name: "Ideas" }).click();
  const group = page
    .getByRole("region", { name: "Not near a Stop" })
    .getByRole("region", { name: "Sokcho", exact: true });
  await expect(group).toContainText(/\d+ km from Seoul/);
  await expect(group.getByRole("list", { name: "Ideas in Sokcho" })).toContainText("Ulsanbawi Rock");

  // With a route, making it a Stop is in the area's menu.
  await expect(group.getByRole("button", { name: "Make Sokcho a Stop" })).toHaveCount(0);
  await group.getByRole("button", { name: "More for Sokcho" }).press("Enter");
  await expect(page.getByRole("menuitem", { name: "Make it a Stop" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("form", { name: "New Stop" }).getByRole("combobox", { name: "Destination" }),
  ).toHaveValue("Sokcho");
});
