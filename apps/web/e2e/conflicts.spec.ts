import { expect, test, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Three Kyoto Ideas planned on tomorrow (Day 22), while the route is in Osaka. */
async function kyotoVisitsInOsaka(page: Page, tripId: string, today: string) {
  const date = nextDay(today);
  const overview = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const kyoto = overview.destinations.find((d: { name: string }) => d.name === "Kyoto");
  for (const name of ["Moss garden", "Bamboo grove", "Tofu lunch"]) {
    const idea = await page.request.post(`/api/trips/${tripId}/destinations/${kyoto.id}/ideas`, {
      data: { name },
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
  const { date, osaka } = await kyotoVisitsInOsaka(page, tripId, today);
  await page.goto(`/trips/${tripId}/route${isMobile ? "" : "?tab=todos"}`);
  const conflicts = page.getByRole("region", { name: "Conflicts" });
  const kyoto = conflicts.getByRole("listitem").filter({ hasText: "3 Kyoto Visits are on" });
  await expect(kyoto).toContainText("but you're in Osaka");
  const status = page.getByRole("status");

  // All in one go, and back.
  await kyoto.getByRole("button", { name: "Take all 3 off this day" }).click();
  await expect(kyoto).toBeHidden();
  await status.getByRole("button", { name: "Undo" }).click();
  await expect(kyoto).toBeVisible();

  // One of them alone.
  await kyoto.getByRole("button", { name: "One by one" }).click();
  await kyoto.getByRole("button", { name: "Take Tofu lunch off" }).click();
  await expect(conflicts.getByText(/^2 Kyoto Visits are on/)).toBeVisible();

  // The rest is a day trip: no Conflict, and the day says so.
  await conflicts.getByRole("button", { name: "It's a day trip from Osaka" }).click();
  await expect(conflicts.getByText(/Kyoto Visits/)).toBeHidden();

  // The train to Kyoto needs no booking.
  const arrange = page.getByRole("region", { name: "Still to arrange" });
  const book = arrange.getByRole("listitem").filter({ hasText: /^.*Book the .*Osaka → Kyoto/ });
  await book.getByRole("button", { name: "No booking needed" }).click();
  await expect(book).toBeHidden();
  await page.goto(`/trips/${tripId}/route`);
  await expect(page.getByRole("list", { name: "Route" }).getByText("No booking needed")).toBeVisible();

  await page.goto(`/trips/${tripId}/stops/${osaka}?day=${date}`);
  await expect(page.getByText("Day trip to Kyoto", { exact: true })).toBeVisible();
  // Kyoto's Ideas are offered on that day, the one taken off among them.
  const ideas = page.getByRole("region", { name: "Day trip: Kyoto" });
  await expect(ideas.getByText("Tofu lunch")).toBeVisible();
  await page.getByRole("button", { name: "No day trip to Kyoto" }).click();
  await expect(ideas).toBeHidden();
  await page.goto(`/trips/${tripId}/route${isMobile ? "" : "?tab=todos"}`);
  await expect(conflicts.getByText(/^2 Kyoto Visits are on/)).toBeVisible();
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
