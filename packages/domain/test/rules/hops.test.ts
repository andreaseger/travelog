import { describe, expect, test } from "bun:test";
import { estimateHop } from "../../src/rules/hops.ts";

describe("estimateHop", () => {
  const namba = { lat: 34.6664, lng: 135.5011 };

  test("walks short distances at about 4.5 km/h along the streets", () => {
    // About 930 m in a straight line, so roughly 1.2 km on foot.
    const dotonbori = { lat: 34.6687, lng: 135.5013 };
    const shinsaibashi = { lat: 34.6748, lng: 135.5013 };
    expect(estimateHop(namba, dotonbori).mode).toBe("walk");
    const hop = estimateHop(namba, shinsaibashi);
    expect(hop).toMatchObject({ mode: "walk", minutes: 17, meters: 1214 });
  });

  test("takes transit beyond walking distance, faster per km on a Day Trip than across town", () => {
    const umeda = { lat: 34.7025, lng: 135.4959 };
    const nara = { lat: 34.6851, lng: 135.8048 };
    const acrossTown = estimateHop(namba, umeda);
    const dayTrip = estimateHop(namba, nara);
    expect(acrossTown.mode).toBe("transit");
    expect(acrossTown.minutes).toBe(25);
    // Namba to Nara: about an hour, close to the real train ride plus getting to the station.
    expect(dayTrip.minutes).toBe(63);
    expect(dayTrip.minutes / dayTrip.meters).toBeLessThan(acrossTown.minutes / acrossTown.meters);
  });

  test("between cities it is an express train, not hours of local ones", () => {
    const himeji = { lat: 34.8394, lng: 134.6939 };
    const tokyo = { lat: 35.6812, lng: 139.7671 };
    expect(estimateHop(namba, himeji).minutes).toBeLessThan(100);
    expect(estimateHop(namba, tokyo).minutes).toBeLessThan(4 * 60);
  });

  test("a chosen mode is estimated as asked, even for a short distance", () => {
    const close = { lat: 34.6687, lng: 135.5013 };
    expect(estimateHop(namba, close, "taxi")).toMatchObject({ mode: "taxi", minutes: 6 });
    expect(estimateHop(namba, namba)).toMatchObject({ mode: "walk", minutes: 0, meters: 0 });
  });
});
