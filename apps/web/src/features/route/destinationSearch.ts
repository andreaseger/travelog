import { fold } from "@travelog/domain/rules";
import type { Overview } from "../../data/trip.ts";
import type { Known } from "../cityRows.ts";

const stopLabel = (n: number) => String(n).padStart(2, "0");
const listFormat = new Intl.ListFormat("en", { type: "conjunction" });

/**
 * The Trip's Destinations for the New Stop field, matching `text` like the city search: by the
 * start of the name or the local name, then the start of a word in it, then anywhere in it, so
 * "kyo" finds Kyoto and then Tokyo. Accents and case don't count. Ties, and an empty field, go
 * by the latest Stop first; Destinations without a Stop (Day Trips, Stopovers) come last.
 */
export function findDestinations(overview: Pick<Overview, "destinations" | "stops">, text: string): Known[] {
  const q = fold(text);
  const stopsOf = (id: string) => overview.stops.filter((s) => s.destinationId === id).map((s) => s.number);
  const ranked = overview.destinations.flatMap((d) => {
    const numbers = stopsOf(d.id);
    const names = [d.name, d.localName ?? ""].map(fold).filter(Boolean);
    const rank = !q
      ? 0
      : names.some((n) => n.startsWith(q))
        ? 0
        : names.some((n) => n.split(" ").some((word) => word.startsWith(q)))
          ? 1
          : names.some((n) => n.includes(q))
            ? 2
            : -1;
    if (rank < 0) return [];
    const known: Known = {
      id: d.id,
      name: d.name,
      localName: d.localName,
      lang: d.lang,
      countryCode: d.countryCode,
      detail: numbers.length
        ? `${numbers.length === 1 ? "Stop" : "Stops"} ${listFormat.format(numbers.map(stopLabel))}`
        : "In this Trip",
    };
    return [{ known, rank, latest: Math.max(0, ...numbers) }];
  });
  return ranked.toSorted((a, b) => a.rank - b.rank || b.latest - a.latest).map((r) => r.known);
}
