import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "bun:test";
import { demoTrip, eventually, gone } from "./app.tsx";

type Demo = Awaited<ReturnType<typeof demoTrip>>;
const details = async () => within(await screen.findByRole("region", { name: "Details" }));
/** A row's button in a list of Ideas. */
const row = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });

/** A Trip long over with a Stop in Osaka, and one Idea visited on it. */
async function pastTrip({ call }: Demo) {
  const { id: tripId } = await call("POST", "/trips", {
    name: "First time in Osaka",
    startDate: "2020-04-01",
    endDate: "2020-04-05",
  });
  const idea = await call("POST", `/trips/${tripId}/ideas`, {
    name: "Tennoji Zoo",
    lat: 34.6508,
    lng: 135.5063,
    notes: "Go in the morning",
  });
  await call("POST", `/trips/${tripId}/days/2020-04-02/entries`, { kind: "visit", ideaId: idea.id });
  return { tripId: tripId as string, spotId: idea.spotId as string };
}
const ideasOf = async ({ call, trip }: Demo) =>
  (await call("GET", `${trip}/ideas`)) as { id: string; name: string; notes: string; visits: object[] }[];
const has = (t: Demo, name: string) => async () => (await ideasOf(t)).some((i) => i.name === name);

test("what an earlier Trip visited shows near this Trip's Stops, is hidden here, and comes back", async () => {
  const t = await demoTrip();
  await pastTrip(t);
  const { id } = (await ideasOf(t)).find((i) => i.name === "Tennoji Zoo")!;
  await t.call("POST", `${t.trip}/days/${t.day(1)}/entries`, { kind: "visit", ideaId: id });
  await t.open(`${t.trip}/route?tab=ideas&idea=${encodeURIComponent(id)}`);
  const detail = await details();
  await detail.findByText(/^On First time in Osaka, /);
  await t.user.click(detail.getByRole("button", { name: "Hide on this Trip" }));
  await screen.findByText("Tennoji Zoo is hidden on this Trip and off its days");
  expect(await has(t, "Tennoji Zoo")()).toBe(false);
  await t.user.click(screen.getByRole("button", { name: "Undo" }));
  await eventually(async () => (await ideasOf(t)).find((i) => i.id === id)?.visits.length, 1);

  await t.call("PATCH", `${t.trip}/ideas/${id}`, { hidden: true });
  await t.open(`${t.trip}/route?tab=ideas`);
  await t.user.click(await row("Hidden on this Trip"));
  await t.user.click(await screen.findByRole("button", { name: "Show Tennoji Zoo again" }));
  await eventually(has(t, "Tennoji Zoo"), true);
  await gone(() => screen.queryByRole("region", { name: "Hidden on this Trip" }));
});

test("a Trip lists what is near its Stops, or everything there is", async () => {
  const t = await demoTrip();
  await t.call("POST", "/ideas", { name: "Yellow tram", lat: 38.71, lng: -9.13 });
  await t.open(`${t.trip}/route?tab=ideas`);
  const which = within(await screen.findByRole("group", { name: "Which Ideas" }));
  await screen.findByRole("region", { name: "Osaka" });
  expect(screen.queryByText("Yellow tram")).toBeNull();
  await t.user.click(which.getByRole("button", { name: "Everywhere" }));
  await screen.findAllByText("Yellow tram");
  await t.user.click(which.getByRole("button", { name: "Near your Stops" }));
  await gone(() => screen.queryByText("Yellow tram"));
});

test("a note for this Trip only leaves the shared one alone, and gives way to it again", async () => {
  const t = await demoTrip();
  const { spotId } = await pastTrip(t);
  const { id } = (await ideasOf(t)).find((i) => i.name === "Tennoji Zoo")!;
  const notes = async () => ({
    here: (await ideasOf(t)).find((i) => i.id === id)!.notes,
    shared: (await t.call("GET", "/ideas")).find((i: { id: string }) => i.id === spotId).notes,
  });
  await t.open(`${t.trip}/route?tab=ideas&idea=${encodeURIComponent(id)}`);
  const edit = async () => {
    await t.user.click((await details()).getByRole("button", { name: "Edit" }));
    return within(await screen.findByRole("form", { name: "Edit Tennoji Zoo" }));
  };
  const own = { name: /only for this Trip/ };
  let form = await edit();
  await t.user.click(form.getByRole("checkbox", own));
  await t.user.clear(form.getByLabelText("Notes"));
  await t.user.type(form.getByLabelText("Notes"), "With Mia");
  await t.user.click(form.getByRole("button", { name: "Save" }));
  await (await details()).findByText("Notes for this Trip");
  expect(await notes()).toEqual({ here: "With Mia", shared: "Go in the morning" });

  form = await edit();
  await t.user.click(form.getByRole("checkbox", own));
  await t.user.click(form.getByRole("button", { name: "Save" }));
  await (await details()).findByText("Go in the morning");
  expect(await notes()).toEqual({ here: "Go in the morning", shared: "Go in the morning" });
});

test("All Ideas: only the visited ones, and deleting one takes it from every Trip", async () => {
  const t = await demoTrip();
  await pastTrip(t);
  await t.open("/ideas");
  await screen.findByRole("heading", { name: "All Ideas" });
  await t.user.click(await screen.findByRole("button", { name: "Visited" }));
  await t.user.click(await row("Tennoji Zoo"));
  const detail = await details();
  await detail.findByRole("link", { name: "First time in Osaka" });
  await t.user.click(detail.getByRole("button", { name: "Delete" }));
  const sure = within(await screen.findByRole("dialog"));
  sure.getByText(/First time in Osaka \(1.day\)/);
  await t.user.click(sure.getByRole("button", { name: "Delete everywhere" }));
  await screen.findByText(/^None yet/);
  await eventually(has(t, "Tennoji Zoo"), false);
});

