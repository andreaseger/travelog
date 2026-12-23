import { describe, expect, test } from "vite-plus/test";
import {
  arcControlPoint,
  arcLatLngs,
  boundsOf,
  cameraFor,
  CITY_SPAN,
  fitPadding,
  fitProjection,
  mercator,
  NEARBY_SPAN,
  ringAround,
  viewBounds,
  type Bounds,
} from "./projection.ts";
import type { LatLng } from "./types.ts";

const seoul = { lat: 37.5665, lng: 126.978 };
const busan = { lat: 35.1796, lng: 129.0756 };
const tokyo = { lat: 35.6762, lng: 139.6503 };

describe("fitProjection", () => {
  test("puts the bounds' corners inside the padded box and centres the shorter side", () => {
    const bounds = boundsOf([seoul, busan, tokyo])!;
    const { project } = fitProjection(bounds, 800, 600, 40);
    const points = [seoul, busan, tokyo].map(project);
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(40 - 1e-9);
      expect(p.x).toBeLessThanOrEqual(760 + 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(40 - 1e-9);
      expect(p.y).toBeLessThanOrEqual(560 + 1e-9);
    }
    // The route is wide, so it fills the width: west and east edges touch the padding.
    const xs = points.map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(40);
    expect(Math.max(...xs)).toBeCloseTo(760);
    // North is up and east is right.
    expect(project(seoul).y).toBeLessThan(project(busan).y);
    expect(project(tokyo).x).toBeGreaterThan(project(seoul).x);
  });

  test("uneven padding keeps the route inside the box it leaves free", () => {
    const padding = { top: 10, right: 100, bottom: 30, left: 20 };
    const { project } = fitProjection(boundsOf([seoul, busan, tokyo])!, 600, 400, padding);
    const xs = [seoul, busan, tokyo].map((p) => project(p).x);
    expect(Math.min(...xs)).toBeCloseTo(20);
    expect(Math.max(...xs)).toBeCloseTo(500);
    const single = fitProjection(boundsOf([tokyo])!, 600, 400, padding).project(tokyo);
    expect(single).toEqual({ x: 260, y: 190 });
  });

  test("unproject finds the coordinates under a point, so a click can drop a pin", () => {
    const { project, unproject } = fitProjection(boundsOf([seoul, busan, tokyo])!, 800, 600, 40);
    for (const place of [seoul, busan, tokyo, { lat: 36, lng: 133 }]) {
      const back = unproject(project(place));
      expect(back.lat).toBeCloseTo(place.lat, 9);
      expect(back.lng).toBeCloseTo(place.lng, 9);
    }
  });

  test("a single point lands in the middle instead of dividing by zero", () => {
    const { project, scale } = fitProjection(boundsOf([tokyo])!, 400, 300);
    expect(Number.isFinite(scale)).toBe(true);
    expect(project(tokyo)).toEqual({ x: 200, y: 150 });
  });

  test("keeps the aspect ratio: equal distances east and north look equal near the equator", () => {
    const a = { lat: 0, lng: 0 };
    const { project } = fitProjection(boundsOf([a, { lat: 1, lng: 1 }])!, 500, 500, 0);
    const east = project({ lat: 0, lng: 1 });
    const north = project({ lat: 1, lng: 0 });
    const origin = project(a);
    expect(Math.abs(east.x - origin.x)).toBeCloseTo(Math.abs(north.y - origin.y), 0);
  });
});

describe("mercator", () => {
  test("clamps the poles instead of returning infinity", () => {
    expect(Number.isFinite(mercator({ lat: 90, lng: 0 }).y)).toBe(true);
  });
});

describe("flight arcs", () => {
  test("bend to the left of the direction of travel", () => {
    // Travelling east on screen (y down), left is up: a smaller y.
    expect(arcControlPoint({ x: 0, y: 0 }, { x: 100, y: 0 }).y).toBeLessThan(0);
  });

  test("the lat/lng arc starts and ends at the airports and bulges north when flying east", () => {
    const path = arcLatLngs(busan, tokyo, 16);
    expect(path[0]).toEqual(busan);
    expect(path.at(-1)!.lat).toBeCloseTo(tokyo.lat);
    expect(path.at(-1)!.lng).toBeCloseTo(tokyo.lng);
    expect(path[8]!.lat).toBeGreaterThan(Math.max(busan.lat, tokyo.lat));
  });
});

