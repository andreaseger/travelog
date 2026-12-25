import { expect, test, type Page } from "@playwright/test";
import { calendarDay, pickDates, showDay, signInWithDemoTrip } from "./fixtures.ts";

const stopButtons = (page: Page) =>
  page.getByRole("list", { name: "Route" }).getByRole("button", { name: /^Stop \d/ });

test("the Route shows the Stops in order with the Conflict, and selecting another Leg Option updates it", async ({
  page,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}`);
  await expect(page).toHaveURL(`/trips/${tripId}/route`);
  await expect(stopButtons(page)).toHaveText([/Seoul/, /Busan/, /Osaka/, /Kyoto/, /Tokyo/]);
  await expect(page.getByRole("alert").filter({ hasText: "1 Conflict" })).toBeVisible();
  const route = page.getByRole("list", { name: "Route" });
  await expect(route.getByRole("img", { name: "Conflict" }).first()).toBeVisible();
  await expect(route.getByText(/^Booked from .+, but this Stop starts on/)).toBeVisible();

  await page.getByRole("button", { name: "Leg Seoul to Busan: KTX 10:00" }).click();
  const detail = page.getByRole("region", { name: "Details" });
  await expect(detail.getByRole("heading", { name: "Seoul → Busan" })).toBeVisible();
  await expect(detail.getByRole("article", { name: "KTX 10:00, selected" })).toBeVisible();
  await detail.getByRole("button", { name: "Select Express bus" }).click();

  await expect(detail.getByRole("article", { name: "Express bus, selected" })).toBeVisible();
  // The timeline (from the overview) now shows the bus and its times.
  await expect(page.getByRole("button", { name: "Leg Seoul to Busan: Express bus" })).toContainText(
    "09:00 → 13:20",
  );
});

test("the Route tab lists the Stops and opens a Leg in a sheet", { tag: "@phone" }, async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route`);
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Route" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(stopButtons(page)).toHaveText([/Seoul/, /Busan/, /Osaka/, /Kyoto/, /Tokyo/]);
  await page.getByRole("button", { name: /^Leg Busan to Osaka/ }).click();
  const sheet = page.getByRole("dialog", { name: "Busan → Osaka" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("article", { name: "Ferry to Fukuoka + Shinkansen, selected" })).toBeVisible();
  await expect(sheet.getByText("JR West Nozomi 34")).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
});

test(
  "a new Trip from the list gets its first Stop and its Legs",
  { tag: "@both" },
  async ({ page, isMobile }) => {
    const email = `new-${crypto.randomUUID()}@example.com`;
    expect((await page.request.post("/api/test/login", { data: { email, name: "Ana" } })).ok()).toBe(true);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Plan your first Trip" })).toBeVisible();
    await page.getByRole("button", { name: "New Trip" }).click();
    const form = page.getByRole("form", { name: "New Trip" });
    await form.getByLabel("Name", { exact: true }).fill("Portugal");
    await pickDates(form, "2027-05-01", "2027-05-10");
    await expect(form.getByText("Sat 1 May → Mon 10 May · 10\u00a0days")).toBeVisible();
    await form.getByLabel("Home", { exact: true }).fill("Vienna");
    await form.getByRole("button", { name: "Create Trip" }).click();

    const stop = page.getByRole("form", { name: "New Stop" });
    // A name taken as typed: the New Destination fields, filled in by hand.
    await stop.getByRole("combobox", { name: "Destination" }).fill("Lisbon");
    await stop.getByRole("option", { name: "New Destination “Lisbon”" }).click();
    await expect(stop.getByLabel("Name", { exact: true })).toHaveValue("Lisbon");
    await stop.getByLabel("Local name").fill("Lisboa");
    await stop.getByLabel("Time zone").fill("Europe/Lisbon");
    await pickDates(stop, "2027-05-01", "2027-05-05");
    await stop.getByRole("button", { name: "Add Stop" }).click();

    await expect(page.getByRole("button", { name: "Stop 1: Lisbon, 4 nights" })).toBeVisible();
    // The new Stop is selected and still needs a Stay.
    await expect(page.getByText("No Stay yet: where will you sleep in Lisbon?")).toBeVisible();

    // It came with its Legs to and from Home, waiting for a Leg Option.
    const route = page.getByRole("list", { name: "Route" });
    await expect(
      route.getByRole("button", { name: "Leg Vienna to Lisbon, no Leg Option yet" }),
    ).toBeVisible();
    await expect(
      route.getByRole("button", { name: "Leg Lisbon to Vienna, no Leg Option yet" }),
    ).toBeVisible();
    await expect(route.getByRole("button", { name: "Add a Leg", exact: true })).toHaveCount(0);
    if (isMobile) return;
    await route
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: /^Leg Vienna to Lisbon/ }) })
      .getByRole("button", { name: "Add a Leg Option" })
      .click();
    const detail = page.getByRole("region", { name: "Details" });
    await expect(detail.getByRole("heading", { name: "Vienna → Lisbon" })).toBeVisible();
    // Nothing booked yet, but the train is the plan: one tap on the mode adds the Leg Option.
    await detail
      .getByRole("group", { name: "How do you plan to travel?" })
      .getByRole("button", { name: "Train" })
      .click();
    await expect(detail.getByRole("article", { name: "Train, selected" })).toBeVisible();
    const leg = route.getByRole("button", { name: "Leg Vienna to Lisbon: Train" });
    await expect(leg).toBeVisible();
  },
);

