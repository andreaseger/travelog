import { describe, expect, test } from "bun:test";
import { estimateHop, suggestedHopMode } from "../../src/rules/hops.ts";

describe("estimateHop", () => {
  const namba = { lat: 34.6664, lng: 135.5011 };

  test("walks short distances at about 4.5 km/h along the streets", () => {
    // About 930 m in a straight line, so roughly 1.2 km on foot.
    const dotonbori = { lat: 34.6687, lng: 135.5013 };
    const shinsaibashi = { lat: 34.6748, lng: 135.5013 };
    expect(suggestedHopMode(namba, dotonbori, "transit")).toBe("walk");
    const hop = estimateHop(namba, shinsaibashi, suggestedHopMode(namba, shinsaibashi, "transit"));
    expect(hop).toMatchObject({ mode: "walk", minutes: 17, meters: 1214 });
  });

  test("takes transit beyond walking distance, faster per km on a Day Trip than across town", () => {
    const umeda = { lat: 34.7025, lng: 135.4959 };
    const nara = { lat: 34.6851, lng: 135.8048 };
    const acrossTown = estimateHop(namba, umeda, suggestedHopMode(namba, umeda, "transit"));
    const dayTrip = estimateHop(namba, nara, "transit");
    expect(acrossTown.mode).toBe("transit");
    expect(acrossTown.minutes).toBe(25);
    // Namba to Nara: about an hour, close to the real train ride plus getting to the station.
    expect(dayTrip.minutes).toBe(63);
    expect(dayTrip.minutes / dayTrip.meters).toBeLessThan(acrossTown.minutes / acrossTown.meters);
  });

  test("between cities it is an express train, not hours of local ones", () => {
    const himeji = { lat: 34.8394, lng: 134.6939 };
    const tokyo = { lat: 35.6812, lng: 139.7671 };
    expect(estimateHop(namba, himeji, "transit").minutes).toBeLessThan(100);
    expect(estimateHop(namba, tokyo, "transit").minutes).toBeLessThan(4 * 60);
  });

  test("a chosen mode is estimated as asked, even for a short distance", () => {
    const close = { lat: 34.6687, lng: 135.5013 };
    expect(estimateHop(namba, close, "taxi")).toMatchObject({ mode: "taxi", minutes: 6 });
    expect(estimateHop(namba, namba, "walk")).toMatchObject({ mode: "walk", minutes: 0, meters: 0 });
  });
});

describe("suggestedHopMode", () => {
  const from = { lat: 34.6664, lng: 135.5011 };
  /** A place at a route distance of about this many km. */
  const at = (km: number) => ({ ...from, lat: from.lat + km / 1.3 / 111.195 });
  const modes = (travelMode: "walk" | "transit" | "taxi" | "car") =>
    [0.3, 1.4, 2.8, 3.2, 45, 55].map((km) => suggestedHopMode(from, at(km), travelMode)).join(" ");

  test("short Hops are walked whatever the travel mode, and each mode has its limit", () => {
    expect(modes("transit")).toBe("walk walk transit transit transit transit");
    expect(modes("walk")).toBe("walk walk walk transit transit transit");
    expect(modes("taxi")).toBe("walk walk taxi taxi taxi transit");
    expect(modes("car")).toBe("walk walk car car car car");
  });
});