const centreOf = (b: Bounds) => ({ lat: (b.north + b.south) / 2, lng: (b.east + b.west) / 2 });

describe("viewBounds", () => {
  test("with nothing to show and no fallback there is no view, never a world view at 0,0", () => {
    expect(viewBounds([])).toBeNull();
    expect(viewBounds([], null)).toBeNull();
  });

  test("with nothing to show it looks at the fallback at city zoom", () => {
    const b = viewBounds([], seoul)!;
    expect(centreOf(b).lat).toBeCloseTo(seoul.lat);
    expect(centreOf(b).lng).toBeCloseTo(seoul.lng);
    expect(b.north - b.south).toBeCloseTo(CITY_SPAN);
    expect(b.east - b.west).toBeCloseTo(CITY_SPAN);
  });

  test("one place is shown a city wide, and the fallback is ignored", () => {
    const b = viewBounds([tokyo], seoul)!;
    expect(centreOf(b).lat).toBeCloseTo(tokyo.lat);
    expect(centreOf(b).lng).toBeCloseTo(tokyo.lng);
    expect(b.east - b.west).toBeCloseTo(CITY_SPAN);
  });

  test("places close together are shown at least a neighbourhood wide, not a city", () => {
    const b = viewBounds([tokyo, { lat: tokyo.lat + 0.001, lng: tokyo.lng + 0.002 }])!;
    expect(b.north - b.south).toBeCloseTo(NEARBY_SPAN);
    expect(b.east - b.west).toBeCloseTo(NEARBY_SPAN);
  });

  test("places far apart keep their own bounds", () => {
    expect(viewBounds([seoul, busan, tokyo])).toEqual(boundsOf([seoul, busan, tokyo]));
  });
});

describe("cameraFor", () => {
  /** Where Google draws `p` in a `width` × `height` map at `center` and whole `zoom`. */
  const onGoogle = (p: LatLng, cam: ReturnType<typeof cameraFor>, width: number, height: number) => {
    const world = 256 * 2 ** cam.zoom;
    const a = mercator(p);
    const c = mercator(cam.center);
    return { x: width / 2 + (a.x - c.x) * world, y: height / 2 + (a.y - c.y) * world };
  };

  test("puts every place inside the map, centred on them, at a whole zoom level", () => {
    const places = [seoul, busan, tokyo];
    const cam = cameraFor(boundsOf(places)!, 800, 600, fitPadding());
    expect(Number.isInteger(cam.zoom)).toBe(true);
    expect(cam.zoom).toBeGreaterThanOrEqual(4);
    for (const p of places.map((x) => onGoogle(x, cam, 800, 600))) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(800);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(600);
    }
  });

  test("a city-wide view of one place opens at city zoom on that place", () => {
    const cam = cameraFor(viewBounds([tokyo])!, 600, 500, fitPadding());
    expect(cam.zoom).toBeGreaterThanOrEqual(10);
    expect(cam.zoom).toBeLessThanOrEqual(13);
    const p = onGoogle(tokyo, cam, 600, 500);
    expect(p.x).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(600);
  });

  test("a small map whose padding would leave no room still fits its places", () => {
    const places = [seoul, busan];
    const cam = cameraFor(boundsOf(places)!, 160, 120, fitPadding({ bottom: 120 }));
    expect(cam.zoom).toBeGreaterThanOrEqual(4);
    for (const p of places.map((x) => onGoogle(x, cam, 160, 120))) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(160);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(120);
    }
  });
});

test("a ring is as far from its middle on every side", () => {
  const ring = ringAround(tokyo, 130);
  const north = ring[0]!;
  const east = ring[18]!;
  expect(north.lat - tokyo.lat).toBeCloseTo(130 / 111.19, 2);
  expect((east.lng - tokyo.lng) * Math.cos((tokyo.lat * Math.PI) / 180)).toBeCloseTo(130 / 111.19, 1);
  expect(ring.at(-1)!.lat).toBeCloseTo(north.lat, 9);
});
