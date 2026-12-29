import { expect, test, signInWithDemoTrip } from "./fixtures.ts";

// The open map draws with WebGL, in software here; its tiles are never asked for.
test.use({
  serviceWorkers: "block",
  launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
});

test(
  "map layers: picked on the map, kept on this device, and a missing source says so",
  { tag: "@phone" },
  async ({ page }) => {
    await page.route("https://tiles.openfreemap.org/**", (route) => route.abort());
    await page.route("**/api/config", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), openMap: true } });
    });
    const lines: number[] = [];
    const railways: number[] = [];
    const newRailways: number[] = [];
    page.on("response", (r) => {
      if (r.url().endsWith("/transit-lines")) lines.push(r.status());
      if (r.url().includes("/high-speed-rail-")) railways.push(r.status());
      if (r.url().includes("/api/high-speed-rail/lines")) newRailways.push(r.status());
    });
    await page.route("**/transit-lines", (route) =>
      route.fulfill({ status: 502, json: { error: "Overpass answered 504" } }),
    );
    const { tripId } = await signInWithDemoTrip(page);
    // Days on the phone, the day in its Stop on a bigger screen.
    const open = () => page.goto(`/trips/${tripId}/map`);
    await open();
    const button = page.getByRole("button", { name: "Map layers" });
    const popover = page.getByRole("group", { name: "Map layers" });
    const natural = popover.getByRole("radio", { name: "Natural" });
    const transport = popover.getByRole("checkbox", { name: "Public transport" });

    await button.click();
    await expect(popover.getByRole("radio", { name: "Quiet" })).toBeFocused();
    await expect(transport).not.toBeChecked();
    expect(lines).toEqual([]);
    expect(railways).toEqual([]);
    // All of it is on the map, also on a phone.
    const map = (await page.locator('[data-renderer="open"]').boundingBox())!;
    const box = (await popover.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(map.x);
    expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height);

    await page.keyboard.press("ArrowDown");
    await expect(natural).toBeChecked();
    await transport.click();
    await expect(popover).toContainText("Lines aren't available right now");
    await expect.poll(() => railways[0]).toBe(200);
    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();
    await expect(button).toBeFocused();

    // Remembered, also in Settings; the lines come once the source is back. A click beside it closes it.
    await page.goto("/settings");
    await expect(page.getByRole("radio", { name: "Natural" })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Public transport" })).toBeChecked();
    // Newer railways, fetched by the server, replace those the app came with.
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await expect(page.getByRole("button", { name: "Update", exact: true })).toBeEnabled();
    await page.unroute("**/transit-lines");
    await open();
    await button.click();
    await expect(natural).toBeChecked();
    await expect(transport).toBeChecked();
    await expect.poll(() => lines.at(-1)).toBe(200);
    await expect(popover).not.toContainText("available");
    await expect.poll(() => newRailways[0]).toBe(200);
    await page.locator('[data-renderer="open"] canvas').click({ position: { x: 20, y: 200 } });
    await expect(popover).toBeHidden();
  },
);
