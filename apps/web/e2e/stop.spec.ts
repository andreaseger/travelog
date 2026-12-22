import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

const desktopOnly = (name: string) => test.skip(name !== "desktop", "desktop journey");
const phoneOnly = (name: string) => test.skip(name !== "phone", "phone journey");

/** The Stop view of one of the demo Trip's Stops, by its Destination: on all of it, or on `day`. */
async function openStop(page: Page, tripId: string, name: string, day?: string) {
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const destination = overview.destinations.find((d: { name: string }) => d.name === name);
  const stop = overview.stops.find((s: { destinationId: string }) => s.destinationId === destination.id);
  await page.goto(`/trips/${tripId}/stops/${stop.id}${day ? `?day=${day}` : ""}`);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
  return stop.id as string;
}

const openIdeas = (page: Page) => page.getByRole("list", { name: "Ideas without a day" });
const searchField = (page: Page) => page.getByRole("combobox", { name: /^Search or add a place/ });
const nextDay = (date: string, days = 1) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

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

test("desktop: the map shows the whole Stop and stays put from day to day", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Osaka");
  const osaka = page.getByRole("region", { name: "Map of Osaka" });
  const castle = osaka.getByRole("button", { name: /^Osaka Castle/ });
  await expect(castle).toBeInViewport();
  const before = await castle.boundingBox();
  await page.getByRole("button", { name: /^Day 21 · / }).click();
  // Its Visits are numbered; those of other days are still there, in the same place.
  await expect(osaka.getByRole("button", { name: /^Teamwork okonomiyaki dinner/ })).toBeVisible();
  expect(await castle.boundingBox()).toEqual(before);

  await page.getByRole("button", { name: "Tokyo", exact: true }).click();
  await expectMarkersInView(page.getByRole("region", { name: "Map of Tokyo" }));
});

test("desktop: a Stop opens from the Route: select it, click it again", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route`);
  const kyoto = page.getByRole("list", { name: "Route" }).getByRole("button", { name: /^Stop 4: Kyoto/ });
  await kyoto.click();
  await expect(page).toHaveURL(/\/route\?stop=/);
  await expect(page.getByRole("button", { name: "Open Kyoto" })).toBeVisible();
  await kyoto.click();
  await expect(page).toHaveURL(/\/stops\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name: /Kyoto/ })).toBeVisible();

  // Back out: the Route still has it selected.
  await page.getByRole("button", { name: "Route", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open Kyoto" })).toBeVisible();

  // The same with a double-click on the map, which doesn't zoom it.
  await page.getByRole("button", { name: "Close" }).click();
  const map = page.getByRole("region", { name: /map/i });
  await map.getByRole("button", { name: /Tokyo/ }).dblclick();
  await expect(page.getByRole("heading", { level: 1, name: /Tokyo/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Open Tokyo" })).toBeVisible();

  // The route strip opens a Stop at once; the one under way on today.
  await page.getByRole("button", { name: /^Osaka/ }).click();
  await expect(page).toHaveURL(/\/stops\/[^/?]+\?day=/);
});

test("phone: a Stop opens from its details on the Route", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route`);
  await page.getByRole("button", { name: /^Stop 4: Kyoto/ }).click();
  await page.getByRole("button", { name: "Open Kyoto" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Kyoto/ })).toBeVisible();
  // The map is one tap away.
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expectMarkersInView(page.getByRole("region", { name: "Map of Kyoto" }));
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(openIdeas(page)).toBeVisible();
});

test("a place found by search goes straight onto the day, and Undo takes it back", async ({ page }) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Osaka", today);
  const plan = page.getByRole("list", { name: /^Day Plan/ });
  await expect(plan.getByRole("listitem")).toHaveCount(3);

  await searchField(page).fill("lantern");
  const found = page.getByRole("grid", { name: "Found" });
  await expect(found.getByText("Lantern Alley Café")).toBeVisible();
  // The keyboard's way: the second result, Enter for its main action.
  await searchField(page).press("ArrowDown");
  await searchField(page).press("Enter");

  await expect(plan).toContainText("Lantern Museum");
  await expect(found).toBeHidden();
  await expect(page.getByRole("button", { name: /^Day 21 · .*4\sVisits$/ })).toBeVisible();
  await page.reload();
  await expect(plan).toContainText("Lantern Museum");

  // An Idea that has a day says which; a new name becomes an Idea without a place.
  await searchField(page).fill("lantern m");
  await expect(found.getByRole("row").first()).toContainText(/Lantern Museum.*on \w{3} \d/);
  await searchField(page).fill("Wander the side streets");
  await found.getByRole("button", { name: /^Add “Wander the side streets” to / }).click();
  await expect(plan).toContainText("Wander the side streets");
  await page.getByRole("status").getByRole("button", { name: "Undo" }).last().click();
  await expect(plan).not.toContainText("Wander the side streets");
  await page.reload();
  await expect(plan).toContainText("Lantern Museum");
  await expect(plan).not.toContainText("Wander the side streets");
  await expect(openIdeas(page)).toHaveCount(0);
});

