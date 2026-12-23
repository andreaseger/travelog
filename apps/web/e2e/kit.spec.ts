import { expect, test } from "@playwright/test";

test("the kit page renders the components, the map and the shells", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/kit");

  await expect(page.getByRole("heading", { name: "Quiet UI kit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save Stay" }).first()).toBeVisible();
  await expect(page.getByRole("img", { name: "Booked", exact: false }).first()).toBeVisible();
  await expect(page.getByText("Schematic map").first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Days" }).first()).toBeAttached();
  expect(errors).toEqual([]);
});

test("the sortable list reorders with the keyboard", async ({ page }) => {
  await page.goto("/kit");
  const list = page.getByTestId("reorder-list");
  const handle = list.getByRole("button", { name: /^Move Kappabashi/ });
  await expect(handle).toHaveAccessibleName("Move Kappabashi, position 2 of 4");

  await handle.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");

  await expect(list.getByRole("button", { name: /^Move Kappabashi/ })).toHaveAccessibleName(
    "Move Kappabashi, position 3 of 4",
  );
  await expect(list.getByRole("button", { name: /^Move Kappabashi/ })).toBeFocused();
  await expect(page.getByText("Kappabashi moved to position 3")).toBeVisible();
});
