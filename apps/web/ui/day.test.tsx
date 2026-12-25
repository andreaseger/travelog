import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "bun:test";
import { demoTrip, eventually } from "./app.tsx";

// Today, Day 21 in Osaka: Umeda Sky Building (done), Shinsekai kushikatsu, then the okonomiyaki dinner
// with a 19:00 Anchor.

const dayPlan = () => screen.findByRole("list", { name: /^(Day Plan|Visits on)/ });
const planned = (name: string, there = true) =>
  waitFor(async () => expect((await dayPlan()).textContent!.includes(name)).toBe(there));

test("Move to another day takes a Visit to another day, and Undo brings it back", async () => {
  const { user, trip, open, day, reload } = await demoTrip();
  await open(`${trip}/days/${day()}`);
  await planned("Shinsekai kushikatsu");
  await user.click(screen.getByRole("button", { name: "Actions for Shinsekai kushikatsu" }));
  await user.click(await screen.findByRole("menuitem", { name: "Move to another day" }));
  const sheet = await screen.findByRole("dialog", { name: "Move Shinsekai kushikatsu to…" });
  await user.click(within(sheet).getByRole("button", { name: /^Day 22 ·/ }));
  await screen.findByText(/Shinsekai kushikatsu moved to Day 22/);
  await planned("Shinsekai kushikatsu", false);

  await user.click(screen.getByRole("button", { name: "Undo" }));
  await planned("Shinsekai kushikatsu");
  await reload();
  await planned("Shinsekai kushikatsu");
});

test("a day gets a title from its menu; Escape leaves it, and an empty one takes it off", async () => {
  const { user, trip, open, call, day } = await demoTrip();
  await open(`${trip}/days/${day()}`);
  await user.click(await screen.findByRole("button", { name: "Actions for this day" }));
  await user.click(await screen.findByRole("menuitem", { name: "Add a title" }));
  const field = () => screen.findByRole("textbox", { name: "Title of the day" });
  await user.type(await field(), "Neon and kushikatsu{Enter}");
  const title = () => screen.findByRole("button", { name: "Neon and kushikatsu" });
  const saved = async () => (await call("GET", `${trip}/days/${day()}`)).settings?.title || null;
  await eventually(saved, "Neon and kushikatsu");

  await user.click(await title());
  await user.type(await field(), " and more{Escape}");
  await user.click(await title());
  await user.clear(await field());
  await user.tab();
  await eventually(saved, null);
});

test("a Visit's price is saved when the field is left, and says about how much it is", async () => {
  const { user, trip, open, call, day } = await demoTrip();
  await open(`${trip}/days/${day()}`);
  await planned("Shinsekai kushikatsu");
  await user.click(within(await dayPlan()).getAllByRole("button", { name: /^Shinsekai kushikatsu/ })[0]!);
  await user.type(await screen.findByLabelText("Price"), "1600");
  const currency = screen.getByLabelText("Currency");
  await user.clear(currency);
  await user.type(currency, "JPY{Enter}");
  await screen.findByText("≈ €10");
  const price = async () => {
    const { items } = await call("GET", `${trip}/days/${day()}`);
    const { entry } = items.find((i: any) => i.entry?.idea?.name === "Shinsekai kushikatsu");
    return [entry.price, entry.currency];
  };
  await eventually(price, [1600, "JPY"]);
});

// On Day 35 teamLab Planets is planned for 10:00 but opens at 10:30, and Tsukiji is closed that weekday.
test("a Visit on a closed day or before opening says so, until the plan fits", async () => {
  const { user, trip, open, day } = await demoTrip();
  await open(`${trip}/days/${day(14)}`);
  await planned("Closed at 10:00, open 10:30–20:00");
  await waitFor(async () => expect((await dayPlan()).textContent).toMatch(/Closed on \w+days/));

  await user.click(within(await dayPlan()).getAllByRole("button", { name: /Tsukiji Outer Market/ })[0]!);
  // The other days to put it on say when it is closed too.
  await screen.findByRole("button", { name: /^Day 42 .*, closed/ });
  await user.click(screen.getAllByRole("button", { name: /^Day 36 / }).at(-1)!);
  await planned("Closed on", false);

  await user.click(within(await dayPlan()).getAllByRole("button", { name: /teamLab Planets/ })[0]!);
  const anchor = await screen.findByLabelText("Anchor time");
  await user.clear(anchor);
  await user.type(anchor, "11:00");
  await user.tab();
  await planned("Closed at", false);
});

test("a phone shows a driver the place in the local script", async () => {
  const { user, trip, open } = await demoTrip({ phone: true });
  await open(`${trip}/days`);
  const nextUp = await screen.findByRole("article", { name: "Next up" });
  await user.click(await within(nextUp).findByRole("button", { name: "Show driver" }));
  const driver = await screen.findByRole("dialog", { name: "Show driver: Shinsekai kushikatsu" });
  expect(within(driver).getByText("新世界").getAttribute("lang")).toBe("ja");
  within(driver).getByText("ここまでお願いします。");
});
