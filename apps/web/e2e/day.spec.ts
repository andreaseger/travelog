import { expect, test, type Locator } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// The demo Trip's today is Day 21 in Osaka: Umeda Sky Building (done), Shinsekai kushikatsu,
// then the okonomiyaki dinner with a 19:00 Anchor. Day 22 is the Day Trip to Nara.

/** The first HH:MM in a Day Plan row: its arrival time (the Hop text above it has none). */
async function timeOf(row: Locator) {
  return (await row.textContent())?.match(/\d{2}:\d{2}/)?.[0];
}

test("reordering with the keyboard updates the times", async ({ page }) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/days/${today}`);

  const plan = page.getByRole("list", { name: /^Day Plan/ });
  const rows = plan.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  const shinsekai = rows.filter({ hasText: "Shinsekai kushikatsu" });
  const before = await timeOf(shinsekai);

  // Its box marks it done and not done, without opening it.
  const box = page.getByRole("checkbox", { name: "Shinsekai kushikatsu done" });
  await box.click();
  await expect(box).toBeChecked();
  await expect(page.getByRole("button", { name: "Close details" })).toHaveCount(0);
  await box.press("Space");
  await expect(box).not.toBeChecked();

  const handle = page.getByRole("button", { name: /^Move Shinsekai kushikatsu/ });
  await handle.focus();
  await handle.press("Space");
  await handle.press("ArrowDown");
  await handle.press("Space");

  await expect(rows.last()).toContainText("Shinsekai kushikatsu");
  await expect(handle).toBeFocused();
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

test(
  "a row's sheet skips a Visit, moves another to tomorrow, and edits the next",
  { tag: "@phone" },
  async ({ page }) => {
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
  },
);

test(
  "a title given to today without a connection waits, and All days lists it",
  { tag: "@phone" },
  async ({ page, context }) => {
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
    await expect(
      page.getByRole("button", { name: "Deer, lanterns and old lanes", exact: true }),
    ).toBeVisible();
  },
);
