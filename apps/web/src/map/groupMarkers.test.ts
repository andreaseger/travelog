import { expect, test } from "vite-plus/test";
import { groupMarkers } from "./groupMarkers.ts";
import type { MapMarker } from "./types.ts";

const idea = (id: string, lat: number, lng: number): MapMarker => ({
  id,
  kind: "idea",
  position: { lat, lng },
  label: id,
});
const castle = idea("castle", 34.687, 135.526);
const tower = idea("tower", 34.652, 135.506);
const nara = idea("nara", 34.685, 135.843);
const stop: MapMarker = { ...idea("stop", 34.69, 135.5), kind: "stay" };

test("Ideas that lie over each other become one marker with their count; Stops never do", () => {
  const { markers, members } = groupMarkers([stop, castle, tower, nara], 8);
  expect(markers.map((m) => [m.id, m.number])).toEqual([
    ["cluster:castle", 2],
    ["nara", undefined],
    ["stop", undefined],
  ]);
  expect(members.get("cluster:castle")).toMatchObject({ north: 34.687, south: 34.652 });
});

test("zooming in takes them apart, and so does selecting one", () => {
  expect(groupMarkers([castle, tower, nara], 12).markers).toHaveLength(3);
  expect(groupMarkers([castle, tower, nara], 5, ["castle"]).markers.map((m) => m.id)).toEqual([
    "cluster:tower",
    "castle",
  ]);
});
