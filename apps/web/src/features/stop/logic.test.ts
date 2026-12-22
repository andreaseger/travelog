import { describe, expect, test } from "vite-plus/test";
import type { Overview } from "../../data/trip.ts";
import { groupIdeas, openScope, sideDestinations, stopAt, visitsOn, whichStop } from "./logic.ts";

// Datong twice, with Pingyao between; the Stops share their Travel Days.
const stop = (id: string, destinationId: string, arriveDate: string, departDate: string) => ({
  id,
  destinationId,
  arriveDate,
  departDate,
});
const first = stop("s1", "datong", "2027-09-08", "2027-09-11");
const pingyao = stop("s2", "pingyao", "2027-09-11", "2027-09-14");
const second = stop("s3", "datong", "2027-09-14", "2027-09-16");
const stops = [first, pingyao, second];
const idea = (name: string, ...dates: string[]) => ({
  name,
  visits: dates.map((date, i) => ({ entryId: `${name}-${date}`, date, position: i })),
});
const names = (ideas: { name: string }[]) => ideas.map((i) => i.name);

test("a Stop says which one it is only when its Destination has several", () => {
  expect(whichStop(stops, second)).toBe("second of 2 Stops here");
  expect(whichStop(stops, pingyao)).toBeNull();
});

test("Ideas split into open, on this Stop's days, and planned on another Stop here", () => {
  const ideas = [
    idea("Grottoes", "2027-09-09"),
    idea("Wall"),
    idea("Noodles", "2027-09-09", "2027-09-15"),
    idea("Left behind", "2027-09-30"),
  ];
  const groups = groupIdeas(ideas, new Set(["2027-09-14", "2027-09-15", "2027-09-16"]), [first, second]);
  expect(names(groups.open)).toEqual(["Wall"]);
  expect(names(groups.planned)).toEqual(["Noodles"]);
  expect(groups.elsewhere.map((g) => [g.label, names(g.ideas)])).toEqual([
    ["Planned on your first Stop here", ["Grottoes"]],
    ["Planned on other days", ["Left behind"]],
  ]);
});

test("a day's Visits come in the Day Plan's order, whatever order the Ideas have", () => {
  const at = (name: string, position: number) => ({
    name,
    visits: [{ entryId: name, date: "2027-09-09", position }],
  });
  expect(
    visitsOn([at("late", 2), at("early", 0), idea("no day")], "2027-09-09").map((v) => v.idea.name),
  ).toEqual(["early", "late"]);
});

test("Day Trips based at the Destination and Stopovers of the Leg out go with the Stop", () => {
  const destination = (id: string, baseDestinationId: string | null = null) => ({ id, baseDestinationId });
  const overview = {
    stops,
    destinations: [
      destination("datong"),
      // Has a Stop of its own, so it isn't an extra even though it is based here.
      destination("pingyao", "datong"),
      destination("hanging-temple", "datong"),
      destination("taiyuan"),
      destination("elsewhere", "pingyao"),
    ],
    legs: [{ fromStopId: "s1", selected: { segments: [{ stopoverDestinationId: "taiyuan" }] } }],
  } as unknown as Overview;
  const ids = (s: typeof first) => sideDestinations(overview, s).map((d) => d.id);
  expect(ids(first)).toEqual(["hanging-temple", "taiyuan"]);
  expect(ids(second)).toEqual(["hanging-temple"]);
});

describe("which scope and Stop open by themselves", () => {
  test("a Stop opens on today only while you are there", () => {
    expect(openScope(first, "2027-09-11")).toEqual({ day: "2027-09-11" });
    expect(openScope(first, "2027-09-12")).toEqual({});
  });

  test("a Destination opens at its Stop under way, else the next, else the last", () => {
    expect(stopAt(stops, "datong", "2027-09-01")?.id).toBe("s1");
    expect(stopAt(stops, "datong", "2027-09-12")?.id).toBe("s3");
    expect(stopAt(stops, "datong", "2027-10-01")?.id).toBe("s3");
    expect(stopAt(stops, "nowhere", "2027-09-12")).toBeUndefined();
  });
});
