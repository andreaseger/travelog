import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "bun:test";
import { demoTrip, gone } from "./app.tsx";

test("the reach decides what is near a Stop, and an Idea near it makes its day a day trip", async () => {
  const { user, trip, open, day, stop, reload } = await demoTrip();
  await open(`${trip}/stops/${(await stop("Osaka")).id}?day=${day(2)}`);
  const near = within(await screen.findByRole("region", { name: "Near Osaka" }));
  const himeji = () => near.queryByRole("region", { name: "Himeji Castle" });
  await near.findByRole("region", { name: "Himeji Castle" });
  await user.click(near.getByRole("button", { name: /^Within 130 km of Osaka/ }));
  await user.click(await near.findByRole("button", { name: "50 km" }));
  await gone(himeji);
  await user.clear(near.getByLabelText("Another distance"));
  await user.type(near.getByLabelText("Another distance"), "90{Enter}");
  await near.findByRole("region", { name: "Himeji Castle" });
  await near.findByRole("button", { name: /^Within 90 km of Osaka/ });

  await reload();
  await screen.findByRole("button", { name: /^Within 90 km of Osaka/ });
  const castle = within(await screen.findByRole("region", { name: "Himeji Castle" }));
  const fold = castle.getAllByRole("button", { name: /^Himeji Castle/ })[0]!;
  if (!castle.queryByRole("button", { name: /^Add Himeji Castle to / })) await user.click(fold);
  await user.click(await castle.findByRole("button", { name: /^Add Himeji Castle to / }));
  await screen.findByText("Day Trip to Himeji Castle");
});

test("a second Stop at the same Destination says so, and offers what the first has planned", async () => {
  const { user, trip, open, call, day, stop, overview } = await demoTrip();
  const { destinationId } = await stop("Osaka");
  const last = (Date.parse((await overview()).trip.endDate) - Date.parse(day())) / 86_400_000;
  const dates = { arriveDate: day(last - 2), departDate: day(last - 1) };
  const second = await call("POST", `${trip}/stops`, { destinationId, ...dates });
  await open(`${trip}/stops/${second.id}`);
  await screen.findByText(/second of 2 Stops here/);
  await user.click(await screen.findByRole("button", { name: /^Planned on your first Stop here/ }));
  const ideas = within(await screen.findByRole("list", { name: "Planned on your first Stop here" }));
  await user.click(ideas.getByRole("button", { name: "Add Osaka Castle to a day" }));
  await user.click((await screen.findAllByRole("menuitem"))[0]!);
  await waitFor(() =>
    expect(
      screen
        .getAllByRole("list", { name: /^Visits on Day / })
        .some((l) => l.textContent!.includes("Osaka Castle")),
    ).toBe(true),
  );
});

test("filters leave the Ideas that fit, and one opens and goes onto a day", async () => {
  const { user, trip, open, stop } = await demoTrip();
  await open(`${trip}/stops/${(await stop("Tokyo")).id}`);
  const count = async () =>
    within(await screen.findByRole("list", { name: "Ideas in Tokyo" })).getAllByRole("listitem").length;
  await waitFor(async () => expect(await count()).toBe(3));
  await user.click(screen.getByRole("button", { name: "Filter" }));
  await user.click(await screen.findByRole("button", { name: /^Must/ }));
  await waitFor(async () => expect(await count()).toBe(1));

  const ideas = within(screen.getByRole("list", { name: "Ideas in Tokyo" }));
  await user.click(ideas.getByRole("button", { name: /^Senso-ji/ }));
  const days = within(await screen.findByRole("list", { name: "Add Senso-ji to a day" }));
  await user.click(days.getByRole("button", { name: /^Day 33 / }));
  await waitFor(() =>
    expect(screen.getByRole("list", { name: /^Visits on Day 33 / }).textContent).toContain("Senso-ji"),
  );
});

test("a pasted Google Maps link goes where the place is, not into the city shown", async () => {
  const { user, trip, open, stop } = await demoTrip();
  await open(`${trip}/stops/${(await stop("Tokyo")).id}`);
  await user.click(await screen.findByRole("button", { name: "New Idea" }));
  const form = within(await screen.findByRole("form", { name: "New Idea" }));
  await user.click(form.getByLabelText("Search places or paste a Google Maps link"));
  await user.paste("https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7850463,17z");
  await user.click(await form.findByRole("button", { name: "Add from this link" }));
  await screen.findByText(/Kiyomizu-dera added\. 3\d\d km from Tokyo/);
  const details = await screen.findByRole("region", { name: "Details" });
  await waitFor(() => expect(details.textContent).toContain("34.9949, 135.7850"));
});
