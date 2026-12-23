import { expect, test, type Locator } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// The demo Trip's today is Day 21 in Osaka: Umeda Sky Building (done), Shinsekai kushikatsu,
// then the okonomiyaki dinner with a 19:00 Anchor. Day 22 is the Day Trip to Nara.

const phoneOnly = (name: string) => test.skip(name !== "phone", "phone screen");
const desktopOnly = (name: string) => test.skip(name !== "desktop", "desktop screen");

/** The first HH:MM in a Day Plan row: its arrival time (the Hop text above it has none). */
async function timeOf(row: Locator) {
  return (await row.textContent())?.match(/\d{2}:\d{2}/)?.[0];
}

test("phone: Today shows Next up with Navigate, and marking it done moves on", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/today`);

  const nextUp = page.getByRole("article", { name: "Next up" });
  await expect(nextUp).toContainText("Shinsekai kushikatsu");
  await expect(nextUp.getByRole("link", { name: "Navigate" })).toHaveAttribute(
    "href",
    /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=34\.6525%2C135\.5063/,
  );

  await nextUp.getByRole("checkbox", { name: "Shinsekai kushikatsu done" }).click();
  await expect(nextUp).toContainText("Teamwork okonomiyaki dinner");
  await page.reload();
  await expect(nextUp).toContainText("Teamwork okonomiyaki dinner");

  // Ticked by mistake: its box in the list takes it back.
  await page.getByText(/Earlier today/).click();
  await page
    .getByRole("list", { name: /^Earlier today/ })
    .getByRole("checkbox", { name: "Shinsekai kushikatsu done" })
    .click();
  await expect(nextUp).toContainText("Shinsekai kushikatsu");
});

test("desktop: the box in a row marks a Visit done and not done, without opening it", async ({
  page,
}, info) => {
  desktopOnly(info.project.name);
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days/${today}`);

  const box = page.getByRole("checkbox", { name: "Shinsekai kushikatsu done" });
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(box).toBeChecked();
  await expect(page.getByRole("button", { name: "Close details" })).toHaveCount(0);
  await page.reload();
  await expect(box).toBeChecked();
  await box.press("Space");
  await expect(box).not.toBeChecked();
});

test.describe("on a device whose clock is still on another time zone", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("Today is the date in Osaka, not on the device", async ({ page }, info) => {
    const { tripId, today } = await signInWithDemoTrip(page);
    // 08:00 on Day 21 in Osaka is 15:00 the day before in California.
    await page.clock.setFixedTime(new Date(`${today}T08:00:00+09:00`));
    await page.goto(`/trips/${tripId}/today`);
    if (info.project.name === "phone") {
      await expect(page.getByText("Day 21 · Osaka")).toBeVisible();
      await expect(page.getByRole("article", { name: "Next up" })).toContainText("Shinsekai kushikatsu");
    } else {
      await expect(page).toHaveURL(new RegExp(`/stops/[^/?]+\\?day=${today}$`));
    }
  });
});

test("phone: the day pager switches to Tomorrow", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/today`);

  await page
    .getByRole("navigation", { name: "Days" })
    .getByRole("button", { name: /^Tomorrow/ })
    .click();
  await expect(page).toHaveURL(/\/stops\/[^/?]+\?day=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("button", { name: /^Day 22 · / })).toHaveAttribute("aria-current", "date");
  await expect(page.getByRole("list", { name: /^Day Plan/ })).toContainText("Todai-ji");
  await expect(page.getByRole("article", { name: "Next up" })).toHaveCount(0);
});

test("desktop: reordering with the keyboard updates the times", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days/${today}`);

  const plan = page.getByRole("list", { name: /^Day Plan/ });
  const rows = plan.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  const shinsekai = rows.filter({ hasText: "Shinsekai kushikatsu" });
  const before = await timeOf(shinsekai);

  const handle = page.getByRole("button", { name: /^Move Shinsekai kushikatsu/ });
  await handle.focus();
  await handle.press("Space");
  await handle.press("ArrowDown");
  await handle.press("Space");

  await expect(rows.last()).toContainText("Shinsekai kushikatsu");
  await expect.poll(() => timeOf(shinsekai)).not.toBe(before);
  // The Anchor keeps its time.
  expect(await timeOf(rows.filter({ hasText: "Teamwork okonomiyaki dinner" }))).toBe("19:00");

  await page.reload();
  await expect(
    page
      .getByRole("list", { name: /^Day Plan/ })
      .getByRole("listitem")
      .last(),
  ).toContainText("Shinsekai kushikatsu");
});

