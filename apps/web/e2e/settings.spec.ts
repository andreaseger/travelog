import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// The defaults for all Trips are one for the whole e2e server: a test that changes one picks a
// setting no other test looks at, and puts it back.

const overviewOf = async (page: Page, tripId: string) =>
  (await page.request.get(`/api/trips/${tripId}`)).json();

async function stopPath(page: Page, tripId: string, name: string) {
  const { destinations, stops } = await overviewOf(page, tripId);
  const destination = destinations.find((d: { name: string }) => d.name === name);
  const stop = stops.find((s: { destinationId: string }) => s.destinationId === destination.id);
  return { path: `/trips/${tripId}/stops/${stop.id}`, destinationId: destination.id as string };
}
const setting = (page: Page, name: string) => page.getByRole("group", { name, exact: true });

/** Does what changes a setting and waits until it is saved: it shows at once, but leaving the page would lose it. */
async function saved(page: Page, change: () => Promise<unknown>) {
  const answer = page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok());
  await change();
  await answer;
}

test("desktop: a default shows on a Trip and its Stops until they set their own, and again after", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "the phone test uses another setting");
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  // Not opened from a Trip: it leads back to all of them, whichever was open before.
  await expect(page.getByRole("banner").getByRole("link", { name: "All Trips" })).toBeVisible();
  const prices = setting(page, "New prices in");
  await saved(page, () => prices.getByRole("combobox").selectOption("CHF"));
  await expect(prices.getByRole("button", { name: "Back to EUR" })).toBeVisible();

  await page.goto(`/trips/${tripId}/route`);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Trip settings" }).click();
  await expect(prices.getByRole("combobox")).toHaveValue("CHF");
  await prices.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Account" }).click();
  await page.getByRole("banner").getByRole("link", { name: "Korea → Japan" }).click();
  await expect(page).toHaveURL(new RegExp(`/trips/${tripId}/route`));
  await page.goto(`/trips/${tripId}/settings`);
  await expect(prices).toContainText("From Settings");
  await saved(page, () => prices.getByRole("combobox").selectOption("USD"));
  await expect(prices.getByRole("button", { name: "Back to CHF" })).toBeVisible();

  const osaka = await stopPath(page, tripId, "Osaka");
  await page.goto(osaka.path);
  await expect(prices.getByRole("combobox")).toHaveValue("USD");
  await expect(prices).toContainText("From Trip settings");
  await saved(page, () => prices.getByRole("combobox").selectOption("JPY"));
  await expect(prices.getByRole("button", { name: "Back to USD" })).toBeVisible();

  // The distance shows where it comes from too, beside the Ideas it is about.
  await page.getByRole("button", { name: /^Within 130 km of Osaka/ }).click();
  const reach = setting(page, "How far around Osaka");
  await expect(reach).toContainText("From Settings");
  await saved(page, () => reach.getByRole("button", { name: "200 km" }).click());
  await saved(page, () => reach.getByRole("button", { name: "Back to 130 km" }).click());
  await expect(reach).toContainText("From Settings");

  await page.goto(`/trips/${tripId}/settings`);
  const stops = page.getByRole("region", { name: "Stops with their own values" });
  await expect(stops.getByRole("listitem")).toHaveText(/Osaka.*new prices in JPY/);
  await saved(page, () => prices.getByRole("button", { name: "Back to CHF" }).click());
  await expect(prices).toContainText("From Settings");
  await page.reload();
  await expect(prices.getByRole("combobox")).toHaveValue("CHF");

  await page.goto("/settings");
  const trips = page.getByRole("region", { name: "Trips with their own values" });
  await expect(trips.getByRole("listitem")).toContainText("local names Japanese and Korean");
  await prices.getByRole("button", { name: "Back to EUR" }).click();
  await expect(prices.getByRole("combobox")).toHaveValue("EUR");
  await expect(prices.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
});

