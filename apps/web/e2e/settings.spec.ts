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

test("a default shows on a Trip and its Stops until they set their own, and again after", async ({
  page,
}) => {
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
