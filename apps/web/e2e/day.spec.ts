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

test("phone: today shows Next up with Navigate, and marking it done moves on", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days`);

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
    await page.goto(`/trips/${tripId}/days`);
    if (info.project.name === "phone") {
      await expect(page.getByRole("heading", { level: 1, name: "Today · Osaka" })).toBeVisible();
      await expect(page.getByRole("article", { name: "Next up" })).toContainText("Shinsekai kushikatsu");
    } else {
      await expect(page).toHaveURL(new RegExp(`/stops/[^/?]+\\?day=${today}$`));
    }
  });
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
  await page.goto(`/trips/${tripId}/days`);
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
  await page.goto(`/trips/${tripId}/days`);

  await page.getByRole("article", { name: "Next up" }).getByRole("button", { name: "Show driver" }).click();
  const driver = page.getByRole("dialog", { name: "Show driver: Shinsekai kushikatsu" });
  await expect(driver.getByText("新世界")).toHaveAttribute("lang", "ja");
  await expect(driver.getByText("ここまでお願いします。")).toHaveAttribute("lang", "ja");
  await driver.getByRole("button", { name: "Close" }).click();
  await expect(driver).toBeHidden();
});

test("desktop: a day gets a title from its menu, which tells it apart in the Stop and is taken off again", async ({
  page,
}, info) => {
  desktopOnly(info.project.name);
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days/${today}`);
  const day = page.getByRole("region", { name: "Day plan" });
  await day.getByRole("button", { name: "Actions for this day" }).click();
  await page.getByRole("menuitem", { name: "Add a title" }).click();
  const field = day.getByRole("textbox", { name: "Title of the day" });
  await expect(field).toBeFocused();
  await field.fill("Neon and kushikatsu");
  await field.press("Enter");
  const title = day.getByRole("button", { name: "Neon and kushikatsu" });
  await expect(title).toBeVisible();

  // Escape leaves it as it was.
  await title.click();
  await field.fill("Something else");
  await field.press("Escape");
  await expect(title).toBeVisible();

  await page.getByRole("button", { name: /^All of Osaka/ }).click();
  const inShort = page.getByRole("link", { name: /^Day 21 .* · Neon and kushikatsu · Today/ });
  await expect(inShort).toBeVisible();
  await page.reload();
  await inShort.click();

  await title.click();
  await field.fill("");
  await field.blur();
  await expect(title).toBeHidden();
  await expect(field).toBeHidden();
  await page.getByRole("button", { name: /^All of Osaka/ }).click();
  await expect(page.getByRole("link", { name: /^Day 21 .* · Today/ })).not.toContainText("Neon");
});

test("phone: a title given to today without a connection waits, and All days lists it", async ({
  page,
  context,
}, info) => {
  phoneOnly(info.project.name);
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days`);
  await expect(page.getByRole("article", { name: "Next up" })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Actions for this day" }).click();
  await page.getByRole("menuitem", { name: "Add a title" }).click();
  await page.getByRole("textbox", { name: "Title of the day" }).fill("Neon and kushikatsu");
  await page.getByRole("textbox", { name: "Title of the day" }).press("Enter");
  await expect(page.getByRole("button", { name: "Neon and kushikatsu", exact: true })).toBeVisible();
  await expect(page.getByText("waiting", { exact: true })).toBeVisible();

  const titleOnServer = async () => {
    const res = await page.request.get(`/api/trips/${tripId}/days/${today}`);
    return ((await res.json()) as { settings: { title: string | null } }).settings.title;
  };
  await context.setOffline(false);
  await expect.poll(titleOnServer).toBe("Neon and kushikatsu");
  await expect(page.getByText("waiting", { exact: true })).toBeHidden();

  // A swipe to the next day keeps what was typed.
  await page.getByRole("button", { name: "Neon and kushikatsu", exact: true }).click();
  await page.getByRole("textbox", { name: "Title of the day" }).fill("Neon at night");
  await page.getByRole("main").evaluate((main) => {
    const touch = { pointerType: "touch", bubbles: true, clientY: 400 };
    main.dispatchEvent(new PointerEvent("pointerdown", { ...touch, clientX: 300 }));
    main.dispatchEvent(new PointerEvent("pointerup", { ...touch, clientX: 100 }));
  });
  await expect(page).toHaveURL(/date=/);
  await expect.poll(titleOnServer).toBe("Neon at night");

  await page.getByRole("button", { name: "All days" }).click();
  await page
    .getByRole("dialog", { name: "All days" })
    .getByRole("button", { name: /Deer, lanterns and old lanes/ })
    .click();
  await expect(page.getByRole("button", { name: "Deer, lanterns and old lanes", exact: true })).toBeVisible();
});
