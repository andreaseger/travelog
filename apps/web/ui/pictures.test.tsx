import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "bun:test";
import { demoTrip, eventually, gone } from "./app.tsx";

type Demo = Awaited<ReturnType<typeof demoTrip>>;
const details = async () => within(await screen.findByRole("region", { name: "Details" }));
const picker = async (name: string) =>
  within(await screen.findByRole("dialog", { name: `Picture for ${name}` }));
const osaka = async ({ overview }: Demo) =>
  (await overview()).destinations.find((d: { name: string }) => d.name === "Osaka");

test("a Stop gets a picture with one tap, the Trip borrows it, and Undo takes it back", async () => {
  const t = await demoTrip();
  const stop = await t.stop("Osaka");
  await t.open(`${t.trip}/route?stop=${stop.id}`);
  await t.user.click((await details()).getByRole("button", { name: "Find a picture" }));
  const sheet = await picker("Osaka");
  // It has looked for the city already.
  expect(sheet.getByRole<HTMLInputElement>("searchbox", { name: "Search Unsplash" }).value).toBe("Osaka");
  await t.user.click(await sheet.findByRole("button", { name: /osaka dotonbori/ }));
  await screen.findByText("Picture saved");
  await gone(() => screen.queryByRole("dialog", { name: "Picture for Osaka" }));
  const cover = within(await (await details()).findByRole("figure"));
  const credit = cover.getByRole("link", { name: "Mina Example" });
  expect(credit.getAttribute("href")).toContain("utm_source=travelog");
  expect((await t.overview()).trip.picture).toMatchObject({ id: "osaka-canal", from: "Osaka" });

  await t.user.click(screen.getByRole("button", { name: "Undo" }));
  await eventually(async () => (await osaka(t)).picture, null);
  await gone(() => screen.queryByRole("figure"));
});

test("a day borrows from its Visits, says so, and can have its own", async () => {
  const t = await demoTrip();
  const { items } = await t.call("GET", `${t.trip}/days/${t.day()}`);
  const visit = items.find((i: { kind: string }) => i.kind === "visit").entry.idea;
  await t.call("PUT", `${t.trip}/picture`, { of: "idea", id: visit.id, photoId: "osaka-castle" });
  const stop = await t.stop("Osaka");
  await t.open(`${t.trip}/stops/${stop.id}?day=${t.day()}`);
  const plan = within(await screen.findByRole("region", { name: "Day plan" }));
  await plan.findByText(`from ${visit.name}`, { exact: false });

  await t.user.click(plan.getByRole("button", { name: "Change the picture" }));
  const dialog = await screen.findByRole("dialog", { name: /^Picture for / });
  const sheet = within(dialog);
  sheet.getByText(`Now from ${visit.name}`);
  expect(sheet.queryByRole("button", { name: "Remove picture" })).toBeNull();
  await t.user.click(within(sheet.getByRole("group", { name: "Look for" })).getByText("Osaka"));
  await t.user.click(await sheet.findByRole("button", { name: /osaka dotonbori/ }));
  await waitFor(() => {
    if (plan.queryByText(`from ${visit.name}`, { exact: false })) throw new Error("Still borrowed");
  });

  // Without its own it borrows again.
  await t.user.click(plan.getByRole("button", { name: "Change the picture" }));
  await t.user.click(await screen.findByRole("button", { name: "Remove picture" }));
  await screen.findByText("Picture removed");
  await plan.findByText(`from ${visit.name}`, { exact: false });
});

test("an Idea's picture is the same on every Trip and in All Ideas", async () => {
  const t = await demoTrip();
  const [idea] = await t.call("GET", `${t.trip}/ideas`);
  await t.open(`${t.trip}/route?tab=ideas&idea=${encodeURIComponent(idea.id)}`);
  await t.user.click((await details()).getByRole("button", { name: "Find a picture" }));
  const sheet = await picker(idea.name);
  const field = sheet.getByRole("searchbox", { name: "Search Unsplash" });
  await t.user.clear(field);
  await t.user.type(field, "nothing like it{Enter}");
  await sheet.findByText("No pictures for “nothing like it”. Try the name of the city.");
  await t.user.clear(field);
  await t.user.type(field, "Kyoto{Enter}");
  await t.user.click(await sheet.findByRole("button", { name: /kyoto fushimi/ }));
  await screen.findByText("Picture saved");

  await t.open(`/ideas?idea=${idea.spotId}`);
  const shared = await details();
  within(await shared.findByRole("figure")).getByText("Mina Example");
  await t.user.click(shared.getByRole("button", { name: "Change the picture" }));
  await t.user.click(await screen.findByRole("button", { name: "Remove picture" }));
  await eventually(
    async () =>
      (await t.call("GET", `${t.trip}/ideas`)).find((i: { id: string }) => i.id === idea.id).picture,
    null,
  );
});

test("the list of Trips is where a Trip gets its cover, from the places it goes to", async () => {
  const t = await demoTrip({ phone: true });
  await t.open("/");
  const list = within(await screen.findByRole("navigation", { name: "Your Trips" }));
  await t.user.click(await list.findByRole("button", { name: "Find a picture" }));
  const dialog = within(await screen.findByRole("dialog", { name: /^Picture for / }));
  await t.user.click(await dialog.findByRole("button", { name: "Osaka", pressed: false }));
  await t.user.click(await dialog.findByRole("button", { name: /osaka castle/ }));
  await eventually(async () => (await t.overview()).trip.picture?.id, "osaka-castle");
  await list.findByRole("button", { name: "Change the picture" });
});
