import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { Route as BoardOf } from "../../routes/trips/$tripId/board.$destinationId.tsx";
import { Route as Board } from "../../routes/trips/$tripId/board.index.tsx";
import { Route as Day } from "../../routes/trips/$tripId/days.$date.tsx";
import { Route as Days } from "../../routes/trips/$tripId/days.index.tsx";
import { Route as Trip } from "../../routes/trips/$tripId/index.tsx";
import { Route as MapPage } from "../../routes/trips/$tripId/map.tsx";
import { Route as StopRoute } from "../../routes/trips/$tripId/stops.$stopId.tsx";
import { Route as Today } from "../../routes/trips/$tripId/today.tsx";

// Where an address leads: Days on the phone, a Stop's view on bigger screens. Bookmarks and links
// from before those screens still have to work.

const overview = {
  trip: { homeTimeZone: "Europe/Vienna" },
  destinations: [
    { id: "osaka", timeZone: "Asia/Tokyo" },
    { id: "kyoto", timeZone: "Asia/Tokyo" },
  ],
  stops: [
    { id: "s1", number: 1, destinationId: "osaka", arriveDate: "2027-04-02", departDate: "2027-04-06" },
    { id: "s2", number: 2, destinationId: "kyoto", arriveDate: "2027-04-06", departDate: "2027-04-09" },
  ],
  legs: [],
  days: Array.from({ length: 10 }, (_, i) => ({ date: `2027-04-${String(i + 1).padStart(2, "0")}` })),
};

const screen = (phone: boolean) => vi.stubGlobal("window", { matchMedia: () => ({ matches: phone }) });

beforeEach(() => {
  // 08:00 on the 4th in Osaka, still the 3rd in America.
  vi.useFakeTimers({ now: new Date("2027-04-04T08:00:00+09:00") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The address a route sends you on to, or null when it shows itself. */
async function leadsTo(
  route: { options: { beforeLoad?: unknown } },
  params: Record<string, string> = {},
  search: Record<string, string> = {},
) {
  const beforeLoad = route.options.beforeLoad as (args: object) => unknown;
  const context = { queryClient: { ensureQueryData: async () => overview } };
  try {
    await beforeLoad({ context, params: { tripId: "t", ...params }, search });
    return null;
  } catch (thrown) {
    const to = (thrown as { options: { to: string; params: Record<string, string>; search?: object } })
      .options;
    const path = to.to.replace(/\$(\w+)/g, (_, name: string) => to.params[name]!);
    const query = new URLSearchParams({ ...to.search }).toString();
    return query ? `${path}?${query}` : path;
  }
}

test("on a bigger screen a day opens in its Stop, today by the clock there", async () => {
  screen(false);
  expect(await leadsTo(Trip)).toBe("/trips/t/route");
  expect(await leadsTo(Days)).toBe("/trips/t/stops/s1?day=2027-04-04");
  expect(await leadsTo(Day, { date: "2027-04-05" })).toBe("/trips/t/stops/s1?day=2027-04-05");
  // The Travel Day belongs to the Stop it arrives at.
  expect(await leadsTo(Day, { date: "2027-04-06" })).toBe("/trips/t/stops/s2?day=2027-04-06");
  expect(await leadsTo(StopRoute, { stopId: "s1" }, { day: "2027-04-05" })).toBeNull();
  // Still at Home, outside every Stop: a page of its own.
  expect(await leadsTo(Day, { date: "2027-04-01" })).toBeNull();
});

test("on a phone every day is in Days, and a Stop only opens as a whole", async () => {
  screen(true);
  expect(await leadsTo(Trip)).toBe("/trips/t/days");
  expect(await leadsTo(Days)).toBeNull();
  for (const date of ["2027-04-01", "2027-04-05"])
    expect(await leadsTo(Day, { date })).toBe(`/trips/t/days?date=${date}`);
  expect(await leadsTo(StopRoute, { stopId: "s1" }, { day: "2027-04-05" })).toBe(
    "/trips/t/days?date=2027-04-05",
  );
  expect(await leadsTo(StopRoute, { stopId: "s1" })).toBeNull();
  expect(await leadsTo(Board)).toBe("/trips/t/stops/s1");
});

test("addresses from before the Stop view and Days still lead somewhere", async () => {
  screen(false);
  expect(await leadsTo(Board)).toBe("/trips/t/stops/s1?day=2027-04-04");
  expect(await leadsTo(BoardOf, { destinationId: "kyoto" })).toBe("/trips/t/stops/s2");
  expect(await leadsTo(Today)).toBe("/trips/t/days");
  expect(await leadsTo(MapPage)).toBe("/trips/t/days");
  expect(await leadsTo(MapPage, {}, { date: "2027-04-05" })).toBe("/trips/t/days?date=2027-04-05");
});
