import { expect, test, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "16 Dec" for Day n of a Trip starting on `start`. */
function dayLabel(start: string, n: number) {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n - 1);
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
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
    await expect(route.getByText("Conflict", { exact: true })).toBeVisible();
    await expect(route.getByText(/Gion Machiya Stay is booked/)).toBeVisible();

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
    await expect(kyoto).toContainText(`${dayLabel(startDate, 27)} → ${dayLabel(startDate, 32)}`);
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
  await form.getByLabel("Leave home").fill("2027-05-01");
  await form.getByLabel("Back home").fill("2027-05-10");
  await form.getByLabel("Home", { exact: true }).fill("Vienna");
  await form.getByRole("button", { name: "Create Trip" }).click();

  const stop = page.getByRole("form", { name: "New Stop" });
  await stop.getByLabel("Name", { exact: true }).fill("Lisbon");
  await stop.getByLabel("Local name").fill("Lisboa");
  await stop.getByLabel("Time zone").fill("Europe/Lisbon");
  await stop.getByLabel("Arrive").fill("2027-05-01");
  await stop.getByLabel("Depart").fill("2027-05-05");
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
  await expect(detail.getByRole("form", { name: "New Leg Option" })).toBeVisible();
});

test("picking suggested cities fills in Home's time zone and the new Destination", async ({ page }) => {
  const email = `cities-${crypto.randomUUID()}@example.com`;
  expect((await page.request.post("/api/test/login", { data: { email, name: "Ana" } })).ok()).toBe(true);
  await page.goto("/");
  await page.getByRole("button", { name: "New Trip" }).click();
  const form = page.getByRole("form", { name: "New Trip" });
  await form.getByLabel("Name", { exact: true }).fill("Korea");
  await form.getByLabel("Leave home").fill("2027-05-01");
  await form.getByLabel("Back home").fill("2027-05-10");
  const home = form.getByRole("combobox", { name: "Home" });
  await home.fill("Seoul");
  await form.getByRole("option", { name: /^Seoul 서울/ }).click();
  await expect(home).toHaveValue("Seoul");
  await expect(form.getByLabel("Home time zone")).toHaveValue("Asia/Seoul");
  await form.getByRole("button", { name: "Create Trip" }).click();

  const stop = page.getByRole("form", { name: "New Stop" });
  const name = stop.getByRole("combobox", { name: "Name" });
  await name.fill("Busan");
  const busan = stop.getByRole("option", { name: /^Busan 부산/ });
  await expect(busan).toBeVisible();
  await name.press("ArrowDown");
  await expect(busan).toHaveAttribute("aria-selected", "true");
  await expect(name).toHaveAttribute("aria-activedescendant", (await busan.getAttribute("id"))!);
  await name.press("Enter");
  await expect(stop.getByRole("listbox")).toBeHidden();
  await expect(stop.getByLabel("Local name")).toHaveValue("부산");
  await expect(stop.getByLabel("Time zone")).toHaveValue("Asia/Seoul");
  await stop.getByLabel("Arrive").fill("2027-05-01");
  await stop.getByLabel("Depart").fill("2027-05-04");
  await stop.getByRole("button", { name: "Add Stop" }).click();

  await expect(page.getByRole("button", { name: "Stop 1: Busan, 3 nights" })).toBeVisible();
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
