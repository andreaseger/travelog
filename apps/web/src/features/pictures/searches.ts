import type { Overview } from "../../data/trip.ts";

// What a search for a picture starts with: the name of what it is for, then what is around it. The
// Android app offers the same (ui/Pictures.kt).

const countries = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: string) => {
  try {
    return countries.of(code);
  } catch {
    return undefined; // Not a code of a country.
  }
};

/** Each once, without the empty ones. */
const each = (...words: (string | null | undefined)[]) => [
  ...new Set(words.flatMap((w) => (w?.trim() ? [w.trim()] : []))),
];

/** Its countries and cities; what the Trip is called says less than where it goes. */
export function tripSearches({
  trip,
  stops,
  destinations,
}: Pick<Overview, "trip" | "stops" | "destinations">) {
  const visited = stops.flatMap((s) => destinations.find((d) => d.id === s.destinationId) ?? []);
  return each(
    ...visited.map((d) => d.countryCode && countryName(d.countryCode)),
    ...visited.map((d) => d.name),
    trip.name,
  );
}

export const destinationSearches = (d: { name: string; countryCode: string | null }) => {
  const country = d.countryCode && countryName(d.countryCode);
  return each(d.name, country && `${d.name} ${country}`, country);
};

/** Its Visits in their order, then the city, then what the day is called. */
export const daySearches = (visits: readonly string[], city?: string | null, title?: string | null) =>
  each(...visits, city, title);

/** Its name alone, with the city for one that many places have, and the city. */
export const placeSearches = (name: string, city?: string | null) =>
  each(name, city && !name.includes(city) ? `${name} ${city}` : null, city);
