import { expect, test, type Locator, type Page } from "@playwright/test";
import { calendarDay, pickDates, showDay, signInWithDemoTrip } from "./fixtures.ts";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "16 Dec" for Day n of a Trip starting on `start`. */
function dayLabel(start: string, n: number) {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n - 1);
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}

/** "29 Dec – 3 Jan" or, in one month, "11 – 23 Dec": Day `from` to Day `to` as the Route writes it. */
function dayRange(start: string, from: number, to: number) {
  const [a, b] = [dayLabel(start, from), dayLabel(start, to)];
  const sameMonth = a.split(" ")[1] === b.split(" ")[1];
  return `${sameMonth ? a.split(" ")[0] : a} – ${b}`;
}

const stopButtons = (page: Page) =>
  page.getByRole("list", { name: "Route" }).getByRole("button", { name: /^Stop \d/ });

test.describe("desktop", () => {
  test.beforeEach(({ isMobile }) => test.skip(isMobile, "desktop layout"));

  test("the Route shows the Stops in order with the Conflict, and selecting another Leg Option updates it", async ({
    page,
  }) => {
    const { tripId } = await signInWithDemoTrip(page);
    await page.goto(`/trips/${tripId}/route`);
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

  test("another Leg Option gets a booking, its title follows its mode, and selecting it shows its times", async ({
    page,
  }) => {
    const { tripId } = await signInWithDemoTrip(page);
    await page.goto(`/trips/${tripId}/route`);
    await page.getByRole("button", { name: "Leg Seoul to Busan: KTX 10:00" }).click();
    const detail = page.getByRole("region", { name: "Details" });
    await detail.getByRole("button", { name: "Add another Leg Option" }).click();
    await detail
      .getByRole("group", { name: "Another Leg Option by" })
      .getByRole("button", { name: "Car" })
      .click();
    const car = detail.getByRole("article", { name: "Car" });
    await expect(car).toBeVisible();

    // The title was only the mode's name, so it follows the mode.
    await car.getByRole("button", { name: "Change the mode of Car" }).click();
    const edit = detail.getByRole("region", { name: "Edit Car" });
    await edit.getByRole("button", { name: "Bus" }).click();
    await edit.getByRole("button", { name: "Save" }).click();
    const bus = detail.getByRole("article", { name: "Bus", exact: true });
    await expect(bus).toBeVisible();

    await bus.getByRole("button", { name: "Add booking" }).click();
    const form = detail.getByRole("form", { name: "Booking for Bus" });
    // Typed without the colon, on the 24-hour clock in every browser.
    await form.getByLabel("Time").first().fill("810");
    await form.getByLabel("Time").last().fill("1235");
    await form.getByLabel("Booking reference").fill("KOBUS-4711");
    // A booking reference ticks Booked.
    await expect(form.getByRole("checkbox", { name: /Booked/ })).toBeChecked();
    await form.getByRole("button", { name: "Save booking" }).click();

    await expect(bus.getByText("08:10 → 12:35")).toBeVisible();
    await expect(bus.getByText("Ref KOBUS-4711")).toBeVisible();
    await expect(bus.getByText(/^Booked/)).toBeVisible();
    await bus.getByRole("button", { name: "Select Bus" }).click();
    await expect(page.getByRole("button", { name: "Leg Seoul to Busan: Bus" })).toContainText(
      "08:10 → 12:35",
    );
  });

  test("adding a night with 'shorten the next Stop' moves only the next Stop's arrival", async ({ page }) => {
    const { tripId, startDate } = await signInWithDemoTrip(page);
    await page.goto(`/trips/${tripId}/route`);
    await page.getByRole("button", { name: "Stop 3: Osaka, 7 nights" }).click();
    await page.getByRole("button", { name: "One night more" }).click();
    await page.getByRole("button", { name: "Shorten Kyoto" }).click();

    await expect(page.getByRole("button", { name: "Stop 3: Osaka, 8 nights" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop 4: Kyoto, 5 nights" })).toBeVisible();
    const kyoto = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: /^Stop 4: Kyoto/ }) });
    await expect(kyoto).toContainText(dayRange(startDate, 27, 32));
    // Tokyo didn't move.
    await expect(page.getByRole("button", { name: "Stop 5: Tokyo, 17 nights" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Osaka: 8 nights" })).toBeVisible();
  });
});

test("phone: the Route tab lists the Stops and opens a Leg in a sheet", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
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

test("a new Trip from the list gets its first Stop and its Legs", async ({ page }, info) => {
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
  await expect(route.getByRole("button", { name: "Leg Vienna to Lisbon, no Leg Option yet" })).toBeVisible();
  await expect(route.getByRole("button", { name: "Leg Lisbon to Vienna, no Leg Option yet" })).toBeVisible();
  await expect(route.getByRole("button", { name: "Add a Leg", exact: true })).toHaveCount(0);
  if (info.project.name === "phone") return;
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
});

/** The New Stop's place on a map before it is saved: the Route map, or on the phone the form's own. */
async function expectPreviewPin(page: Page, form: Locator, name: string, isMobile: boolean) {
  if (isMobile) await expect(form.getByRole("img", { name: `Map: ${name}, not saved yet` })).toBeVisible();
  else await expect(page.getByRole("button", { name: `${name}, not saved yet` })).toBeVisible();
}

test("picking suggested cities fills in Home's time zone and the new Destination", async ({
  page,
  isMobile,
}) => {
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
  await expectPreviewPin(page, stop, "Busan", isMobile);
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

test("a new Stop's dates are picked on one calendar within the Trip, which adding the Stop never moves", async ({
  page,
}) => {
  const { tripId, startDate, endDate } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route?add=5`);
  const form = page.getByRole("form", { name: "New Stop" });
  await form.getByRole("combobox", { name: "Destination" }).fill("Busan");
  await form
    .getByRole("group", { name: "In this Trip" })
    .getByRole("option", { name: /^Busan 부산/ })
    .click();
  const calendar = form.getByRole("group", { name: "Arrive and Depart" });
  // Tokyo runs to the Trip end, so the suggestion is the Trip's last 2 nights, overlapping it.
  await expect(calendar.getByText(/ · 2\u00a0nights$/)).toBeVisible();
  await expect(calendarDay(calendar, addDays(endDate, -2))).toHaveAttribute("aria-label", /Arrive/);
  await expect(calendarDay(calendar, addDays(endDate, -1))).toHaveAttribute(
    "aria-label",
    /Stop 5 Tokyo night/,
  );
  // The day after the Trip can't be picked (it is in the month shown unless the Trip ends on a
  // month's last day; the calendar never pages past the Trip).
  const dayAfter = addDays(endDate, 1);
  if (dayAfter.slice(0, 7) === endDate.slice(0, 7)) {
    const after = calendarDay(calendar, dayAfter);
    await expect(after).toHaveAttribute("aria-label", /Outside the Trip: change the Trip's dates first/);
    await expect(after).toHaveAttribute("aria-disabled", "true");
    await after.click({ force: true });
    await expect(calendarDay(calendar, addDays(endDate, -2))).toHaveAttribute("aria-label", /Arrive/);
  }

  const arrive = addDays(endDate, -5);
  const depart = addDays(endDate, -3);
  await (await showDay(calendar, arrive)).click();
  await expect(calendarDay(calendar, arrive)).toHaveAttribute("aria-label", /Arrive/);
  // Hovering a later day previews the range up to it.
  await (await showDay(calendar, depart)).hover();
  await expect(calendarDay(calendar, addDays(endDate, -4))).toHaveAttribute("data-range", "");
  await calendarDay(calendar, depart).click();
  await expect(calendar.getByText(/ · 2\u00a0nights$/)).toBeVisible();
  await form.getByRole("button", { name: "Add Stop" }).click();

  await expect(page.getByRole("button", { name: "Stop 6: Busan, 2 nights" })).toBeVisible();
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  expect(overview.trip).toMatchObject({ startDate, endDate });
  expect(overview.stops.at(-1)).toMatchObject({ arriveDate: arrive, departDate: depart });
});

test("the Trip's dates open from the Route header, and moving the start moves everything with it", async ({
  page,
}) => {
  const { tripId, startDate, endDate } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route`);
  await page.getByRole("button", { name: /^Trip dates .*: change$/ }).click();
  const form = page.getByRole("form", { name: "Trip dates" });
  const calendar = form.getByRole("group", { name: "Leave home and Back home" });
  await (await showDay(calendar, addDays(startDate, 7))).click();

  const move = form.getByRole("checkbox", { name: /Move everything with it/ });
  await expect(move).toBeChecked();
  await expect(form.getByText(/Every Stop, Stay, Leg and Day Plan moves 7\u00a0days later/)).toBeVisible();
  await expect(form.getByText(/booked Stays and Legs keep their dates and become Conflicts/)).toBeVisible();
  await expect(form.getByText(/keeping its 49\u00a0days, or pick another day/)).toBeVisible();
  await form.getByRole("button", { name: "Save dates" }).click();

  await expect(
    page.getByRole("status").filter({ hasText: "Everything moved 7\u00a0days later" }),
  ).toBeVisible();
  // Seoul was Day 2 to Day 14: now a week later.
  const seoul = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: /^Stop 1: Seoul/ }) });
  await expect(seoul).toContainText(dayRange(startDate, 9, 21));
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  expect(overview.trip).toMatchObject({ startDate: addDays(startDate, 7), endDate: addDays(endDate, 7) });
  expect(overview.stops[0]).toMatchObject({ arriveDate: addDays(startDate, 8) });
});

test("typing a Destination already in the Trip picks it, with no New Destination fields", async ({
  page,
  isMobile,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route?add=5`);
  const form = page.getByRole("form", { name: "New Stop" });
  const field = form.getByRole("combobox", { name: "Destination" });
  await expect(field).toBeFocused();
  // Before typing, the Trip's Destinations are quick picks, the latest Stop first.
  const trip = form.getByRole("group", { name: "In this Trip" });
  await expect(trip.getByRole("option")).toHaveText([/^Tokyo/, /^Kyoto/, /^Osaka/, /^Busan/, /^Seoul/]);

  // "o" finds the Trip's Destinations first, then cities.
  await field.fill("o");
  await expect(trip.getByRole("option").first()).toHaveText(/^Osaka 大阪\s*Stop 3/);
  await expect(form.getByRole("group", { name: "Cities" }).getByRole("option").first()).toBeVisible();

  await field.fill("Osa");
  await expect(trip.getByRole("option")).toHaveText([/^Osaka/]);
  await field.press("ArrowDown");
  await expect(field).toHaveAttribute(
    "aria-activedescendant",
    (await trip.getByRole("option").getAttribute("id"))!,
  );
  await expectPreviewPin(page, form, "Osaka", isMobile);
  await field.press("Enter");
  await expect(field).toHaveValue("Osaka");
  await expect(form.getByRole("group", { name: "New Destination" })).toHaveCount(0);
  await expect(form.getByLabel("Time zone")).toHaveCount(0);
  await form.getByRole("button", { name: "Add Stop" }).click();

  await expect(page.getByRole("button", { name: "Stop 6: Osaka, 2 nights" })).toBeVisible();
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  expect(overview.destinations.filter((d: { name: string }) => d.name === "Osaka")).toHaveLength(1);
});

test("desktop: the calendar restarts on an earlier day and picks with the keyboard", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "keyboard");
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
