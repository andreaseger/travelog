import { expect, test } from "@playwright/test";

test("the app loads, reaches the server and sends signed-out visitors to sign in", async ({ page }) => {
  const health = await page.request.get("/api/health");
  expect(health.ok()).toBe(true);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
