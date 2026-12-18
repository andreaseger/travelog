import type { IdeaCategory, Priority } from "../../components/index.ts";

/** The fields of an Idea the board's filters and links look at. */
export type BoardIdea = {
  id: string;
  name: string;
  localName: string | null;
  notes: string;
  category: IdeaCategory;
  priority: Priority;
  lat: number | null;
  lng: number | null;
  placeRef: string | null;
  visits: readonly { date: string }[];
};

export type IdeaFilter = {
  query: string;
  categories: readonly IdeaCategory[];
  priorities: readonly Priority[];
  /** Only Ideas with no Visit yet. */
  unscheduled: boolean;
  /** Only Ideas without a place ("try sannakji"). */
  noPlace: boolean;
};

export const noFilter: IdeaFilter = {
  query: "",
  categories: [],
  priorities: [],
  unscheduled: false,
  noPlace: false,
};

/** Lower case without accents, so "senso" finds "Sensō-ji". */
function fold(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

export const hasPlace = (idea: Pick<BoardIdea, "lat" | "lng" | "placeRef">) =>
  (idea.lat !== null && idea.lng !== null) || !!idea.placeRef;

type Facet = "query" | "categories" | "priorities" | "unscheduled" | "noPlace";

/** Whether an Idea passes every active filter, leaving out the facet `skip` (for its counts). */
function passes(idea: BoardIdea, filter: IdeaFilter, skip?: Facet) {
  const query = fold(filter.query.trim());
  if (skip !== "query" && query) {
    const haystack = fold(`${idea.name} ${idea.localName ?? ""} ${idea.notes}`);
    if (!query.split(/\s+/).every((word) => haystack.includes(word))) return false;
  }
  if (skip !== "categories" && filter.categories.length && !filter.categories.includes(idea.category))
    return false;
  if (skip !== "priorities" && filter.priorities.length && !filter.priorities.includes(idea.priority))
    return false;
  if (skip !== "unscheduled" && filter.unscheduled && idea.visits.length > 0) return false;
  if (skip !== "noPlace" && filter.noPlace && hasPlace(idea)) return false;
  return true;
}

export function filterIdeas<T extends BoardIdea>(ideas: readonly T[], filter: IdeaFilter): T[] {
  return ideas.filter((idea) => passes(idea, filter));
}

export type FilterCounts = {
  categories: Partial<Record<IdeaCategory, number>>;
  priorities: Record<Priority, number>;
  unscheduled: number;
  noPlace: number;
};

/**
 * How many Ideas each filter chip would show: every other active filter applies, and choices in
 * the same group add up (a second category widens the list rather than narrowing it).
 */
export function filterCounts(ideas: readonly BoardIdea[], filter: IdeaFilter): FilterCounts {
  const counts: FilterCounts = {
    categories: {},
    priorities: { must: 0, want: 0, maybe: 0 },
    unscheduled: 0,
    noPlace: 0,
  };
  for (const idea of ideas) {
    if (passes(idea, filter, "categories"))
      counts.categories[idea.category] = (counts.categories[idea.category] ?? 0) + 1;
    if (passes(idea, filter, "priorities")) counts.priorities[idea.priority] += 1;
    if (passes(idea, filter, "unscheduled") && idea.visits.length === 0) counts.unscheduled += 1;
    if (passes(idea, filter, "noPlace") && !hasPlace(idea)) counts.noPlace += 1;
  }
  return counts;
}

export function isFiltered(filter: IdeaFilter) {
  return (
    !!filter.query.trim() ||
    filter.categories.length > 0 ||
    filter.priorities.length > 0 ||
    filter.unscheduled ||
    filter.noPlace
  );
}

/** Adds the value when missing, removes it when there. */
export function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/**
 * The Google place id in a place reference: "google:ChIJ…" or a bare id. References from other
 * providers ("osm:…") have none.
 */
export function googlePlaceId(placeRef: string | null | undefined): string | null {
  if (!placeRef) return null;
  if (placeRef.startsWith("google:")) return placeRef.slice("google:".length) || null;
  return placeRef.includes(":") ? null : placeRef;
}

/**
 * A Google Maps link for an Idea: its coordinates as the query, plus the place id when there is
 * one (Google then opens that exact place). Null for an Idea without a place.
 */
export function googleMapsUrl(idea: Pick<BoardIdea, "name" | "lat" | "lng" | "placeRef">): string | null {
  const placeId = googlePlaceId(idea.placeRef);
  const coords = idea.lat !== null && idea.lng !== null ? `${idea.lat},${idea.lng}` : null;
  if (!coords && !placeId) return null;
  const params = new URLSearchParams({ api: "1", query: coords ?? idea.name });
  if (placeId) params.set("query_place_id", placeId);
  return `https://www.google.com/maps/search/?${params}`;
}

/** The parts of the Trip overview the board needs to know which days it can plan. */
export type BoardOverview = {
  destinations: readonly { id: string; baseDestinationId: string | null }[];
  stops: readonly { id: string; number: number; destinationId: string }[];
  legs: readonly {
    selected: { segments: readonly { departDate: string; stopoverDestinationId: string | null }[] } | null;
  }[];
  days: readonly { date: string; dayNumber: number; stopIds: readonly string[]; isTravelDay: boolean }[];
};

export type BoardDay = {
  date: string;
  dayNumber: number;
  isTravelDay: boolean;
  /** The Stop the day belongs to here: the one at this Destination (or its base), else the last. */
  stop: number;
};

/**
 * The days an Idea of this Destination can be added to: the days of its Stops; for a Day Trip,
 * the days of the Stops at its base; for a Stopover, the Travel Days that pass through it.
 */
export function boardDays(overview: BoardOverview, destinationId: string): BoardDay[] {
  const destination = overview.destinations.find((d) => d.id === destinationId);
  const stopsAt = (id: string) => overview.stops.filter((s) => s.destinationId === id);
  let stops = stopsAt(destinationId);
  if (!stops.length && destination?.baseDestinationId) stops = stopsAt(destination.baseDestinationId);
  const stopIds = new Set(stops.map((s) => s.id));
  const stopoverDates = new Set(
    overview.legs.flatMap(
      (leg) =>
        leg.selected?.segments
          .filter((sg) => sg.stopoverDestinationId === destinationId)
          .map((sg) => sg.departDate) ?? [],
    ),
  );
  const numberOf = new Map(overview.stops.map((s) => [s.id, s.number]));
  return overview.days
    .filter((day) => day.stopIds.some((id) => stopIds.has(id)) || stopoverDates.has(day.date))
    .map((day) => {
      const own = day.stopIds.find((id) => stopIds.has(id)) ?? day.stopIds.at(-1);
      return {
        date: day.date,
        dayNumber: day.dayNumber,
        isTravelDay: day.isTravelDay,
        stop: (own && numberOf.get(own)) || 1,
      };
    });
}

/**
 * What deleting a Destination takes with it, for the confirm dialog: "Its 4 Ideas go too, 2 of them
 * planned on days." Counts that are zero are left out; null when there is nothing to lose.
 */
export function destinationLosses(ideas: readonly Pick<BoardIdea, "visits">[], hasNotes: boolean) {
  const count = ideas.length;
  const planned = ideas.filter((i) => i.visits.length > 0).length;
  const what = [hasNotes && "notes", count === 1 ? "1 Idea" : count > 1 && `${count} Ideas`].filter(Boolean);
  if (!what.length) return null;
  const verb = count === 1 && !hasNotes ? "goes" : "go";
  const schedule =
    planned === 0
      ? ""
      : count === 1
        ? ", and it is planned on a day"
        : planned === count
          ? ", all of them planned on days"
          : `, ${planned} of them planned on ${planned === 1 ? "a day" : "days"}`;
  return `Its ${what.join(" and ")} ${verb} too${schedule}.`;
}

/** The Day Trips based at a Destination outlive it: they are kept and become standalone. */
export function dayTripsKept(names: readonly string[]) {
  if (!names.length) return null;
  if (names.length === 1) return `${names[0]}, a Day Trip from here, stays and becomes standalone.`;
  return `The Day Trips from here (${names.join(", ")}) stay and become standalone.`;
}

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "Tue 21 Apr". */
export function shortDate(date: string) {
  const weekday = weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
  return `${weekday} ${Number(date.slice(8, 10))} ${months[Number(date.slice(5, 7)) - 1]}`;
}

export { formatDuration } from "../route/format.ts";

export const categoryLabels: Record<IdeaCategory, string> = {
  food: "Food",
  cafe: "Café",
  bar: "Bar",
  temple: "Temple",
  museum: "Museum",
  park: "Park",
  hike: "Hike",
  diving: "Diving",
  beach: "Beach",
  viewpoint: "Viewpoint",
  shopping: "Shopping",
  activity: "Activity",
  photoSpot: "Photo spot",
  stay: "Stay",
};

export const priorityLabels: Record<Priority, string> = { must: "Must do", want: "Want", maybe: "Maybe" };