test("an Idea goes from All onto a day, and from a day's own list with one click", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Tokyo");
  await expect(openIdeas(page).getByRole("listitem")).toHaveCount(4);

  await openIdeas(page).getByRole("button", { name: "Add Senso-ji to a day" }).click();
  await page.getByRole("menuitem", { name: /^Day 33 / }).click();
  await expect(page.getByRole("status").filter({ hasText: "Senso-ji added to Day 33" })).toBeVisible();
  await expect(openIdeas(page).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("list", { name: /^Visits on Day 33 / })).toContainText("Senso-ji");

  // Into the day: its heading is the way.
  await page.getByRole("link", { name: /^Day 33 / }).click();
  await expect(page).toHaveURL(/\?day=\d{4}-\d{2}-\d{2}$/);
  const plan = page.getByRole("list", { name: /^Day Plan/ });
  await expect(plan).toContainText("Senso-ji");
  await openIdeas(page)
    .getByRole("button", { name: /^Add Meiji Jingu to / })
    .click();
  await expect(plan).toContainText("Meiji Jingu");
  await page.reload();
  await expect(plan).toContainText("Meiji Jingu");
  await page.goBack();
  await expect(page.getByRole("button", { name: /^All of Tokyo/ })).toHaveAttribute("aria-current", "true");
});

test("a second Stop at the same Destination shares the Ideas but has its own days", async ({ page }) => {
  const { tripId, endDate } = await signInWithDemoTrip(page);
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const osaka = overview.destinations.find((d: { name: string }) => d.name === "Osaka");
  const created = await page.request.post(`/api/trips/${tripId}/stops`, {
    data: { destinationId: osaka.id, arriveDate: nextDay(endDate, -2), departDate: nextDay(endDate, -1) },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const after = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const second = after.stops.filter((s: { destinationId: string }) => s.destinationId === osaka.id).at(-1);

  await page.goto(`/trips/${tripId}/stops/${second.id}`);
  await expect(page.getByText(/second of 2 Stops here/)).toBeVisible();
  const elsewhere = page.getByText(/^Planned on your first Stop here/);
  await elsewhere.click();
  const ideas = page.getByRole("list", { name: "Planned on your first Stop here" });
  await ideas.getByRole("button", { name: "Add Osaka Castle to a day" }).click();
  await page.getByRole("menuitem").first().click();
  await expect(page.getByRole("list", { name: /^Visits on Day / })).toContainText("Osaka Castle");
  await expect(ideas).not.toContainText("Osaka Castle");
});

test("addresses from before the Stop view lead to the right Stop and day", async ({ page }, info) => {
  const { tripId, startDate, today } = await signInWithDemoTrip(page);
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const id = (name: string) => overview.destinations.find((d: { name: string }) => d.name === name).id;
  const stop = (name: string) =>
    overview.stops.find((s: { destinationId: string }) => s.destinationId === id(name)).id;

  for (const [from, to] of [
    ["board", `stops/${stop("Osaka")}?day=${today}`],
    [`board/${id("Kyoto")}`, `stops/${stop("Kyoto")}`],
    [`board/${id("Nara")}`, `destinations/${id("Nara")}`],
    ["days", `stops/${stop("Osaka")}?day=${today}`],
    [`days/${nextDay(today)}`, `stops/${stop("Osaka")}?day=${nextDay(today)}`],
  ]) {
    await page.goto(`/trips/${tripId}/${from}`);
    await expect(page).toHaveURL(`/trips/${tripId}/${to}`);
  }

  // Day 1 is still at Home, outside every Stop: it keeps its own page.
  await page.goto(`/trips/${tripId}/days/${startDate}`);
  await expect(page).toHaveURL(`/trips/${tripId}/days/${startDate}`);
  await expect(page.getByText("Korean Air KE 9934").first()).toBeVisible();
  if (info.project.name === "desktop") {
    await page.getByRole("button", { name: "Next Stop: Seoul" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Seoul/ })).toBeVisible();
  }
});

test("desktop: filter must-do Ideas, open one and add it to a day", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Tokyo");

  const ideas = openIdeas(page);
  await expect(ideas.getByRole("listitem")).toHaveCount(4);
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("button", { name: /^Must do/ }).click();
  await expect(ideas.getByRole("listitem")).toHaveCount(1);

  await ideas.getByRole("button", { name: /^Senso-ji/ }).click();
  const detail = page.getByRole("region", { name: "Details" });
  await expect(detail.getByRole("heading", { name: /Senso-ji/ })).toBeVisible();
  await detail
    .getByRole("list", { name: "Add Senso-ji to a day" })
    .getByRole("button", { name: /^Day 33 / })
    .click();

  await expect(page.getByRole("status").filter({ hasText: "Senso-ji added to Day 33" })).toBeVisible();
  const day33 = page.getByRole("list", { name: /^Visits on Day 33 / });
  await expect(day33).toContainText("Senso-ji");
  // The server has it: it is still there after a reload.
  await page.reload();
  await expect(day33).toContainText("Senso-ji");
});

