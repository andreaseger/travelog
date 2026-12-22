import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

const desktopOnly = (name: string) => test.skip(name !== "desktop", "desktop journey");
const phoneOnly = (name: string) => test.skip(name !== "phone", "phone journey");

async function openTokyoBoard(page: Page, tripId: string) {
  // The Board opens on today's Stop (Osaka); the route strip leads to Tokyo.
  await page.goto(`/trips/${tripId}/board`);
  await expect(page.getByRole("heading", { level: 1, name: /Osaka/ })).toBeVisible();
  await page.getByRole("button", { name: "Tokyo", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Tokyo/ })).toBeVisible();
}

/** Every marker on `map` sits inside the map's box: the map opened on its content. */
async function expectMarkersInView(map: Locator) {
  const markers = map.locator("button[aria-pressed]");
  await expect(markers.first()).toBeVisible();
  const box = (await map.boundingBox())!;
  for (const marker of await markers.all()) {
    const m = (await marker.boundingBox())!;
    const x = m.x + m.width / 2;
    const y = m.y + m.height / 2;
    expect(x, (await marker.getAttribute("aria-label")) ?? "marker").toBeGreaterThan(box.x);
    expect(x).toBeLessThan(box.x + box.width);
    expect(y).toBeGreaterThan(box.y);
    expect(y).toBeLessThan(box.y + box.height);
  }
}

test("desktop: the board's map opens on the Destination's Ideas, also after switching Destination", async ({
  page,
}, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/board`);
  await expectMarkersInView(page.getByRole("region", { name: "Map of Ideas in Osaka" }));
  await page.getByRole("button", { name: "Tokyo", exact: true }).click();
  await expectMarkersInView(page.getByRole("region", { name: "Map of Ideas in Tokyo" }));
});

test("desktop: filter must-do Ideas, open one and add it to a day", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openTokyoBoard(page, tripId);

  const ideas = page.getByRole("list", { name: "Ideas" });
  await expect(ideas.getByRole("listitem")).toHaveCount(6);
  await page.getByRole("button", { name: /^Must do/ }).click();
  await expect(ideas.getByRole("listitem")).toHaveCount(2);

  await ideas.getByRole("button", { name: /^Senso-ji/ }).click();
  const detail = page.getByRole("region", { name: "Details" });
  await expect(detail.getByRole("heading", { name: /Senso-ji/ })).toBeVisible();
  await detail
    .getByRole("list", { name: "Add Senso-ji to a day" })
    .getByRole("button", { name: /^Day 33 / })
    .click();

  await expect(page.getByRole("status").filter({ hasText: "Senso-ji added to Day 33" })).toBeVisible();
  const row = ideas.getByRole("listitem").filter({ hasText: "Senso-ji" });
  await expect(row.getByLabel(/^Day 33 /)).toBeVisible();
  // The server has it: the badge is still there after a reload.
  await page.reload();
  await expect(page.getByRole("list", { name: "Ideas" }).getByLabel(/^Day 33 /)).toBeVisible();
});

test("desktop: add an Idea by hand with a pin, and see it in the list and on the map", async ({
  page,
}, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openTokyoBoard(page, tripId);

  await page.getByRole("button", { name: "Add an Idea", exact: true }).click();
  const form = page.getByRole("form", { name: "New Idea" });
  await form.getByLabel("Name", { exact: true }).fill("Tokyo Ramen Street");
  await form.getByLabel("Category").selectOption({ label: "Food" });
  await form.getByLabel("Priority").selectOption({ label: "Must do" });
  await form.getByRole("button", { name: "Drop a pin on the map" }).click();
  await page.getByRole("region", { name: "Map of Ideas in Tokyo" }).click({ position: { x: 300, y: 300 } });
  await expect(form.getByText("No place yet")).toBeHidden();
  await form.getByRole("button", { name: "Add Idea" }).click();

  await expect(
    page.getByRole("list", { name: "Ideas" }).getByRole("button", { name: /^Tokyo Ramen Street/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Tokyo Ramen Street, Idea/ })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Details" }).getByRole("heading", { name: "Tokyo Ramen Street" }),
  ).toBeVisible();
});

test("desktop: paste a Google Maps link and the Idea appears at its pin", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openTokyoBoard(page, tripId);

  await page.getByRole("button", { name: "Add an Idea", exact: true }).click();
  const form = page.getByRole("form", { name: "New Idea" });
  // The e2e server has no Google key: search is off, a pasted link still works.
  await form
    .getByLabel("Paste a Google Maps link")
    .fill("https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7850463,17z");
  await form.getByLabel("Priority").selectOption({ label: "Must do" });
  await form.getByRole("button", { name: "Add from this link" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Kiyomizu-dera added to Tokyo" })).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Ideas" }).getByRole("button", { name: /^Kiyomizu-dera/ }),
  ).toBeVisible();
  const detail = page.getByRole("region", { name: "Details" });
  await expect(detail.getByRole("heading", { name: "Kiyomizu-dera" })).toBeVisible();
  await expect(detail).toContainText("34.9949, 135.7850");
  await expect(detail).toContainText("Must do");
});

test("phone: an Inbox item becomes an Idea on its Destination's board", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/inbox`);

  const items = page.getByRole("list", { name: "Inbox items" });
  await expect(items.getByRole("listitem")).toHaveCount(3);
  const jazz = items.getByRole("listitem").filter({ hasText: "Jazz kissa in Shimokitazawa" });
  // Its Destination hint: Tokyo (the link only says "tokyo").
  await expect(jazz).toContainText("Tokyo");
  await jazz.getByRole("button", { name: "Make Idea" }).click();

  const sheet = page.getByRole("dialog", { name: "Make Idea" });
  await expect(sheet.getByLabel("Name")).toHaveValue("Jazz kissa in Shimokitazawa");
  await sheet.getByLabel("Category").selectOption({ label: "Bar" });
  await sheet.getByRole("button", { name: "Make Idea" }).click();

  await expect(items.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("status").getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Tokyo/ })).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Ideas" }).getByRole("button", { name: /^Jazz kissa in Shimokitazawa/ }),
  ).toBeVisible();
});

