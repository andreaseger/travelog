import { screen, within } from "@testing-library/react";
import { expect, test } from "bun:test";
import { PAPERLESS_USER, demoTrip, gone } from "./app.tsx";

test("a new document in Paperless waits in the Inbox with where it belongs", async () => {
  const { user, trip, open, call, stop } = await demoTrip({ email: PAPERLESS_USER });
  const osaka = await stop("Osaka");
  await call("PATCH", `${trip}/stays/${osaka.stays[0].id}`, { bookingRef: "LANTERN77" });
  // The first question connects to Paperless; the Inbox offers only what is added from then on.
  await call("GET", `${trip}/documents/inbox`);
  await call("POST", "/test/paperless", { title: "Invoice", text: "Booking LANTERN77" });
  await open(`${trip}/inbox`);
  const item = async () => (await screen.findByText("Invoice")).closest("li")!;
  await screen.findByRole("region", { name: "New in Paperless" });
  expect((await item()).textContent).toContain("The booking reference matches");

  await user.click(within(await item()).getByRole("button", { name: "Not for this Trip" }));
  await gone(() => screen.queryByText("Invoice"));
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await user.click(within(await item()).getByRole("button", { name: "Link to Namba Lantern Inn" }));
  await gone(() => screen.queryByText("The booking reference matches"));

  await open(`${trip}/route?stop=${osaka.id}&stay=${osaka.stays[0].id}`);
  const documents = await screen.findByRole("region", { name: "Documents of Namba Lantern Inn" });
  await within(documents).findByRole("button", { name: "Invoice" });
});

test("Show ticket on a Travel Day opens the Document of that Leg", async () => {
  const { user, trip, open, call, overview } = await demoTrip({ email: PAPERLESS_USER, phone: true });
  // The flight out: its day is outside every Stop.
  const out = (await overview()).legs.find((leg: { fromStopId: string | null }) => !leg.fromStopId);
  const { id } = await call("POST", "/test/paperless", { title: "Boarding pass", text: "Seat 12A" });
  await call("POST", `${trip}/documents`, {
    ownerType: "legOption",
    ownerId: out.selected.id,
    paperlessId: id,
  });
  await open(`${trip}/days?date=${out.selected.segments[0].departDate}`);
  await user.click((await screen.findAllByRole("button", { name: /KE 9934/ }))[0]!);
  await user.click(await screen.findByRole("button", { name: "Show ticket" }));
  await screen.findByRole("button", { name: "Close the Document" });
});
