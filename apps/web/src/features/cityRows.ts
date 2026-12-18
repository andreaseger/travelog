import { fold } from "@travelog/domain/rules";
import type { City, PlaceCity } from "../data/cities.ts";

/**
 * A place the form already knows, listed before the city suggestions: for a new Stop, one of the
 * Trip's Destinations. `detail` says where it is known from ("Stop 03").
 */
export type Known = {
  id: string;
  name: string;
  localName: string | null;
  lang: string | null;
  countryCode: string | null;
  detail: string;
};

/** One option of the list, in the order shown. */
export type Row = { known: Known } | { city: City } | { place: PlaceCity };

/**
 * The options for what was typed: the known places, then the bundled list's cities, then Google's.
 * A city that is already a known place (the Trip's Osaka, the list's Osaka) is left out, and so is
 * a Google place the list has (Google's Hakone, the list's Hakone): each shows once.
 */
export function cityRows(known: Known[], cities: City[], places: PlaceCity[]): Row[] {
  const isKnown = (c: { name: string; countryCode: string | null }) =>
    known.some(
      (k) => fold(k.name) === fold(c.name) && (k.countryCode === null || k.countryCode === c.countryCode),
    );
  const listed = cities.filter((city) => !isKnown(city));
  return [
    ...known.map((k) => ({ known: k })),
    ...listed.map((city) => ({ city })),
    ...places
      .filter((p) => !isKnown(p) && !cities.some((c) => c.name === p.name && c.countryCode === p.countryCode))
      .map((place) => ({ place })),
  ];
}

/** The option Enter takes when none is highlighted: the one named exactly what was typed. */
export function exactRow(rows: Row[], text: string): Row | undefined {
  const q = fold(text);
  if (!q) return undefined;
  return rows.find((row) => {
    const { name, localName } =
      "known" in row ? row.known : "city" in row ? row.city : { ...row.place, localName: null };
    return fold(name) === q || (localName !== null && fold(localName) === q);
  });
}
