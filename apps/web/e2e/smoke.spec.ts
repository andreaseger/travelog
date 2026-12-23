import { expect, test } from "@playwright/test";

test("the app loads, reaches the server and sends signed-out visitors to sign in", async ({ page }) => {
  const health = await page.request.get("/api/health");
  expect(health.ok()).toBe(true);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await expect(page.getByRole("heading", { name: "Travelog" })).toBeVisible();
});

test("a missing file under /assets is a 404, not the app's HTML", async ({ page }) => {
  const missing = await page.request.get("/assets/index-0000000.js");
  expect(missing.status()).toBe(404);
  // Other unknown paths still get the app, so its router can take over.
  const app = await page.request.get("/trips/unknown/route");
  expect(app.status()).toBe(200);
  expect(await app.text()).toContain('<div id="root">');
});
