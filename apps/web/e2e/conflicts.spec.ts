import { expect, test, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Three places in Nagano planned on Day 23, while the route is in Osaka, 280 km away. */
async function farVisitsInOsaka(page: Page, tripId: string, today: string) {
  const date = nextDay(nextDay(today));
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  for (const [i, name] of ["Mountain temple", "Snow monkeys", "Soba lunch"].entries()) {
    const idea = await page.request.post(`/api/trips/${tripId}/ideas`, {
      data: { name, lat: 36.65 + i / 100, lng: 138.19 },
    });
    await page.request.post(`/api/trips/${tripId}/days/${date}/entries`, {
      data: { kind: "visit", ideaId: (await idea.json()).id },
    });
  }
  return { date, osaka: overview.stops.find((s: { number: number }) => s.number === 3).id as string };
}

test("Conflicts are fixed from the To-dos: take off and undo, a day trip, a Leg without a booking", async ({
  page,
  isMobile,
}) => {
  const { tripId, today } = await signInWithDemoTrip(page);
  const { date, osaka } = await farVisitsInOsaka(page, tripId, today);
  await page.goto(`/trips/${tripId}/route${isMobile ? "" : "?tab=todos"}`);
  const conflicts = page.getByRole("region", { name: "Conflicts" });
  const far = conflicts.getByRole("listitem").filter({ hasText: "3 Nagano Visits are on" });
  await expect(far).toContainText("but you're in Osaka");
  const status = page.getByRole("status");

  // All in one go, and back.
  await far.getByRole("button", { name: "Take all 3 off this day" }).click();
  await expect(far).toBeHidden();
  await status.getByRole("button", { name: "Undo" }).click();
  await expect(far).toBeVisible();

  // One of them alone.
  await far.getByRole("button", { name: "One by one" }).click();
  await far.getByRole("button", { name: "Take Soba lunch off" }).click();
  await expect(conflicts.getByText(/^2 Nagano Visits are on/)).toBeVisible();

  // The rest is a day trip: no Conflict, and the day says so.
  await conflicts.getByRole("button", { name: "It's a day trip from Osaka" }).click();
  await expect(conflicts.getByText(/Nagano Visits/)).toBeHidden();

  // The train to Kyoto needs no booking.
  const arrange = page.getByRole("region", { name: "Still to arrange" });
  const book = arrange.getByRole("listitem").filter({ hasText: /^.*Book the .*Osaka → Kyoto/ });
  await book.getByRole("button", { name: "No booking needed" }).click();
  await expect(book).toBeHidden();
  await page.goto(`/trips/${tripId}/route`);
  await expect(
    page.getByRole("list", { name: "Route" }).getByRole("img", { name: "No booking needed" }),
  ).toBeVisible();

  await page.goto(`/trips/${tripId}/stops/${osaka}?day=${date}`);
  await expect(page.getByText("Day Trip to Nagano")).toBeVisible();
});

test("a Leg's notes are written in its details and read on the Travel Day", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const kyoto = overview.stops.find((s: { number: number }) => s.number === 4);
  const leg = overview.legs.find((l: { toStopId: string }) => l.toStopId === kyoto.id);
  await page.goto(`/trips/${tripId}/route?leg=${leg.id}`);
  await page.getByRole("button", { name: "Add notes" }).click();
  await page.getByRole("textbox", { name: "Notes about this Leg" }).fill("Tickets at the **green** machine");
  await page.getByRole("button", { name: "Save notes" }).click();
  await expect(page.getByRole("strong").filter({ hasText: "green" })).toBeVisible();

  await page.goto(`/trips/${tripId}/stops/${kyoto.id}?day=${kyoto.arriveDate}`);
  await expect(page.getByRole("region", { name: "Notes for Osaka → Kyoto" })).toContainText("green machine");
});

test("desktop: a Stay's Conflict leads to its dates, in the same details as in its Stop", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "desktop journey");
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route?tab=todos`);
  await page.getByRole("button", { name: "Change the Stay's dates" }).click();
  const details = page.getByRole("region", { name: "Details", exact: true });
  const form = details.getByRole("form", { name: "Edit Gion Machiya Stay" });
  await expect(form.getByRole("grid").first()).toBeVisible();
  await form.getByRole("button", { name: "Cancel", exact: true }).click();

  const conflict = details.getByRole("region", { name: "Conflict" });
  await conflict.getByRole("button", { name: /^Start the Stop on/ }).click();
  await expect(conflict).toBeHidden();
  await details.getByRole("button", { name: "Back to Kyoto" }).click();
  const row = details.getByRole("button", { name: "Gion Machiya Stay" });
  await expect(row).toBeFocused();
  await expect(details.getByRole("img", { name: "Booked" })).toBeVisible();
});
