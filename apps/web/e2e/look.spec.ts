import { expect, test } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

test("theme and coloured Stops are yours on every device; a Share link stays in ink", async ({
  page,
  browser,
}) => {
  const { tripId, email } = await signInWithDemoTrip(page);
  const html = page.locator("html");
  await page.goto("/settings");
  await expect(html).not.toHaveAttribute("data-theme");
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "Dark" }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("radio", { name: "Coloured" }).click();
  await expect(page.getByRole("radio", { name: "Coloured" })).toBeChecked();
  await expect(html).toHaveAttribute("data-stops", "coloured");
  await expect
    .poll(async () => (await page.request.get("/api/me/look")).json())
    .toEqual({
      theme: "dark",
      stopsLook: "coloured",
    });

  // Known before the server answers, as when offline.
  await page.route("**/api/me/look", (route) => route.abort());
  await page.goto(`/trips/${tripId}/route`);
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(html).toHaveAttribute("data-stops", "coloured");

  const link = await page.request.post(`/api/trips/${tripId}/sharing/link`);
  const { shareToken } = (await link.json()) as { shareToken: string };
  await page.goto(`/share/${shareToken}`);
  await expect(page.getByRole("list", { name: "Route" })).toBeVisible();
  await expect(html).not.toHaveAttribute("data-stops");

  const other = await browser.newContext();
  await other.request.post("/api/test/login", { data: { email, name: "Ana" } });
  const second = await other.newPage();
  await second.goto("/");
  await expect(second.locator("html")).toHaveAttribute("data-stops", "coloured");
  await other.close();
});