test("desktop: add an Idea by hand with a pin, and see it in the list and on the map", async ({
  page,
}, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Tokyo");

  await page.getByRole("button", { name: "New Idea", exact: true }).click();
  const form = page.getByRole("form", { name: "New Idea" });
  await form.getByLabel("Name", { exact: true }).fill("Tokyo Ramen Street");
  await form.getByLabel("Category").selectOption({ label: "Food" });
  await form.getByLabel("Priority").selectOption({ label: "Must do" });
  await form.getByRole("button", { name: "Drop a pin on the map" }).click();
  await page.getByRole("region", { name: "Map of Tokyo" }).click({ position: { x: 300, y: 300 } });
  await expect(form.getByText("No place yet")).toBeHidden();
  await form.getByRole("button", { name: "Add Idea" }).click();

  await expect(openIdeas(page).getByRole("button", { name: /^Tokyo Ramen Street/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Tokyo Ramen Street, Idea/ })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Details" }).getByRole("heading", { name: "Tokyo Ramen Street" }),
  ).toBeVisible();
});

test("desktop: paste a Google Maps link and the Idea appears at its pin", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Tokyo");

  await page.getByRole("button", { name: "New Idea", exact: true }).click();
  const form = page.getByRole("form", { name: "New Idea" });
  await form
    .getByLabel("Search places or paste a Google Maps link")
    .fill("https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7850463,17z");
  await form.getByLabel("Priority").selectOption({ label: "Must do" });
  await form.getByRole("button", { name: "Add from this link" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Kiyomizu-dera added to Tokyo" })).toBeVisible();
  await expect(openIdeas(page).getByRole("button", { name: /^Kiyomizu-dera/ })).toBeVisible();
  const detail = page.getByRole("region", { name: "Details" });
  await expect(detail.getByRole("heading", { name: "Kiyomizu-dera" })).toBeVisible();
  await expect(detail).toContainText("34.9949, 135.7850");
  await expect(detail).toContainText("Must do");
});

test("phone: an Inbox item becomes an Idea of its Destination", async ({ page }, info) => {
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
  await expect(openIdeas(page).getByRole("button", { name: /^Jazz kissa in Shimokitazawa/ })).toBeVisible();
});

test("phone: a Visit opens in a sheet and moves to another day", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Osaka");
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Route" }),
  ).toHaveAttribute("aria-current", "page");

  await page
    .getByRole("list", { name: /^Visits on Day 19 / })
    .getByRole("button", { name: /^Dotonbori/ })
    .click();
  const sheet = page.getByRole("dialog", { name: "Dotonbori" });
  await expect(sheet.getByRole("heading", { name: "Add to a day" })).toBeVisible();
  await sheet.getByRole("button", { name: /^Day 24 / }).click();
  await expect(sheet.getByRole("button", { name: /^Day 24 / })).toHaveAttribute("aria-pressed", "true");
});

test("a Day Trip's Destination is reached from its Stop, and deleted with its Ideas", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Osaka");
  // Osaka has a Stop, so it can't go yet.
  await expect(page.getByText("Osaka still has Stop 03: remove the Stop first")).toBeVisible();

  const nara = page.getByRole("region", { name: "Also from here: Nara" });
  await nara.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: /Nara/ })).toBeVisible();
  await page.getByRole("button", { name: "Delete Destination" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete Nara?" });
  await expect(dialog).toContainText("Its 4 Ideas go too, all of them planned on days.");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();

  // Back in the Stop it was a Day Trip from.
  await expect(page.getByRole("heading", { level: 1, name: /Osaka/ })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Nara deleted" })).toBeVisible();
  await expect(nara).toHaveCount(0);
});

test("add a Stay in the Stop view: the Stop's dates on one line, check-in 14:00, check-out 10:00", async ({
  page,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Osaka");
  const stays = page.getByRole("region", { name: "Stays" });
  await expect(stays.getByRole("article", { name: "Namba Lantern Inn" })).toBeVisible();

  await stays.getByRole("button", { name: "Add a Stay" }).click();
  const form = stays.getByRole("form", { name: "New Stay" });
  // The calendar stays folded until Change: the Stop's 7 nights are already filled in.
  await expect(form.getByText(/^\w{3} \d+ \w+ → \w{3} \d+ \w+ · 7\u00a0nights$/)).toBeVisible();
  await expect(form.getByRole("grid")).toHaveCount(0);
  await expect(form.getByLabel("Check-in time")).toHaveValue("14:00");
  await expect(form.getByLabel("Check-out time")).toHaveValue("10:00");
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
