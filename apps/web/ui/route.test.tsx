import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "bun:test";
import { demoTrip, eventually, gone } from "./app.tsx";

const details = () => screen.findByRole("region", { name: "Details" });

test("another Leg Option gets a booking, its title follows its mode, and selecting it shows its times", async () => {
  const { user, trip, open } = await demoTrip();
  await open(`${trip}/route`);
  await user.click(await screen.findByRole("button", { name: /^Leg\sSeoul\sto\sBusan:\sKTX\s10:00/ }));
  const detail = within(await details());
  await user.click(await detail.findByRole("button", { name: "Add another Leg Option" }));
  const modes = within(detail.getByRole("group", { name: "Another Leg Option by" }));
  await user.click(modes.getByRole("button", { name: "Car" }));
  await user.click(await detail.findByRole("button", { name: "Change the mode of Car" }));
  const edit = within(await detail.findByRole("region", { name: "Edit Car" }));
  await user.click(edit.getByRole("button", { name: "Bus" }));
  await user.click(edit.getByRole("button", { name: "Save" }));

  const bus = within(await detail.findByRole("article", { name: "Bus" }));
  await user.click(bus.getByRole("button", { name: "Add booking" }));
  const form = within(await detail.findByRole("form", { name: "Booking for Bus" }));
  // Typed without the colon.
  const [departs, arrives] = form.getAllByLabelText(/Time/);
  await user.type(departs!, "810");
  await user.type(arrives!, "1235");
  await user.type(form.getByLabelText("Booking reference"), "KOBUS-4711");
  expect(form.getByRole<HTMLInputElement>("checkbox", { name: /Booked/ }).checked).toBe(true);
  await user.click(form.getByRole("button", { name: "Save booking" }));
  await user.click(await detail.findByRole("button", { name: "Select Bus" }));
  const leg = await screen.findByRole("button", { name: /^Leg\sSeoul\sto\sBusan:\sBus(,|$)/ });
  await waitFor(() => expect(leg.textContent).toContain("08:10 → 12:35"));
});

test("one night more asks what gives way, and shortens only the next Stop", async () => {
  const { user, trip, open } = await demoTrip();
  await open(`${trip}/route`);
  await user.click(await screen.findByRole("button", { name: /^Stop\s3:\sOsaka,\s7\snights$/ }));
  await user.click(await screen.findByRole("button", { name: "One night more" }));
  await user.click(await screen.findByRole("button", { name: "Shorten Kyoto" }));
  await screen.findByRole("button", { name: /^Stop\s3:\sOsaka,\s8\snights$/ });
  screen.getByRole("button", { name: /^Stop\s4:\sKyoto,\s5\snights$/ });
  screen.getByRole("button", { name: /^Stop\s5:\sTokyo,\s17\snights$/ });
});

test("moving the Trip's start says what moves along, and moves it", async () => {
  const t = await demoTrip();
  const { user, trip, open, overview } = t;
  const before = await overview();
  const later = (date: string) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  await open(`${trip}/route`);
  await user.click(await screen.findByRole("button", { name: /^Trip dates .*: change$/ }));
  const form = await screen.findByRole("form", { name: "Trip dates" });
  const day = () =>
    form.querySelector<HTMLElement>(`[role="gridcell"][data-date="${later(before.trip.startDate)}"]`);
  if (!day()) await user.click(within(form).getByRole("button", { name: "Next month" }));
  await user.click(day()!);
  await within(form).findByText(/Every Stop, Stay, Leg and Day Plan moves 7 days later/);
  await user.click(within(form).getByRole("button", { name: "Save dates" }));
  await screen.findByText(/Everything moved 7 days later/);
  const after = await overview();
  expect(after.trip.endDate).toBe(later(before.trip.endDate));
  expect(after.stops[0].arriveDate).toBe(later(before.stops[0].arriveDate));
});

test("a Leg's notes are written in its details and read on the Travel Day", async () => {
  const { user, trip, open, overview, stop } = await demoTrip();
  const kyoto = await stop("Kyoto");
  const leg = (await overview()).legs.find((l: { toStopId: string }) => l.toStopId === kyoto.id);
  await open(`${trip}/route?leg=${leg.id}`);
  await user.click(await screen.findByRole("button", { name: "Add notes" }));
  await user.type(
    screen.getByRole("textbox", { name: "Notes about this Leg" }),
    "Tickets at the **green** machine",
  );
  await user.click(screen.getByRole("button", { name: "Save notes" }));
  expect((await screen.findByText("green")).tagName).toBe("STRONG");

  await open(`${trip}/stops/${kyoto.id}?day=${kyoto.arriveDate}`);
  const notes = await screen.findByRole("region", { name: "Notes for Osaka → Kyoto" });
  expect(notes.textContent).toContain("green machine");
});

test("a Stay's Conflict leads from the To-dos to its dates, and starting the Stop earlier solves it", async () => {
  const { user, trip, open, stop } = await demoTrip();
  await open(`${trip}/route?tab=todos`);
  await user.click(await screen.findByRole("button", { name: "Change the Stay's dates" }));
  const form = await screen.findByRole("form", { name: "Edit Gion Machiya Stay" });
  await user.click(within(form).getByRole("button", { name: "Cancel" }));
  const conflict = await screen.findByRole("region", { name: "Conflict" });
  await user.click(within(conflict).getByRole("button", { name: /^Start the Stop on/ }));
  await gone(() => screen.queryByRole("region", { name: "Conflict" }));
  const checkIn = (await stop("Kyoto")).stays[0].checkInDate;
  await eventually(async () => (await stop("Kyoto")).arriveDate, checkIn);
});

test("deleting a Stop says its Ideas stay, and the Ideas view has them by area", async () => {
  const { user, trip, open, call, day } = await demoTrip();
  const at = { lat: 38.207, lng: 128.5918 };
  const { id } = await call("POST", `${trip}/destinations`, {
    name: "Sokcho",
    timeZone: "Asia/Seoul",
    ...at,
  });
  const { endDate } = (await call("GET", trip)).trip;
  const last = (Date.parse(endDate) - Date.parse(day())) / 86_400_000;
  const dates = { arriveDate: day(last - 2), departDate: day(last - 1) };
  const stop = await call("POST", `${trip}/stops`, { destinationId: id, ...dates });
  await open(`${trip}/route?stop=${stop.id}`);
  await user.click(await screen.findByRole("button", { name: "Delete Stop" }));
  const dialog = await screen.findByRole("dialog", { name: /^Delete/ });
  expect(dialog.textContent).toContain("Its Ideas stay on the Trip");
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  await gone(() => screen.queryByRole("dialog"));

  await user.click(
    within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "Ideas" }),
  );
  const area = within(await screen.findByRole("region", { name: "Not near a Stop" }));
  const ideas = await area.findByRole("list", { name: "Ideas in Sokcho" });
  expect(ideas.textContent).toContain("Ulsanbawi Rock");
});
