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
  // On a day its date is the heading; the Stop is named by its scope row or the phone's bar.
  const heading = day ? new RegExp(` ${Number(day.slice(8))} `) : new RegExp(name);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  return stop.id as string;
}

/** The Ideas without a day in the city itself. */
const openIdeas = (page: Page, city: string) => page.getByRole("list", { name: `Ideas in ${city}` });
const searchField = (page: Page) => page.getByRole("combobox", { name: /^Find (or add )?a place/ });
const nextDay = (date: string, days = 1) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The city's own places sit inside the map's box: it opened on them, not on all that is near. */
async function expectMarkersInView(map: Locator, names: RegExp, count: number) {
  const markers = map.getByRole("button", { name: names });
  await expect(markers).toHaveCount(count);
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

  await page.getByRole("link", { name: "Route", exact: true }).click();
  await page.getByRole("link", { name: /^5 Tokyo/ }).click();
  await expectMarkersInView(
    page.getByRole("region", { name: "Map of Tokyo" }),
    /^(teamLab Planets|Senso-ji|Shibuya Sky|Tsukiji|Meiji Jingu)/,
    5,
  );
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
  await page.getByRole("link", { name: "Route", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open Kyoto" })).toBeVisible();

  // The same with a double-click on the map, which doesn't zoom it.
  await page.getByRole("button", { name: "Close" }).click();
  const map = page.getByRole("region", { name: /map/i });
  await map.getByRole("button", { name: /Tokyo/ }).dblclick();
  await expect(page.getByRole("heading", { level: 1, name: /Tokyo/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Open Tokyo" })).toBeVisible();

  // The night bar opens a Stop at once; the one under way on today.
  await page.getByRole("link", { name: /^3 Osaka/ }).click();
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
  await expectMarkersInView(
    page.getByRole("region", { name: "Map of Kyoto" }),
    /^(Fushimi|Arashiyama|Kiyomizu|Nishiki|Philosopher)/,
    5,
  );
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(openIdeas(page, "Kyoto")).toBeVisible();
});

test("a place found by search goes straight onto the day, and Undo takes it back", async ({
  page,
  isMobile,
}) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  if (isMobile) await page.goto(`/trips/${tripId}/days`);
  else await openStop(page, tripId, "Osaka", today);
  const plan = isMobile
    ? page.getByRole("region", { name: "Plan", exact: true })
    : page.getByRole("list", { name: /^Day Plan/ });
  await expect(plan).toContainText("Teamwork okonomiyaki dinner");
  /** On the phone the search is behind the sheet's +. */
  const openSearch = async () => {
    if (isMobile) await page.getByRole("button", { name: "Add a place to Today" }).click();
  };

  await openSearch();
  await searchField(page).fill("lantern");
  const found = page.getByRole("grid", { name: "Found" });
  await expect(found.getByText("Lantern Alley Café")).toBeVisible();
  // The keyboard's way: the second result, Enter for its main action.
  await searchField(page).press("ArrowDown");
  await searchField(page).press("Enter");

  await expect(plan).toContainText("Lantern Museum");
  await expect(found).toBeHidden();
  if (!isMobile) await expect(page.getByRole("button", { name: /^Day 21 · .*4\sVisits$/ })).toBeVisible();
  await page.reload();
  await expect(plan).toContainText("Lantern Museum");

  // An Idea that has a day says which; a new name becomes an Idea without a place.
  await openSearch();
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
  await expect(openIdeas(page, "Osaka")).toHaveCount(0);
});

test("an Idea goes from All onto a day, and from a day's own list with one click", async ({
  page,
  isMobile,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Tokyo");
  await expect(openIdeas(page, "Tokyo").getByRole("listitem")).toHaveCount(3);

  await openIdeas(page, "Tokyo").getByRole("button", { name: "Add Senso-ji to a day" }).click();
  await page.getByRole("menuitem", { name: /^Day 33 / }).click();
  await expect(page.getByRole("status").filter({ hasText: "Senso-ji added to Day 33" })).toBeVisible();
  await expect(openIdeas(page, "Tokyo").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("list", { name: /^Visits on Day 33 / })).toContainText("Senso-ji");

  // Into the day: its heading is the way.
  await page.getByRole("link", { name: /^Day 33 / }).click();
  await expect(page).toHaveURL(/\?da(y|te)=\d{4}-\d{2}-\d{2}$/);
  const plan = page.getByRole("list", { name: /^Day Plan/ });
  await expect(plan).toContainText("Senso-ji");
  if (isMobile) await page.getByRole("button", { name: /^Nearby · / }).click();
  const ideas = isMobile
    ? page.getByRole("region", { name: "Nearby", exact: true })
    : openIdeas(page, "Tokyo");
  await ideas.getByRole("button", { name: /^Add Meiji Jingu to / }).click();
  if (isMobile) await page.getByRole("button", { name: /^Plan · / }).click();
  await expect(plan).toContainText("Meiji Jingu");
  await page.reload();
  await expect(plan).toContainText("Meiji Jingu");
  await page.goBack();
  await expect(page.getByRole("list", { name: /^Visits on Day 33 / })).toContainText("Senso-ji");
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
  const elsewhere = page.getByRole("button", { name: /^Planned on your first Stop here/ });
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

  const isPhone = info.project.name === "phone";
  // The phone has every day in Days, and a Stop only as a whole.
  const day = (date: string) => (isPhone ? `days?date=${date}` : `stops/${stop("Osaka")}?day=${date}`);
  for (const [from, to] of [
    ["board", isPhone ? `stops/${stop("Osaka")}` : day(today)],
    [`board/${id("Kyoto")}`, `stops/${stop("Kyoto")}`],
    ["today", isPhone ? "days" : day(today)],
    ["map", isPhone ? "days" : day(today)],
    [`days/${nextDay(today)}`, day(nextDay(today))],
    [`stops/${stop("Osaka")}?day=${nextDay(today)}`, day(nextDay(today))],
  ]) {
    await page.goto(`/trips/${tripId}/${from}`);
    await expect(page).toHaveURL(`/trips/${tripId}/${to}`);
  }

  // Day 1 is still at Home, outside every Stop: it keeps its own page.
  await page.goto(`/trips/${tripId}/days/${startDate}`);
  await expect(page).toHaveURL(`/trips/${tripId}/days${isPhone ? "?date=" : "/"}${startDate}`);
  await expect(page.getByText("Korean Air KE 9934").first()).toBeVisible();
  if (!isPhone) {
    await page.getByRole("button", { name: "Next Stop: Seoul" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Seoul/ })).toBeVisible();
  }
});

test("desktop: filter must-do Ideas, open one and add it to a day", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Tokyo");

  const ideas = openIdeas(page, "Tokyo");
  await expect(ideas.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("button", { name: /^Must/ }).click();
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
  await form.getByLabel("Priority").selectOption({ label: "Must" });
  await form.getByRole("button", { name: "Drop a pin on the map" }).click();
  await page.getByRole("region", { name: "Map of Tokyo" }).click({ position: { x: 300, y: 300 } });
  await expect(form.getByText("No place yet")).toBeHidden();
  await form.getByRole("button", { name: "Add Idea" }).click();

  await expect(openIdeas(page, "Tokyo").getByRole("button", { name: /^Tokyo Ramen Street/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Tokyo Ramen Street, Idea/ })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Details" }).getByRole("heading", { name: "Tokyo Ramen Street" }),
  ).toBeVisible();
});

test("desktop: a pasted Google Maps link goes where the place is, not into the city shown", async ({
  page,
}, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Tokyo");

  await page.getByRole("button", { name: "New Idea", exact: true }).click();
  const form = page.getByRole("form", { name: "New Idea" });
  await form
    .getByLabel("Search places or paste a Google Maps link")
    .fill("https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7850463,17z");
  await form.getByLabel("Priority").selectOption({ label: "Must" });
  await form.getByRole("button", { name: "Add from this link" }).click();

  await expect(
    page.getByRole("status").filter({ hasText: /Kiyomizu-dera added\. 3\d\d km from Tokyo/ }),
  ).toBeVisible();
  const detail = page.getByRole("region", { name: "Details" });
  await expect(detail.getByRole("heading", { name: "Kiyomizu-dera" })).toBeVisible();
  await expect(detail).toContainText("34.9949, 135.7850");
  await expect(detail).toContainText("Must");
});

test("phone: an Inbox item becomes an Idea kept with its Destination", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/inbox`);

  const items = page.getByRole("list", { name: "Inbox items" });
  await expect(items.getByRole("listitem")).toHaveCount(3);
  const jazz = items.getByRole("listitem").filter({ hasText: "Jazz kissa in Shimokitazawa" });
  // Its Destination hint: Tokyo (the link only says "tokyo").
  await expect(jazz).toContainText("Tokyo");
  await jazz.getByRole("button", { name: "Jazz kissa in Shimokitazawa" }).click();

  const sheet = page.getByRole("dialog", { name: "Jazz kissa in Shimokitazawa" });
  await expect(sheet.getByRole("link", { name: "Open the link" })).toHaveAttribute("href", /example\.com/);
  await expect(sheet.getByLabel("Name of the Idea")).toHaveValue("Jazz kissa in Shimokitazawa");
  await sheet.getByLabel("Category").selectOption({ label: "Bar" });
  await sheet.getByRole("button", { name: "Make it an Idea" }).click();

  await expect(items.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("status").getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Tokyo/ })).toBeVisible();
  await expect(
    openIdeas(page, "Tokyo").getByRole("button", { name: /^Jazz kissa in Shimokitazawa/ }),
  ).toBeVisible();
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
    .getByRole("button", { name: /^Done Dotonbori/ })
    .click();
  const sheet = page.getByRole("dialog", { name: "Dotonbori" });
  await expect(sheet.getByRole("heading", { name: "Put it on a day" })).toBeVisible();
  await sheet.getByRole("button", { name: /^Day 24 / }).click();
  await expect(sheet.getByRole("button", { name: /^Day 24 / })).toHaveAttribute("aria-pressed", "true");
});

test("desktop: the Stay's marker opens its details: status, notes, edit and back", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId, today } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Osaka", today);
  const details = page.getByRole("region", { name: "Details", exact: true });
  const marker = page.getByRole("region", { name: "Map of Osaka" }).getByRole("button", { name: /^Namba/ });
  const heading = details.getByRole("heading", { level: 2 });
  await marker.click();
  await expect(heading).toHaveText("Namba Lantern Inn");
  await expect(details).toContainText(/Stay · 7\snights in Osaka/);
  await expect(details).toContainText(/from\s15:00/);
  await expect(details).toContainText(/¥16,000 a night/);
  await expect(marker).toHaveAttribute("aria-pressed", "true");
  const leave = page.getByRole("button", { name: "Leave Namba Lantern Inn" });
  await expect(leave).toHaveAttribute("aria-current", "true");

  // One detail at a time; Escape closes it.
  await page
    .getByRole("button", { name: /^Teamwork okonomiyaki dinner/ })
    .first()
    .click();
  await expect(heading).toHaveText("Teamwork okonomiyaki dinner");
  await expect(leave).not.toHaveAttribute("aria-current");
  await leave.click();
  await expect(heading).toHaveText("Namba Lantern Inn");
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await leave.click();

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await details.getByRole("button", { name: "Copy the booking reference" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Booking reference copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("DEMO-OSA-3307");

  await details.getByRole("button", { name: "Planned" }).click();
  await details.getByRole("button", { name: "Edit notes" }).click();
  await details.getByLabel("Notes about this Stay").last().fill("Ring the **blue** bell");
  await details.getByRole("button", { name: "Save notes" }).click();
  await expect(details.getByRole("strong").filter({ hasText: "blue" })).toBeVisible();

  // The address has it: a reload shows the same, saved.
  await page.reload();
  await expect(details.getByRole("button", { name: "Planned" })).toHaveAttribute("aria-pressed", "true");
  await expect(details.getByRole("strong").filter({ hasText: "blue" })).toBeVisible();

  await details.getByRole("button", { name: "Edit", exact: true }).click();
  const form = details.getByRole("form", { name: "Edit Namba Lantern Inn" });
  await form.getByLabel("Booking reference").fill("DEMO-OSA-9999");
  await form.getByRole("button", { name: "Save Stay" }).click();
  await expect(form).toBeHidden();
  await expect(details).toContainText("DEMO-OSA-9999");

  // Deleted and brought back, notes and all.
  await details.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(details).toBeHidden();
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await leave.click();
  await expect(details.getByRole("strong").filter({ hasText: "blue" })).toBeVisible();
});

test("phone: a Stay opens as a sheet from its row, its marker and Days", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Osaka");
  const sheet = page.getByRole("dialog", { name: "Namba Lantern Inn" });
  const row = page.getByRole("region", { name: "Stays" }).getByRole("button", { name: "Namba Lantern Inn" });
  await row.click();
  await expect(sheet).toContainText("beside the lift");
  // What is shown to a driver closes on its own, back to the sheet.
  await sheet.getByRole("button", { name: "Show driver" }).click();
  await expect(page.getByRole("dialog", { name: /^Show driver/ })).toContainText("Namba, Chuo-ku, Osaka");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: /^Show driver/ })).toBeHidden();
  await sheet.getByRole("button", { name: "Close details" }).click();
  await expect(sheet).toBeHidden();

  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page
    .getByRole("region", { name: "Map of Osaka" })
    .getByRole("button", { name: /^Namba Lantern Inn/ })
    .click();
  await expect(sheet).toBeVisible();

  await page.goto(`/trips/${tripId}/days`);
  await page.getByRole("button", { name: "Back at Namba Lantern Inn" }).click();
  await expect(sheet).toContainText("DEMO-OSA-3307");
});

test("add a Stay in the Stop view: the form, then its details", async ({ page, isMobile }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await openStop(page, tripId, "Osaka");
  const stays = page.getByRole("region", { name: "Stays" });
  await stays.getByRole("button", { name: "Add a Stay" }).click();
  const pane = (name: string) =>
    isMobile
      ? page.getByRole("dialog", { name })
      : page.getByRole("region", { name: "Details", exact: true });
  const form = pane("New Stay").getByRole("form", { name: "New Stay" });
  // The calendar stays folded until Change: the Stop's 7 nights are already filled in.
  await expect(form.getByText(/^\w{3} \d+ \w+ → \w{3} \d+ \w+ · 7\u00a0nights$/)).toBeVisible();
  await expect(form.getByRole("grid")).toHaveCount(0);
  await expect(form.getByLabel("Check-in time")).toHaveValue("14:00");
  await expect(form.getByLabel("Check-out time")).toHaveValue("10:00");
  await form.getByRole("combobox", { name: "Name" }).fill("harbour");
  await form.getByRole("option", { name: /^Harbour Light Hotel/ }).click();
  await form.getByRole("button", { name: "Add Stay" }).click();

  // What its place is known for comes along; there is no row for what isn't known.
  const details = pane("Harbour Light Hotel");
  await expect(details.getByRole("heading", { name: "Harbour Light Hotel" })).toBeVisible();
  await expect(details).toContainText("港の灯ホテル");
  await expect(details.getByRole("link", { name: "+81 6 0000 0000" })).toBeVisible();
  await expect(details).toContainText(/until\s10:00/);
  await expect(details.getByText("Booking reference")).toBeHidden();

  // Editing keeps its own dates and times; Change opens the calendar, Cancel leads back.
  await details.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = details.getByRole("form", { name: "Edit Harbour Light Hotel" });
  await expect(edit.getByLabel("Check-in time")).toHaveValue("14:00");
  await edit.getByRole("button", { name: /^Change check-in and check-out/ }).click();
  await expect(edit.getByRole("grid").first()).toBeVisible();
  await edit.getByRole("button", { name: "Cancel", exact: true }).click();
  await details.getByRole("button", { name: "Close details" }).click();

  const added = stays.getByRole("listitem").filter({ hasText: "Harbour Light Hotel" });
  await expect(added.getByRole("img", { name: "Planned" })).toBeVisible();
});
