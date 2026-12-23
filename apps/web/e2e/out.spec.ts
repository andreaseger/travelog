import { expect, test } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// oxlint-disable-next-line no-empty-pattern -- Playwright wants the fixtures destructured
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "phone", "Out now is a phone screen");
});

test("phone: Out now lists what's near, puts it on today with one tap and moves it to tomorrow", async ({
  page,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/map`);

  const day = page.getByRole("region", { name: "Visits, Today" });
  await expect(day).toContainText("Shinsekai kushikatsu");
  await page.getByRole("button", { name: /^Nearby/ }).click();
  const nearby = page.getByRole("region", { name: "Nearby" });
  await expect(nearby).toContainText("Nearest to Shinsekai kushikatsu first");

  // One tap on the first row's button puts it on today, and it leaves the list.
  const add = nearby.getByRole("button", { name: /^(Add|Move) .+ to Today$/ }).first();
  const name = (await add.getAttribute("aria-label"))!.replace(/^(Add|Move) (.+) to Today$/, "$2");
  await add.click();
  await expect(nearby.getByRole("button", { name: new RegExp(`${name} to Today`) })).toHaveCount(0);
  await page.getByRole("button", { name: /^Day Plan · \d/ }).click();
  await day
    .getByRole("button", { name: new RegExp(name) })
    .first()
    .click();

  const card = page.getByRole("article", { name });
  await expect(card.getByRole("link", { name: "Navigate" })).toHaveAttribute(
    "href",
    /^https:\/\/www\.google\.com\/maps\/dir\//,
  );
  await card.getByRole("button", { name: /^Day 22/ }).click();
  await expect(card.getByRole("button", { name: /^Day 22/ })).toBeDisabled();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(day).not.toContainText(name);
  await page.reload();
  await expect(day).toContainText("Shinsekai kushikatsu");
  await expect(day).not.toContainText(name);
});

test("phone: with a position, distances count from you, and a find is pinned where you stand", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 34.6873, longitude: 135.5262 });
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/map`);

  await page.getByRole("button", { name: /^Nearby/ }).click();
  await expect(page.getByText("Nearest to you first")).toBeVisible();
  await page.getByRole("button", { name: "Add a find" }).click();
  const form = page.getByRole("form", { name: "New Idea" });
  await expect(form).toContainText("34.68730, 135.52620");
  await form.getByLabel("Name", { exact: true }).fill("Castle takoyaki stand");
  await form.getByRole("button", { name: "Add Idea" }).click();
  // It opens at once, ready for a day.
  const card = page.getByRole("article", { name: "Castle takoyaki stand" });
  await expect(card).toContainText("0 m from you");
  await card.getByRole("button", { name: /^Day 21/ }).click();
  const done = card.getByRole("checkbox", { name: "Castle takoyaki stand done" });
  await done.click();
  await expect(done).toBeChecked();
  await done.click();
  await expect(done).not.toBeChecked();
});

test("phone: changing plans works offline and syncs later", async ({ page, context }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/map`);
  const day = page.getByRole("region", { name: "Visits, Today" });
  const name = "Teamwork okonomiyaki dinner";
  await expect(day).toContainText(name);

  await context.setOffline(true);
  await day.getByRole("button", { name }).first().click();
  await page.getByRole("button", { name: /^Take off Day 21/ }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(day).not.toContainText(name);
  await page.getByRole("button", { name: /^Nearby/ }).click();
  await page.getByRole("button", { name: `Add ${name} to Today` }).click();
  await page.getByRole("button", { name: /^Day Plan · \d/ }).click();
  await expect(day).toContainText(name);
  await expect(day).toContainText("waiting");
  await context.setOffline(false);
  await expect(day).not.toContainText("waiting");
  await page.reload();
  await expect(day).toContainText(name);
});
