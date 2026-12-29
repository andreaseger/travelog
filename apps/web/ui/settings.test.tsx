import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "bun:test";
import { dayOf } from "../src/features/settings/settingText.ts";
import shippedDate from "../../server/data/high-speed-rail/high-speed-rail-date.json";
import { demoTrip, eventually, gone } from "./app.tsx";

const setting = (name: string) => screen.findByRole("group", { name });

test("a new country's currency is offered once: accepted for its Stops, or turned down for good", async () => {
  const t = await demoTrip();
  const { user, trip, open, call, stop } = t;
  await call("PATCH", trip, { currency: "EUR" });
  // Until its Conflict is solved, the Trip asks nothing else.
  const kyoto = await stop("Kyoto");
  await call("PATCH", `${trip}/stays/${kyoto.stays[0].id}`, { checkInDate: kyoto.arriveDate });

  await open(`${trip}/stops/${(await stop("Seoul")).id}`);
  const won = await screen.findByText(/Use South Korean won in Seoul and Busan\?/);
  await user.click(within(won.closest<HTMLElement>('[role="status"]')!).getByRole("button", { name: "Yes" }));
  await gone(() => won);

  await open(`${trip}/stops/${(await stop("Osaka")).id}`);
  const yen = await screen.findByText(/Use Japanese yen in Osaka, Kyoto and Tokyo\?/);
  await user.click(screen.getByRole("button", { name: "No thanks" }));
  await gone(() => yen);
  const currencies = async () =>
    (await t.overview()).destinations.map((d: { currency: string }) => d.currency).toSorted();
  await eventually(currencies, ["EUR", "EUR", "EUR", "KRW", "KRW"]);

  await t.reload();
  await screen.findByRole("heading", { level: 1, name: /Osaka/ });
  expect(document.body.textContent).not.toContain("Use Japanese yen");
});

test("local names show only in the languages switched on, and one place can hide its own", async () => {
  const { user, trip, open, overview, stop } = await demoTrip();
  const osaka = `${trip}/stops/${(await stop("Osaka")).id}`;
  await open(osaka);
  const title = () => screen.findByRole("heading", { level: 1, name: /Osaka/ });
  expect((await title()).textContent).toMatch(/Osaka 大阪$/);
  const form = within(await screen.findByRole("form", { name: "Local name of Osaka" }));
  await user.click(form.getByRole("checkbox", { name: /Hide this local name/ }));
  await user.click(form.getByRole("button", { name: "Save local name" }));
  await waitFor(async () => expect((await title()).textContent).toMatch(/Osaka$/));

  await open(`${trip}/stops/${(await stop("Kyoto")).id}`);
  await screen.findByRole("heading", { level: 1, name: /Kyoto 京都/ });
  await open(`${trip}/settings`);
  await user.click(within(await setting("Local names")).getByRole("button", { name: "Japanese" }));
  await eventually(async () => (await overview()).trip.localNames, ["ko"]);
  await open(`${trip}/stops/${(await stop("Kyoto")).id}`);
  await screen.findByRole("heading", { level: 1, name: /Kyoto/ });
  expect(document.body.textContent).not.toContain("京都");
});

test("a Stop's travel mode is what its days go by", async () => {
  const { user, trip, open, call, day, stop } = await demoTrip();
  const modes = async (): Promise<string[]> =>
    (await call("GET", `${trip}/days/${day()}`)).items.flatMap(
      (i: { hop: { mode: string } | null }) => i.hop?.mode ?? [],
    );
  const before = await modes();
  expect(before).toContain("transit");
  await open(`${trip}/stops/${(await stop("Osaka")).id}`);
  const mode = within(await setting("Travel mode"));
  await user.selectOptions(mode.getByRole("combobox"), "taxi");
  await mode.findByRole("button", { name: "Back to transit" });
  // The short ones are still walked.
  await eventually(
    modes,
    before.map((m) => (m === "transit" ? "taxi" : m)),
  );
});

test("the high-speed railways are updated with a click, and a failure keeps the old ones", async () => {
  const shipped = `from ${dayOf(shippedDate.fetchedAt)}`;
  const { user, open, transit } = await demoTrip();
  await open("/settings");
  const section = within((await screen.findByRole("heading", { name: "Map data" })).closest("section")!);
  await section.findByText(shipped);
  let done = () => {};
  transit.slow = new Promise((resolve) => (done = resolve));
  transit.failing = true;
  await user.click(await section.findByRole("button", { name: "Update" }));
  await section.findByRole("button", { name: "Updating…" });
  done();
  await section.findByText(/OpenStreetMap didn't give the lines/);
  section.getByText(shipped);
});

test("About offers the newest Android app, and its release", async () => {
  const { open } = await demoTrip();
  await open("/settings");
  const download = await screen.findByRole("link", { name: "Download APK" });
  expect(download.getAttribute("href")).toMatch(/^\/api\//);
  const release = screen.getByRole("link", { name: "Release on GitHub" });
  expect(release.getAttribute("href")).toMatch(/\/releases\/tag\/android-2026\.12\.4$/);
});