test("phone: the board opens an Idea in a sheet and adds it to a day", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/board`);
  await expect(page.getByRole("heading", { level: 1, name: /Osaka/ })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Route" }),
  ).toHaveAttribute("aria-current", "page");

  await page
    .getByRole("list", { name: "Ideas" })
    .getByRole("button", { name: /^Dotonbori/ })
    .click();
  const sheet = page.getByRole("dialog", { name: "Dotonbori" });
  await expect(sheet.getByRole("heading", { name: "Add to a day" })).toBeVisible();
  await sheet.getByRole("button", { name: /^Day 24 / }).click();
  await expect(sheet.getByRole("button", { name: /^Day 24 / })).toHaveAttribute("aria-pressed", "true");
});

test("a Destination without Stops is deleted from its board, with its Ideas", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/board`);
  await expect(page.getByRole("heading", { level: 1, name: /Osaka/ })).toBeVisible();
  // Osaka has a Stop, so it can't go yet.
  await expect(page.getByText("Osaka still has Stop 03: remove the Stop first")).toBeVisible();

  await page.getByRole("link", { name: "Nara", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Nara/ })).toBeVisible();
  await page.getByRole("button", { name: "Delete Destination" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete Nara?" });
  await expect(dialog).toContainText("Its 4 Ideas go too, all of them planned on days.");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();

  // Back on the board, which opens on today's Stop; Nara is no longer a Day Trip from it.
  await expect(page.getByRole("heading", { level: 1, name: /Osaka/ })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Nara deleted" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Nara", exact: true })).toHaveCount(0);
});

const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

test("the board's day chips open that day's Day Plan", async ({ page }) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/board`);
  await expect(page.getByRole("heading", { level: 1, name: /Osaka/ })).toBeVisible();

  const days = page.getByRole("list", { name: "Days" });
  await expect(days.getByRole("link", { name: /· Day 21: Today, 3\sVisits$/ })).toBeVisible();
  await days.getByRole("link", { name: /· Day 22:/ }).click();
  await expect(page).toHaveURL(`/trips/${tripId}/days/${nextDay(today)}`);
  await expect(page.getByRole("list", { name: /^Day Plan/ })).toContainText("Todai-ji");
});

test("add a Stay from the board: the Stop's dates on one line, check-in 14:00, check-out 10:00", async ({
  page,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/board`);
  const stays = page.getByRole("region", { name: "Stays" });
  await expect(stays.getByRole("article", { name: "Namba Lantern Inn" })).toBeVisible();

  await stays.getByRole("button", { name: "Add a Stay" }).click();
  const form = stays.getByRole("form", { name: "New Stay" });
  // The calendar stays folded until Change: the Stop's 7 nights are already filled in.
  await expect(form.getByText(/^\w{3} \d+ \w+ → \w{3} \d+ \w+ · 7\u00a0nights$/)).toBeVisible();
  await expect(form.getByRole("grid")).toHaveCount(0);
  await expect(form.getByLabel("Check-in time")).toHaveValue("14:00");
  await expect(form.getByLabel("Check-out time")).toHaveValue("10:00");
  // The e2e server has no Google key: the name is a plain field.
  await form.getByRole("combobox", { name: "Name" }).fill("Hotel Ukiyo");
  await form.getByRole("button", { name: "Add Stay" }).click();

  const added = stays.getByRole("article", { name: "Hotel Ukiyo" });
  await expect(added).toContainText(/14:00 → .*10:00/);
  await expect(added).toContainText("Planned");

  // Editing keeps its own dates and times; Change opens the calendar.
  await added.getByRole("button", { name: "Edit Hotel Ukiyo" }).click();
  const edit = stays.getByRole("form", { name: "Edit Hotel Ukiyo" });
  await expect(edit.getByLabel("Check-in time")).toHaveValue("14:00");
  await edit.getByRole("button", { name: /^Change check-in and check-out/ }).click();
  await expect(edit.getByRole("grid").first()).toBeVisible();
});