test("phone: local names for all Trips, more of them on one Trip, and back", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the desktop test uses another setting");
  await signInWithDemoTrip(page);
  const plain = await page.request.post("/api/trips", {
    data: { name: "Plain", startDate: "2031-05-01", endDate: "2031-05-09" },
  });
  const { id } = (await plain.json()) as { id: string };
  await page.goto(`/trips/${id}/more`);
  await page.getByRole("link", { name: /^Settings/ }).click();
  const names = setting(page, "Local names");
  await names.getByRole("button", { name: "Thai", exact: true }).click();
  await expect(names.getByRole("button", { name: "Back to none" })).toBeVisible();

  await page.goto(`/trips/${id}/more`);
  await page.getByRole("link", { name: /^Trip settings/ }).click();
  await expect(names.getByRole("button", { name: "Thai", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(names).toContainText("From Settings");
  await names.getByRole("button", { name: "Korean", exact: true }).click();
  // The Trip takes the list over and adds to it.
  await expect(names.getByRole("button", { name: "Thai", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await names.getByRole("button", { name: "Back to Thai" }).click();
  await expect(names.getByRole("button", { name: "Korean", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  await page.goto("/settings");
  await names.getByRole("button", { name: "Back to none" }).click();
  await expect(names.getByRole("button", { name: "Thai", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("local names show only in the languages switched on, except to the driver", async ({ page }) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  const { path } = await stopPath(page, tripId, "Osaka");
  await page.goto(path);
  const text = page.locator("body");
  await expect(text).toContainText("Osaka 大阪");

  await page.goto(`/trips/${tripId}/settings`);
  const names = setting(page, "Local names");
  await names.getByRole("button", { name: "Japanese", exact: true }).click();
  await expect(names.getByRole("button", { name: "Japanese", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect.poll(async () => (await overviewOf(page, tripId)).trip.localNames).toEqual(["ko"]);

  await page.goto(`${path}?day=${today}`);
  await expect(page.getByRole("button", { name: /^Shinsekai kushikatsu/ }).first()).toBeVisible();
  await expect(text).not.toContainText("新世界");
  await page
    .getByRole("button", { name: /^Shinsekai kushikatsu/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Show driver" }).click();
  await expect(page.getByRole("dialog").filter({ hasText: "ここまでお願いします" })).toContainText("新世界");
});

test("one place hides its local name", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  const { path } = await stopPath(page, tripId, "Osaka");
  await page.goto(path);
  const title = page.getByRole("heading", { level: 1, name: /Osaka/ });
  await expect(title).toHaveText(/Osaka 大阪$/);
  const form = page.getByRole("form", { name: "Local name of Osaka" });
  await form.getByRole("checkbox", { name: /Hide this local name/ }).check();
  await form.getByRole("button", { name: "Save local name" }).click();
  await expect(title).toHaveText(/Osaka$/);
  await expect(form.getByLabel("Local name", { exact: true })).toHaveValue("大阪");
});

test("a price starts in the Stop's currency and says about how much it is", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  const set = async (name: string) => {
    const { destinationId, path } = await stopPath(page, tripId, name);
    await page.request.patch(`/api/trips/${tripId}/destinations/${destinationId}`, {
      data: { currency: "JPY" },
    });
    return path;
  };
  await page.goto(await set("Osaka"));
  await page.getByRole("button", { name: "Add a Stay" }).click();
  const stay = page.getByRole("form", { name: "New Stay" });
  await stay.getByLabel("Name", { exact: true }).fill("Harbour Rooms");
  await expect(stay.getByLabel("Currency")).toHaveValue("JPY");
  await stay.getByLabel("Price").fill("26400");
  await expect(stay).toContainText("≈ €165");
  await stay.getByRole("button", { name: "Add Stay" }).click();
  await expect(page.getByText("¥26,400 · ≈ €165")).toBeVisible();

  // The same for one ride of a Leg with a Stopover: Kyoto → Nagoya.
  await set("Kyoto");
  const { legs } = await overviewOf(page, tripId);
  const leg = legs.find((l: { stopovers: unknown[] }) => l.stopovers.length > 0);
  const added = await page.request.post(`/api/trips/${tripId}/legs/${leg.id}/options`, {
    data: { mode: "bus", title: "Slow bus", ride: { from: null, to: leg.stopovers[0].key } },
  });
  expect(added.ok()).toBe(true);
  await page.goto(`/trips/${tripId}/legs/${leg.id}`);
  const option = page.getByRole("region", { name: "Leg Option Slow bus" });
  await option.getByRole("button", { name: "Edit Leg Option" }).click();
  await expect(option.getByLabel("Currency")).toHaveValue("JPY");
  await option.getByLabel("Price").fill("20");
  await option.getByLabel("Currency").fill("usd");
  await expect(option).toContainText("≈ €18");
  await option.getByRole("button", { name: "Save" }).click();
  await expect(option).toContainText("$20 · ≈ €18");
});

test("a Visit has a price too, saved when the field is left", async ({ page, isMobile }) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  const { path } = await stopPath(page, tripId, "Osaka");
  await page.goto(`${path}?day=${today}`);
  await page
    .getByRole("button", { name: /^Shinsekai kushikatsu/ })
    .first()
    .click();
  if (isMobile) await page.getByRole("button", { name: /^Edit/ }).click();
  const price = page.getByLabel("Price");
  await price.fill("1600");
  await page.getByLabel("Currency").fill("JPY");
  await page.getByLabel("Currency").press("Enter");
  await expect(page.getByText("≈ €10", { exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const plan = await (await page.request.get(`/api/trips/${tripId}/days/${today}`)).json();
      return plan.items.map((i: { entry?: { price: number | null } }) => i.entry?.price ?? 0);
    })
    .toContain(1600);
});

test("a new country's currency is offered once: accepted for its Stops, or turned down for good", async ({
  page,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  // Its own, as another test changes the one for all Trips meanwhile.
  await page.request.patch(`/api/trips/${tripId}`, { data: { currency: "EUR" } });
  const offer = page.getByRole("status").filter({ hasText: "?" });
  // The Conflict comes first, on every page. Once it is solved, a Stop asks about its own country.
  await page.goto(`/trips/${tripId}/route`);
  await expect(page.getByText("1 Conflict")).toBeVisible();
  await expect(offer).toHaveCount(0);
  await page.goto((await stopPath(page, tripId, "Seoul")).path);
  await expect(page.getByRole("heading", { level: 1, name: /Seoul/ })).toBeVisible();
  await expect(offer).toHaveCount(0);
  const { stops } = await overviewOf(page, tripId);
  const kyoto = stops[3];
  await page.request.patch(`/api/trips/${tripId}/stays/${kyoto.stays[0].id}`, {
    data: { checkInDate: kyoto.arriveDate },
  });
  await page.goto((await stopPath(page, tripId, "Seoul")).path);
  await expect(offer).toContainText("Use South Korean won in Seoul and Busan?");
  await offer.getByRole("button", { name: "Yes" }).click();
  await expect(offer).toHaveCount(0);
  const { path } = await stopPath(page, tripId, "Osaka");
  await page.goto(path);
  await expect(offer).toContainText("Use Japanese yen in Osaka, Kyoto and Tokyo?");
  await offer.getByRole("button", { name: "No thanks" }).click();
  await expect(offer).toHaveCount(0);
  await expect
    .poll(async () =>
      (await overviewOf(page, tripId)).destinations.map((d: { currency: string }) => d.currency).toSorted(),
    )
    .toEqual(["EUR", "EUR", "EUR", "KRW", "KRW"]);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: /Osaka/ })).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test("a Stop's travel mode gives its Hops their mode, and one set on a Hop wins", async ({
  page,
  isMobile,
}) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  const { path } = await stopPath(page, tripId, "Osaka");
  const modes = async () => {
    const plan = await (await page.request.get(`/api/trips/${tripId}/days/${today}`)).json();
    return plan.items.flatMap((i: { hop: { mode: string } | null }) => i.hop?.mode ?? []) as string[];
  };
  const before = await modes();
  expect(before).toContain("transit");
  await page.goto(path);
  const mode = setting(page, "Travel mode");
  await expect(mode).toContainText("From Settings");
  await expect(mode.getByRole("combobox")).toHaveValue("transit");
  await mode.getByRole("combobox").selectOption("taxi");
  await expect(mode.getByRole("button", { name: "Back to transit" })).toBeVisible();
  // The short ones are still walked.
  await expect.poll(modes).toEqual(before.map((m) => (m === "transit" ? "taxi" : m)));

  await page.goto(`${path}?day=${today}`);
  await page
    .getByRole("button", { name: /^Shinsekai kushikatsu/ })
    .first()
    .click();
  // The phone has a card for the place first.
  if (isMobile) await page.getByRole("button", { name: /^Edit Time, duration/ }).click();
  await page.getByLabel("Mode", { exact: true }).selectOption("car");
  await expect.poll(modes).toContain("car");
  await page.goto(`/trips/${tripId}/settings`);
  await expect(page.getByRole("region", { name: "Stops with their own values" })).toContainText(
    "travel mode taxi",
  );
});

/** A device's screen lock that always says yes, holding its own passkeys. */
async function addAuthenticator(cdp: CDPSession) {
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return authenticatorId;
}

test("passkeys: add two, rename one, remove both", async ({ page, context }) => {
  const { email } = await signInWithDemoTrip(page, "Pia");
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const first = await addAuthenticator(cdp);
  await page.goto("/settings");
  await expect(page.getByRole("region", { name: "Account" })).toContainText(email);
  await expect(page.getByText("You have no passkey yet.")).toBeVisible();
  const add = page.getByRole("button", { name: "Add a passkey" });
  const rows = page.getByRole("list", { name: "Your passkeys" }).getByRole("listitem");
  await add.click();
  await expect(rows).toHaveCount(1);

  // The same device again is refused in words; another device adds a second one.
  await add.click();
  await expect(page.getByText("This device already has a passkey for Travelog")).toBeVisible();
  await expect(rows).toHaveCount(1);
  await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: first });
  await addAuthenticator(cdp);
  await add.click();
  await expect(rows).toHaveCount(2);

  await rows
    .first()
    .getByRole("button", { name: /^Rename/ })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Passkey name").fill("Old laptop");
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(rows.first()).toContainText("Old laptop");

  await page.getByRole("button", { name: "Remove Old laptop" }).click();
  await expect(dialog).not.toContainText("last passkey");
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await rows
    .first()
    .getByRole("button", { name: /^Remove/ })
    .click();
  await expect(dialog).toContainText(`last passkey. You can still sign in with a link sent to ${email}`);
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("You have no passkey yet.")).toBeVisible();
});

test("About offers the newest Android app to download, and its release", async ({ page }) => {
  await signInWithDemoTrip(page);
  await page.goto("/settings#about");
  const about = page.getByRole("region", { name: "About" });
  await expect(about).toContainText("Android app 2026.12.4 (12.4 MB)");
  await expect(about.getByRole("link", { name: "Release on GitHub" })).toHaveAttribute(
    "href",
    /\/releases\/tag\/android-2026\.12\.4$/,
  );
  const download = page.waitForEvent("download");
  await about.getByRole("link", { name: "Download APK" }).click();
  expect((await download).suggestedFilename()).toBe("travelog-2026.12.4.apk");
});
