import { expect, test } from "vite-plus/test";
import type { Overview } from "../../data/trip.ts";
import { legWithNotes, untimedLegsOn } from "./LegNotes.tsx";

// Home → Osaka (2 to 6 April) → Kyoto (6 to 9 April) → Home.
const overview = (legs: object[]) =>
  ({
    trip: { startDate: "2027-04-01" },
    stops: [
      { id: "osaka", departDate: "2027-04-06" },
      { id: "kyoto", departDate: "2027-04-09" },
    ],
    legs,
  }) as unknown as Overview;
const leg = (id: string, fromStopId: string | null, toStopId: string | null, more = {}) => ({
  id,
  fromStopId,
  toStopId,
  notes: "Tickets at the green machine",
  selected: null,
  ...more,
});
const timed = { selected: { segments: [{ id: "train" }] } };

test("a Leg's notes stand under its Segment", () => {
  const trip = overview([leg("a", "osaka", "kyoto", timed)]);
  expect(legWithNotes(trip, "train")?.id).toBe("a");
  expect(legWithNotes(trip, "bus")).toBeUndefined();
  expect(
    legWithNotes(overview([leg("a", "osaka", "kyoto", { ...timed, notes: " " })]), "train"),
  ).toBeUndefined();
});

test("without a Segment they are on the day the Stop before ends", () => {
  const trip = overview([
    leg("out", null, "osaka"),
    leg("on", "osaka", "kyoto"),
    leg("back", "kyoto", null),
    leg("off the route", "kyoto", "osaka"),
  ]);
  const on = (date: string) => untimedLegsOn(trip, date).map((l) => l.id);
  expect(on("2027-04-01")).toEqual(["out"]);
  expect(on("2027-04-06")).toEqual(["on"]);
  expect(on("2027-04-09")).toEqual(["back"]);
  // With a Segment they already have a row to stand under.
  expect(untimedLegsOn(overview([leg("a", "osaka", "kyoto", timed)]), "2027-04-06")).toEqual([]);
});
