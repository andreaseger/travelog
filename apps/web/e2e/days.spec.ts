import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// The demo Trip's today is Day 21 in Osaka: Umeda Sky Building (done), Shinsekai kushikatsu,
// then the okonomiyaki dinner with a 19:00 Anchor. Day 22 is the Day Trip to Nara.

// oxlint-disable-next-line no-empty-pattern -- Playwright wants the fixtures destructured
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "phone", "Days is a phone screen");
});

const planOf = (page: Page) => page.getByRole("region", { name: "Plan", exact: true });
const nearbyOf = (page: Page) => page.getByRole("region", { name: "Nearby", exact: true });
const planTab = (page: Page) => page.getByRole("button", { name: /^Plan · \d/ });
const nearbyTab = (page: Page) => page.getByRole("button", { name: /^Nearby · \d/ });
const dayButton = (page: Page, day: RegExp) =>
  page.getByRole("navigation", { name: "Days" }).getByRole("button", { name: day });
/** The name in the first row's button that puts it on the day shown. */
const firstToAdd = async (nearby: Locator, day: string) => {
  const add = nearby.getByRole("button", { name: new RegExp(`^(Add|Move) .+ to ${day}$`) }).first();
  const label = (await add.getAttribute("aria-label"))!;
  return { add, name: label.replace(/^(Add|Move) (.+) to .+$/, "$2") };
};

test("phone: a Trip opens on today with its map, what is next up and what is near", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Today · Osaka" })).toBeVisible();
  await expect(dayButton(page, /^Today, Day 21/)).toHaveAttribute("aria-pressed", "true");
  const map = page.getByRole("region", { name: "Map of Osaka" });
  await expect(map.getByRole("button", { name: /Shinsekai kushikatsu/ })).toBeVisible();
  await expect(page.getByRole("article", { name: "Next up" })).toContainText("Shinsekai kushikatsu");

  await nearbyTab(page).click();
  const nearby = nearbyOf(page);
  await expect(nearby).toContainText("Nearest to Shinsekai kushikatsu first");

  // One tap on the first row's button puts it on today, and it leaves the list.
  const { add, name } = await firstToAdd(nearby, "Today");
  await add.click();
  await expect(nearby.getByRole("button", { name: `${name} to Today` })).toHaveCount(0);
  await planTab(page).click();
  await planOf(page).getByRole("button", { name }).first().click();

  const card = page.getByRole("article", { name });
  await expect(card.getByRole("link", { name: "Navigate" })).toHaveAttribute(
    "href",
    /^https:\/\/www\.google\.com\/maps\/dir\//,
  );
  await card.getByRole("button", { name: /^Day 22/ }).click();
  await expect(card.getByRole("button", { name: /^Day 22/ })).toBeDisabled();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(planOf(page)).not.toContainText(name);
  await page.reload();
  await expect(planOf(page)).toContainText("Shinsekai kushikatsu");
  await expect(planOf(page)).not.toContainText(name);
});

test("phone: another day has the same map, plan and Nearby, and today is one tap back", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days`);
  await dayButton(page, /^Day 22 · /).click();
  await expect(page).toHaveURL(/\/days\?date=\d{4}-\d{2}-\d{2}$/);
  await expect(dayButton(page, /^Day 22 · /)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("list", { name: /^Day Plan/ })).toContainText("Todai-ji");
  await expect(page.getByRole("article", { name: "Next up" })).toHaveCount(0);

  // Near the day's own Visits, in Nara, although the Stop is Osaka.
  await nearbyTab(page).click();
  await expect(nearbyOf(page)).toContainText("Nearest to the day's Visits first");
  await expect(nearbyOf(page)).toContainText(/m from (Todai-ji|Naramachi|Kasuga Taisha)/);

  // The list picked stays from day to day; the tab leads back to today.
  await dayButton(page, /^Today, /).click();
  await expect(nearbyOf(page)).toBeVisible();
  await dayButton(page, /^Day 23 · /).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Days" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Today/ })).toBeVisible();
});

test("phone: free time in a day to come leads to what is near, and what is added goes into it", async ({
  page,
  context,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days`);
  await dayButton(page, /^Day 22 · /).click();
  const rows = page.getByRole("list", { name: /^Day Plan/ }).getByRole("listitem");
  const gap = rows.filter({ has: page.getByRole("button", { name: /see what's near$/ }) }).first();
  await expect(gap).toBeVisible();
  const at = (await rows.allTextContents()).findIndex((text) => text.includes("see what's near"));

  await gap.getByRole("button", { name: /see what's near$/ }).click();
  const nearby = nearbyOf(page);
  await expect(nearby.getByRole("button", { name: /^Near .+ Show what is near the day/ })).toBeVisible();
  // In its place at once, also before the server has it.
  await context.setOffline(true);
  await nearby.getByRole("button", { name: /^Move Shinsekai kushikatsu to / }).click();
  const name = "Shinsekai kushikatsu";
  await expect(rows.nth(at + 1)).toContainText(name);
  await expect(rows.nth(at + 1)).toContainText("waiting");
  await context.setOffline(false);
  await expect(rows.nth(at + 1)).not.toContainText("waiting");
  await page.reload();
  await expect(rows.nth(at + 1)).toContainText(name);
});

test("phone: with a position, distances count from you, and a find is pinned where you stand", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 34.6873, longitude: 135.5262 });
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days`);

  await nearbyTab(page).click();
  await expect(page.getByText("Nearest to you first")).toBeVisible();
  await page.getByRole("button", { name: "Add a place to Today" }).click();
  await page.getByRole("button", { name: /^Record a find/ }).click();
  const form = page.getByRole("form", { name: "New Idea" });
  await expect(form).toContainText("34.68730, 135.52620");
  await form.getByLabel("Name", { exact: true }).fill("Castle takoyaki stand");
  await form.getByRole("button", { name: "Add to Today" }).click();
  // On the day at once, and its card is open.
  const card = page.getByRole("article", { name: "Castle takoyaki stand" });
  await expect(card).toContainText("0 m from you");
  const done = card.getByRole("checkbox", { name: "Castle takoyaki stand done" });
  await done.click();
  await expect(done).toBeChecked();
  await done.click();
  await expect(done).not.toBeChecked();
});

test("phone: changing plans works offline and syncs later", async ({ page, context }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days`);
  const plan = planOf(page);
  const name = "Teamwork okonomiyaki dinner";
  await expect(plan).toContainText(name);

  await context.setOffline(true);
  await plan.getByRole("button", { name }).first().click();
  await page.getByRole("button", { name: /^Take off Day 21/ }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(plan).not.toContainText(name);
  await nearbyTab(page).click();
  await page.getByRole("button", { name: `Add ${name} to Today` }).click();
  await planTab(page).click();
  await expect(plan).toContainText(name);
  await expect(plan).toContainText("waiting");
  await context.setOffline(false);
  await expect(plan).not.toContainText("waiting");
  await page.reload();
  await expect(plan).toContainText(name);
});
