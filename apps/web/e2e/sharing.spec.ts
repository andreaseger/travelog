import { expect, test, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

const desktopOnly = (name: string) => test.skip(name !== "desktop", "desktop journey");
const phoneOnly = (name: string) => test.skip(name !== "phone", "phone journey");

/** How the Share page names Day n of a Trip starting on `startDate`: "Fri 11 Dec". */
function dayLabel(startDate: string, n: number) {
  const date = new Date(Date.parse(`${startDate}T00:00:00Z`) + (n - 1) * 86_400_000);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getUTCDay()];
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][
    date.getUTCMonth()
  ];
  return `${weekday} ${date.getUTCDate()} ${month}`;
}

async function openSettings(page: Page, tripId: string) {
  await page.goto(`/trips/${tripId}/route`);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Trip settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trip settings" })).toBeVisible();
}

test("desktop: the Owner shares the Trip read-only, then revokes the Share link", async ({
  page,
  browser,
}, info) => {
  desktopOnly(info.project.name);
  const { tripId, startDate } = await signInWithDemoTrip(page);
  await openSettings(page, tripId);

  await page.getByRole("button", { name: "Create a Share link" }).click();
  const field = page.getByRole("textbox", { name: "Share link" });
  await expect(field).toHaveValue(/\/share\//);
  const url = new URL(await field.inputValue());

  // Someone without an account opens it.
  const guest = await browser.newContext();
  const viewer = await guest.newPage();
  await viewer.goto(url.pathname);
  await expect(viewer.getByText("Shared · read-only")).toBeVisible();
  await expect(viewer.getByRole("heading", { level: 1, name: "Korea → Japan" })).toBeVisible();
  const route = viewer.getByRole("list", { name: "Route" });
  await expect(route).toContainText("Seoul");
  await expect(route).toContainText("Myeongdong Garden Hotel");
  await expect(route.getByRole("listitem").filter({ hasText: "Seoul" })).toContainText(/Stop 1.*12/);
  await expect(route.getByRole("button")).toHaveCount(0);
  await expect(viewer.locator("body")).not.toContainText("DEMO-");
  // The map shows the Stops, as the settings page promises.
  const routeMap = viewer.getByRole("region", { name: "Map of the route of Korea → Japan" });
  await expect(routeMap.getByRole("button", { name: /Seoul, Stop 1/ })).toBeVisible();
  // A Travel Day's plan, still without booking references.
  await viewer.getByRole("link", { name: dayLabel(startDate, 14) }).click();
  await expect(viewer.getByRole("heading", { level: 1, name: /Day 14/ })).toBeVisible();
  await expect(viewer.getByRole("list", { name: "Day Plan" })).toContainText("KTX");
  await expect(viewer.getByRole("region", { name: /^Map of Day 14/ })).toBeVisible();
  await expect(viewer.locator("body")).not.toContainText("DEMO");

  await page.getByRole("button", { name: "Revoke the Share link" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByRole("button", { name: "Create a Share link" })).toBeVisible();

  await viewer.goto(url.pathname);
  await expect(viewer.getByRole("heading", { name: "This Trip is no longer shared" })).toBeVisible();
  await guest.close();
});

test("desktop: invite a Co-editor by email, then withdraw the invite", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await openSettings(page, tripId);

  const email = `kim-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await page.getByLabel("Invite a Co-editor by email").fill(email);
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const people = page.getByRole("list", { name: "People with access" });
  const invite = people.getByRole("listitem").filter({ hasText: email });
  await expect(invite).toContainText("Invited");

  await invite.getByRole("button", { name: `Withdraw the invite for ${email}` }).click();
  await expect(invite).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("list", { name: "People with access" })).not.toContainText(email);
});

test("phone: the More tab leads the Owner to sharing", async ({ page }, info) => {
  phoneOnly(info.project.name);
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/more`);
  await page.getByRole("link", { name: /Trip settings/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trip settings" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Share link" })).toBeVisible();
});
