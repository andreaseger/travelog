import { expect, test } from "@playwright/test";

test("the app loads and reaches the server", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(page.getByText("Server connected")).toBeVisible();
});
