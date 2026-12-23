import { expect, test } from "vite-plus/test";
import { legOfMarker, legOnMap } from "./legMap.ts";

const onomichi = { lat: 34.41, lng: 133.2 };
const kyoto = { lat: 35.01, lng: 135.77 };
const hiroshima = { key: "s1", name: "Hiroshima", lat: 34.39, lng: 132.46 };
const train = { modes: ["train"], modesTentative: false, bookingStatus: "booked" };
const open = { modes: [], modesTentative: false, bookingStatus: null };
const leg = { id: "leg1", modes: ["train"], modesTentative: false, selected: { bookingStatus: "booked" } };

test("a Leg without Stopovers is one line", () => {
  const { lines, markers } = legOnMap({ ...leg, stopovers: [], rides: [train] }, onomichi, kyoto);
  expect(lines.map((l) => l.path)).toEqual([[onomichi, kyoto]]);
  expect(markers).toEqual([]);
});

test("a Leg bends through its Stopover, each ride drawn the way it is travelled", () => {
  const { lines, markers } = legOnMap(
    { ...leg, stopovers: [hiroshima], rides: [train, open] },
    onomichi,
    kyoto,
  );
  const at = { lat: hiroshima.lat, lng: hiroshima.lng };
  expect(lines.map((l) => l.path)).toEqual([
    [onomichi, at],
    [at, kyoto],
  ]);
  expect(lines[0]!.status).not.toBe(lines[1]!.status);
  expect(markers.map((m) => [m.label, legOfMarker(m.id)])).toEqual([["Hiroshima", "leg1"]]);
});

test("a Stopover without a spot is left out, and the line goes on to the next one", () => {
  const nowhere = { key: "s0", name: "Somewhere", lat: null, lng: null };
  const { lines } = legOnMap(
    { ...leg, stopovers: [nowhere, hiroshima], rides: [train, train, open] },
    onomichi,
    kyoto,
  );
  expect(lines.map((l) => l.id)).toEqual(["leg1:0", "leg1:2"]);
});