test("desktop: Move to another day takes a Visit to another day, and Undo brings it back", async ({
  page,
}, info) => {
  desktopOnly(info.project.name);
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days/${today}`);

  const plan = page.getByRole("list", { name: /^Day Plan/ });
  await expect(plan.getByRole("listitem").nth(1)).toContainText("Shinsekai kushikatsu");

  await page.getByRole("button", { name: "Actions for Shinsekai kushikatsu" }).click();
  await page.getByRole("menuitem", { name: "Move to another day" }).click();
  const sheet = page.getByRole("dialog", { name: "Move Shinsekai kushikatsu to…" });
  await sheet.getByRole("button", { name: /^Day 22 ·/ }).click();

  await expect(plan).not.toContainText("Shinsekai kushikatsu");
  const toast = page.getByRole("region", { name: "Notifications" });
  await expect(toast).toContainText("Shinsekai kushikatsu moved to Day 22");
  await toast.getByRole("button", { name: "Undo" }).click();

  await expect(plan.getByRole("listitem").nth(1)).toContainText("Shinsekai kushikatsu");
  await page.reload();
  await expect(
    page
      .getByRole("list", { name: /^Day Plan/ })
      .getByRole("listitem")
      .nth(1),
  ).toContainText("Shinsekai kushikatsu");
});

test("phone: a row's sheet skips a Visit, moves another to tomorrow, and edits the next", async ({
  page,
}, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/today`);
  const nextUp = page.getByRole("article", { name: "Next up" });
  const dinner = "Teamwork okonomiyaki dinner";

  await nextUp.getByRole("button", { name: "Actions for Shinsekai kushikatsu" }).click();
  await page
    .getByRole("dialog", { name: "Shinsekai kushikatsu" })
    .getByRole("button", { name: /^Skip/ })
    .click();
  await expect(nextUp).toContainText(dinner);

  await nextUp.getByRole("button", { name: `Actions for ${dinner}` }).click();
  const sheet = page.getByRole("dialog", { name: dinner });
  await expect(sheet).toContainText("Today 19:00, fixed time · 1 h 30");
  await sheet.getByRole("button", { name: /^Edit/ }).click();
  await expect(sheet.getByLabel("Anchor time")).toHaveValue("19:00");
  await sheet.getByRole("button", { name: "Close details" }).click();
  await expect(sheet).toBeHidden();

  await nextUp.getByRole("button", { name: `Actions for ${dinner}` }).click();
  await sheet.getByRole("button", { name: /^Day 22 · .+, Nara$/ }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText(
    `${dinner} moved to Day 22`,
  );
  await expect(page.getByText("Everything planned for today is done.")).toBeVisible();
});

test("phone: Show driver shows the place in local script", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/today`);

  await page.getByRole("article", { name: "Next up" }).getByRole("button", { name: "Show driver" }).click();
  const driver = page.getByRole("dialog", { name: "Show driver: Shinsekai kushikatsu" });
  await expect(driver.getByText("新世界")).toHaveAttribute("lang", "ja");
  await expect(driver.getByText("ここまでお願いします。")).toHaveAttribute("lang", "ja");
  await driver.getByRole("button", { name: "Close" }).click();
  await expect(driver).toBeHidden();
});
