import { expect, test } from "bun:test";
import { isInMainlandChina } from "@travelog/domain/rules";
import list from "../data/cities.json" with { type: "json" };

test("the outline of mainland China agrees with the country of every listed city", () => {
  const [name, country, lat, lng] = ["name", "countryCode", "lat", "lng"].map((c) => list.columns.indexOf(c));
  const wrong = (list.cities as unknown[][])
    .filter(
      (city) =>
        isInMainlandChina({ lat: city[lat!] as number, lng: city[lng!] as number }) !==
        (city[country!] === "CN"),
    )
    .map((city) => city[name!]);
  // The list's own slips: parishes of Macau under CN, and Hekou drawn across the river in Vietnam.
  expect(wrong.toSorted((a, b) => String(a).localeCompare(String(b)))).toEqual([
    "Hekou",
    "Nossa Senhora de Fátima",
    "Santo António",
    "São Lázaro",
    "São Lourenço",
  ]);
});

test("the Android app has the same outline", async () => {
  const [ours, theirs] = await Promise.all(
    [
      "../../../packages/domain/src/rules/china-outline.json",
      "../../android/app/src/main/resources/china-outline.json",
    ].map((path) => Bun.file(new URL(path, import.meta.url)).text()),
  );
  expect(theirs).toBe(ours!);
});