test("picking suggested cities fills in Home's time zone and the new Destination", async ({ page }) => {
  const email = `cities-${crypto.randomUUID()}@example.com`;
  expect((await page.request.post("/api/test/login", { data: { email, name: "Ana" } })).ok()).toBe(true);
  await page.goto("/");
  await page.getByRole("button", { name: "New Trip" }).click();
  const form = page.getByRole("form", { name: "New Trip" });
  await form.getByLabel("Name", { exact: true }).fill("Korea");
  await pickDates(form, "2027-05-01", "2027-05-10");
  await expect(form.getByText("Sat 1 May → Mon 10 May · 10\u00a0days")).toBeVisible();
  const home = form.getByRole("combobox", { name: "Home" });
  await home.fill("Seoul");
  await form.getByRole("option", { name: /^Seoul 서울/ }).click();
  await expect(home).toHaveValue("Seoul");
  await expect(form.getByLabel("Home time zone")).toHaveValue("Asia/Seoul");
  await form.getByRole("button", { name: "Create Trip" }).click();

  const stop = page.getByRole("form", { name: "New Stop" });
  const name = stop.getByRole("combobox", { name: "Destination" });
  await expect(name).toBeFocused();
  await name.fill("Busan");
  const busan = stop.getByRole("option", { name: /^Busan 부산/ });
  await expect(busan).toBeVisible();
  await name.press("ArrowDown");
  await expect(busan).toHaveAttribute("aria-selected", "true");
  await expect(name).toHaveAttribute("aria-activedescendant", (await busan.getAttribute("id"))!);
  await name.press("Enter");
  await expect(stop.getByRole("listbox")).toBeHidden();
  // The city turned the field into the New Destination, filled in and still editable.
  const fields = stop.getByRole("group", { name: "New Destination" });
  await expect(fields.getByLabel("Name", { exact: true })).toHaveValue("Busan");
  await expect(fields.getByLabel("Local name")).toHaveValue("부산");
  await expect(fields.getByLabel("Time zone")).toHaveValue("Asia/Seoul");
  // Its place is on the map before it is saved.
  await expect(page.getByRole("button", { name: "Busan, not saved yet" })).toBeVisible();
  // The calendar suggests the Trip's first 2 nights.
  await expect(stop.getByText("Sat 1 May → Mon 3 May · 2\u00a0nights")).toBeVisible();
  await stop.getByRole("button", { name: "Add Stop" }).click();

  await expect(page.getByRole("button", { name: "Stop 1: Busan, 2 nights" })).toBeVisible();
  const tripId = new URL(page.url()).pathname.split("/")[2]!;
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  expect(overview.trip.homeTimeZone).toBe("Asia/Seoul");
  expect(overview.destinations).toEqual([
    expect.objectContaining({
      name: "Busan",
      localName: "부산",
      lang: "ko",
      countryCode: "KR",
      timeZone: "Asia/Seoul",
    }),
  ]);
});

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

test("the calendar restarts on an earlier day and picks with the keyboard", async ({ page }) => {
  const { tripId, startDate } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route?add=5`);
  // The Destination field opens with its quick picks; close them to reach the calendar.
  await page.getByRole("combobox", { name: "Destination" }).press("Escape");
  const calendar = page.getByRole("group", { name: "Arrive and Depart" });
  const start = addDays(startDate, 3);
  await (await showDay(calendar, start)).click();
  // An earlier day starts again from there.
  await calendarDay(calendar, addDays(start, -1)).click();
  await expect(calendarDay(calendar, addDays(start, -1))).toHaveAttribute("aria-label", /Arrive/);
  await expect(calendarDay(calendar, addDays(start, -1))).toBeFocused();
  // Arrow keys move by day and preview the range; Enter picks.
  await page.keyboard.press("ArrowDown");
  await expect(calendarDay(calendar, addDays(start, 6))).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(calendarDay(calendar, addDays(start, 6))).toHaveAttribute("aria-selected", "true");
  await expect(calendar.getByText(/ · 7\u00a0nights$/)).toBeVisible();
  // Page Down moves to the same day a month on, paging the calendar along.
  await page.keyboard.press("PageDown");
  await expect(calendarDay(calendar, nextMonth(addDays(start, 6)))).toBeFocused();
});

/** The same day a month later, kept inside that month. */
function nextMonth(date: string) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}
