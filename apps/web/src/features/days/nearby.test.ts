import { expect, test } from "vite-plus/test";
import type { Idea } from "../../data/board.ts";
import { aroundYou, nearby } from "./nearby.ts";

const NAMBA = { lat: 34.6664, lng: 135.5011 };
const TODAY = "2026-12-23";
const idea = (
  name: string,
  at: { lat: number; lng: number } | null,
  ...visits: [date: string, status: string][]
) =>
  ({
    id: name,
    name,
    lat: at?.lat ?? null,
    lng: at?.lng ?? null,
    visits: visits.map(([date, status]) => ({ entryId: `${name}-${date}`, date, dayNumber: 1, status })),
  }) as unknown as Idea;

test("lists what isn't on the day, nearest first, with the Visit that would move", () => {
  const near = { lat: 34.6687, lng: 135.5013 };
  const far = { lat: 34.7053, lng: 135.4896 };
  const spots = nearby(
    [
      idea("far", far),
      idea("nowhere", null),
      idea("on the day", near, [TODAY, "planned"]),
      idea("done before", near, ["2026-12-22", "done"]),
      idea("tomorrow", near, ["2026-12-21", "planned"], ["2026-12-24", "planned"]),
      idea("skipped before", NAMBA, ["2026-12-22", "skipped"]),
    ],
    TODAY,
    [{ name: "Namba", at: NAMBA }],
  );
  expect(spots.map((s) => [s.idea.name, s.visit?.date ?? null, s.done])).toEqual([
    ["skipped before", null, null],
    ["tomorrow", "2026-12-24", null],
    ["far", null, null],
    ["nowhere", null, null],
    ["done before", null, "2026-12-22"],
  ]);
  expect(spots[1]!.meters).toBeGreaterThan(200);
  expect(spots[1]!.meters).toBeLessThan(300);
  expect(spots[3]!.meters).toBeNull();
});

test("counts from the nearest of the day's places, and says which", () => {
  const umeda = { name: "Umeda", at: { lat: 34.7053, lng: 135.4896 } };
  const spots = nearby(
    [idea("by Umeda", { lat: 34.7063, lng: 135.4896 }), idea("by Namba", { lat: 34.6714, lng: 135.5011 })],
    TODAY,
    [{ name: "Namba", at: NAMBA }, umeda],
  );
  expect(spots.map((s) => [s.idea.name, s.from?.name])).toEqual([
    ["by Umeda", "Umeda"],
    ["by Namba", "Namba"],
  ]);
  expect(nearby([idea("alone", NAMBA)], TODAY, [])[0]).toMatchObject({ meters: null, from: null });
});

test("around you is what the day's cities reach and what is near you, whatever its city", () => {
  const osaka = { id: "osaka", name: "Osaka", reachKm: 50, lat: 34.6937, lng: 135.5023 };
  const kept = { ...idea("kept", { lat: 35.68, lng: 139.65 }), destinationId: "osaka" } as Idea;
  const ideas = [
    idea("castle", NAMBA),
    idea("nara", { lat: 34.6851, lng: 135.8431 }),
    idea("himeji", { lat: 34.8394, lng: 134.6939 }),
    idea("no place", null),
    kept,
  ];
  const around = (you: typeof NAMBA | null) => aroundYou(ideas, [osaka], you).map((i) => i.name);
  expect(around(null)).toEqual(["castle", "nara", "kept"]);
  // On a day out in Kobe, Himeji comes into reach.
  expect(around({ lat: 34.6901, lng: 135.1956 })).toContain("himeji");
});