test("All Ideas asks about two that may be one place, and makes them one", async () => {
  const t = await demoTrip();
  const { spotId } = await pastTrip(t);
  await t.call("POST", "/ideas", { name: "Zoo of Tennoji", lat: 34.6509, lng: 135.5064 });
  await t.open("/ideas");
  await t.user.click(await row("Same place\\?"));
  await t.user.click(
    await screen.findByRole("button", { name: /Tennoji.* and .*Tennoji.* are the same place$/ }),
  );
  await t.user.click(await screen.findByRole("button", { name: "Call it Tennoji Zoo" }));
  const zoos = async () =>
    (await t.call("GET", "/ideas"))
      .filter((i: { name: string }) => /Tennoji/.test(i.name))
      .map((i: { id: string }) => i.id);
  await eventually(zoos, [spotId]);
  await gone(() => screen.queryByRole("region", { name: "Same place?" }));
});

test("an Idea saved in All Ideas needs no Trip", async () => {
  const t = await demoTrip({ phone: true });
  await t.open("/ideas");
  await t.user.click(await screen.findByRole("button", { name: "New Idea" }));
  const form = within(await screen.findByRole("form", { name: "New Idea" }));
  expect(form.queryByLabelText("Priority")).toBeNull();
  await t.user.type(form.getByLabelText("Name"), "Sleeper train");
  await t.user.click(form.getByRole("button", { name: "Add Idea" }));
  await screen.findByText("Sleeper train added to All Ideas");
  await waitFor(async () =>
    expect((await t.call("GET", "/ideas")).find((i: any) => i.name === "Sleeper train").trips).toEqual([]),
  );
});

test("a Trip without a route starts from all Ideas: an area becomes its first Stop", async () => {
  const t = await demoTrip();
  await t.call("DELETE", t.trip);
  const { id } = await t.call("POST", "/trips", {
    name: "Someday",
    startDate: "2030-04-01",
    endDate: "2030-04-20",
    homeTimeZone: "Europe/Berlin",
  });
  await t.open(`/trips/${id}/route`);
  // Nothing says where it goes yet, so there is nothing to choose from.
  await t.user.click(await screen.findByRole("button", { name: "Make Osaka a Stop" }));
  expect(screen.queryByRole("group", { name: "Which Ideas" })).toBeNull();
  const form = await screen.findByRole("form", { name: "New Stop" });
  await waitFor(() =>
    expect(within(form).getByLabelText<HTMLInputElement>("Time zone").value).toBe("Asia/Tokyo"),
  );
  for (const date of ["2030-04-03", "2030-04-06"])
    await t.user.click(form.querySelector(`[role="gridcell"][data-date="${date}"]`)!);
  await t.user.click(within(form).getByRole("button", { name: "Add Stop" }));

  // From now on it is about what is near the Stop.
  await screen.findByRole("region", { name: "Details" });
  await t.user.click(screen.getByRole("button", { name: "Ideas" }));
  await screen.findByRole("group", { name: "Which Ideas" });
  await waitFor(async () => {
    const ideas: { name: string }[] = await t.call("GET", `/trips/${id}/ideas`);
    expect(ideas.map((i) => i.name)).toContain("Dotonbori");
    expect(ideas.map((i) => i.name)).not.toContain("Senso-ji");
  });
});

test("only a changed duration or note becomes the Trip's own; the other one stays shared", async () => {
  const t = await demoTrip();
  await pastTrip(t);
  const zoo = async () => (await t.call("GET", `${t.trip}/ideas`)).find((i: any) => i.name === "Tennoji Zoo");
  const { id } = await zoo();
  await t.call("PATCH", `${t.trip}/ideas/${id}`, { ownDurationMin: 90 });
  await t.open(`${t.trip}/route?tab=ideas&idea=${encodeURIComponent(id)}`);
  await t.user.click((await details()).getByRole("button", { name: "Edit" }));
  const form = within(await screen.findByRole("form", { name: "Edit Tennoji Zoo" }));
  await t.user.selectOptions(form.getByLabelText("Priority"), "must");
  await t.user.click(form.getByRole("button", { name: "Save" }));
  await eventually(async () => (await zoo()).priority, "must");
  expect(await zoo()).toMatchObject({ ownNotes: null, ownDurationMin: 90 });
});

test("adding a hidden place again through the form shows it, with the duration it had", async () => {
  const t = await demoTrip();
  const ref = "google:e2e-lantern-museum";
  const { id } = await t.call("POST", `${t.trip}/ideas/from-place`, { ref, durationMin: 180 });
  await t.call("PATCH", `${t.trip}/ideas/${id}`, { hidden: true });
  await t.open(`${t.trip}/route?tab=ideas`);
  await row("Hidden on this Trip");
  await t.user.click(await screen.findByRole("button", { name: "New Idea" }));
  const form = within(await screen.findByRole("form", { name: "New Idea" }));
  await t.user.type(form.getByLabelText("Search places or paste a Google Maps link"), "Lantern Mus");
  await t.user.click(await form.findByRole("button", { name: /^Lantern Museum/ }));
  await waitFor(() => expect(form.getByLabelText<HTMLInputElement>("Name").value).toBe("Lantern Museum"));
  await t.user.click(form.getByRole("button", { name: "Add Idea" }));
  await eventually(has(t, "Lantern Museum"), true);
  await gone(() => screen.queryByRole("button", { name: /^Hidden on this Trip/ }));
  const added = (await t.call("GET", `${t.trip}/ideas`)).find((i: any) => i.id === id);
  expect(added).toMatchObject({ durationMin: 180, ownDurationMin: null });
});
