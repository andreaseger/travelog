import { expect, test } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

test("suggested Ideas: look through them, add the ones you like, and they are in the Stop", async ({
  page,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const osaka = overview.stops.find((s: { number: number }) => s.number === 3);
  await page.goto(`/trips/${tripId}/stops/${osaka.id}`);
  await page.getByRole("button", { name: "Suggest Ideas for Osaka" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Suggested Ideas for Osaka" })).toBeVisible();
  await expect(page.getByRole("link", { name: "CC BY-SA 4.0" })).toBeVisible();

  // One tap, and one back.
  const row = page.getByRole("listitem").filter({ hasText: "Lantern Festival Grounds" });
  await expect(row).toContainText("提灯祭り会場");
  await row.getByRole("button", { name: "Add Lantern Festival Grounds to the Ideas" }).click();
  await expect(row.getByRole("button", { name: "Lantern Festival Grounds is an Idea" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row.getByRole("button", { name: /^Add Lantern Festival Grounds/ })).toBeVisible();

  // One without a spot, found by a word of its text.
  const search = page.getByLabel("Search the suggestions");
  await search.fill("STEEP wooden");
  await page.getByRole("button", { name: "Add Moon Bridge to the Ideas" }).click();
  await expect(page.getByRole("button", { name: "Moon Bridge is an Idea" })).toBeVisible();

  // The rest is by kind, and by district.
  await search.fill("");
  await page.getByRole("group", { name: "Kind" }).getByRole("button", { name: /^Eat/ }).click();
  await page
    .getByRole("list", { name: "Eat in Minami" })
    .getByRole("button", { name: /^Okonomiyaki Hana/ })
    .click();
  await expect(page.getByText("You fry it yourself at the table.").last()).toBeVisible();
  await page.getByRole("button", { name: "Add to the Ideas", exact: true }).click();
  await page.getByRole("button", { name: "Open the Idea" }).click();

  // The Idea keeps what the guide says, and says where from.
  await expect(page.getByText("You fry it yourself at the table.")).toBeVisible();
  await expect(page.getByText("Every day 11:00–23:00")).toBeVisible();
  await expect(page.getByRole("link", { name: "Wikivoyage" })).toHaveAttribute(
    "href",
    "https://en.wikivoyage.org/wiki/Osaka/Minami#Okonomiyaki_Hana",
  );
  await page.keyboard.press("Escape");
  const ideas = page.getByRole("list", { name: "Ideas in Osaka" });
  await expect(ideas).toContainText("Moon Bridge");
  await expect(ideas).toContainText("Okonomiyaki Hana");
  await expect(ideas).not.toContainText("Lantern Festival Grounds");
});
