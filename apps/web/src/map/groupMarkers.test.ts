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
  // Where its first place is, so that groups stay as far from each other as places.
  expect(markers[0]).toMatchObject({ position: castle.position, open: true });
  expect(members.get("cluster:castle")).toMatchObject({ north: 34.687, south: 34.652 });
});

test("zooming in takes them apart, and so does selecting one", () => {
  expect(groupMarkers([castle, tower, nara], 12).markers).toHaveLength(3);
  expect(groupMarkers([castle, tower, nara], 5, ["castle"]).markers.map((m) => m.id)).toEqual([
    "cluster:tower",
    "castle",
  ]);
});

test("a group is as open as its Ideas until one of them has a day", () => {
  const group = (...kinds: MapMarker["kind"][]) =>
    groupMarkers(
      kinds.map((kind, i) => ({ ...idea(`${i}`, 34.687, 135.526), kind })),
      8,
    ).markers[0];
  expect(group("idea", "done")).toMatchObject({ open: true, when: undefined });
  expect(group("idea", "visit")).toMatchObject({ open: false });
  expect(group("done", "done")).toMatchObject({ open: false, when: "past" });
});

test("Ideas in the background stay dots, without a count", () => {
  const dots = ["a", "b"].map((id, i) => ({
    id,
    kind: "ideaDot" as const,
    position: { lat: 34.69 + i * 0.001, lng: 135.5 },
    label: id.toUpperCase(),
  }));
  const { markers, members } = groupMarkers(dots, 5);
  expect(markers).toEqual([
    expect.objectContaining({ id: "cluster:a", kind: "ideaDot", label: "A and 1 more" }),
  ]);
  expect(members.has("cluster:a")).toBe(true);
});
