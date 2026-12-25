import { describe, expect, test } from "bun:test";
import {
  distanceMeters,
  fromGoogle,
  googleSpot,
  isInMainlandChina,
  toGcj02,
  toGoogle,
} from "../../src/rules/index.ts";

const at = (lat: number, lng: number) => ({ lat, lng });

describe("to and from Google's shifted map of mainland China", () => {
  // OpenStreetMap's coordinates (GPS), and where Google Maps itself has the place (25 Dec 2026).
  test.each([
    ["Oriental Pearl Tower", at(31.2419464, 121.4952604), at(31.2396889, 121.4997553)],
    ["Bell Tower of Xi'an", at(34.2610119, 108.9423419), at(34.2594667, 108.9470197)],
    ["Kingkey 100, Shenzhen", at(22.5456231, 114.1015812), at(22.542218, 114.106514)],
    ["Zhuhai station, beside Macau", at(22.2180959, 113.5439406), at(22.2149453, 113.5492275)],
    ["Futian port, beside Hong Kong", at(22.5179435, 114.0627302), at(22.516329, 114.06797)],
  ])("%s lands where Google has it", (_, gps, google) => {
    expect(distanceMeters(gps, google)).toBeGreaterThan(400);
    expect(distanceMeters(toGcj02(gps), google)).toBeLessThan(130);
    expect(googleSpot(gps)).toBe(
      Object.values(toGcj02(gps))
        .map((v) => v.toFixed(6))
        .join(","),
    );
  });

  test.each([
    ["Oriental Pearl Tower", at(31.2419464, 121.4952604), at(31.2396889, 121.4997553)],
    ["Bell Tower of Xi'an", at(34.2610119, 108.9423419), at(34.2594667, 108.9470197)],
    ["Kingkey 100, Shenzhen", at(22.5456231, 114.1015812), at(22.542218, 114.106514)],
  ])("%s comes back from Google to where it is", (_, gps, google) => {
    expect(distanceMeters(fromGoogle(google), gps)).toBeLessThan(130);
    expect(distanceMeters(fromGoogle(toGoogle(gps)), gps)).toBeLessThan(0.01);
  });

  test("the formula gives the known pair", () => {
    expect(googleSpot(at(31.2419464, 121.4952604))).toBe("31.239947,121.499710");
  });

  test.each([
    ["Ruins of St. Paul's, Macau", at(22.1976, 113.5409)],
    ["Lo Wu station, Hong Kong", at(22.5288679, 114.1131409)],
    ["Taipei 101", at(25.0336, 121.5646)],
    ["Senso-ji, Tokyo", at(35.7148, 139.7967)],
  ])("%s is the same on both", (_, spot) => {
    expect(fromGoogle(spot)).toEqual(spot);
    expect(toGoogle(spot)).toEqual(spot);
  });
});

test.each([
  ["Luohu port, Shenzhen", 22.5310759, 114.1133068, true],
  ["Lo Wu station, Hong Kong", 22.5288679, 114.1131409, false],
  ["Tsim Sha Tsui, Hong Kong", 22.2935926, 114.1695378, false],
  ["Gongbei port, Zhuhai", 22.2185803, 113.5489252, true],
  ["Portas do Cerco, Macau", 22.2157, 113.5495, false],
  ["Cotai, Macau", 22.1466, 113.5594, false],
  ["Hengqin, Zhuhai", 22.125, 113.53, true],
  ["Gulangyu, Xiamen", 24.4449557, 118.0623097, true],
  ["Kinmen, Taiwan", 24.4342, 118.3171, false],
  ["Matsu, Taiwan", 26.1517, 119.9289, false],
  ["Taipei", 25.033, 121.5654, false],
  ["Sanya, Hainan", 18.2528, 109.5119, true],
  ["Hekou, Yunnan", 22.5078, 103.9644, true],
  ["Lao Cai, Vietnam", 22.4975, 103.9657, false],
  ["Dandong station", 40.1228859, 124.3817595, true],
  ["Sinuiju, North Korea", 40.1006, 124.3981, false],
  ["Seoul", 37.5665, 126.978, false],
])("%s (%d, %d) is in mainland China: %p", (_, lat, lng, expected) => {
  expect(isInMainlandChina({ lat, lng })).toBe(expected);
});
