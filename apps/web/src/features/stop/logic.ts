type StopDates = { id: string; destinationId: string; arriveDate: string; departDate: string };
type Planned = { visits: readonly { date: string }[] };

const has = (stop: Pick<StopDates, "arriveDate" | "departDate">, date: string) =>
  stop.arriveDate <= date && date <= stop.departDate;

const ordinals = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
] as const;
const ordinal = (n: number) => ordinals[n - 1] ?? `${n}th`;

/** "second of 2 Stops here", or null when it is the only one at its Destination. */
export function whichStop(stops: readonly StopDates[], stop: StopDates): string | null {
  const here = stops.filter((s) => s.destinationId === stop.destinationId);
  if (here.length < 2) return null;
  return `${ordinal(here.findIndex((s) => s.id === stop.id) + 1)} of ${here.length} Stops here`;
}

export type IdeaGroups<T> = {
  /** Without a Visit anywhere. */
  open: T[];
  /** Planned only on other days, by the Stop that has them. */
  elsewhere: { label: string; ideas: T[] }[];
};

/**
 * Sorts the Ideas around a Stop, whose `days` these are. An Idea is shared by every Stop near it,
 * so one planned from another Stop is neither open nor on this Stop's days: it goes with another
 * Stop in the same city that has it, else with the first Stop on its date, or under "other days".
 */
export function groupIdeas<T extends Planned>(
  ideas: readonly T[],
  days: ReadonlySet<string>,
  destinationId: string,
  /** In route order, with their Destinations' names. */
  stops: readonly (StopDates & { name: string })[],
): IdeaGroups<T> {
  const open: T[] = [];
  const elsewhere = new Map<string, T[]>();
  const own = stops.filter((s) => s.destinationId === destinationId);
  for (const idea of ideas) {
    if (!idea.visits.length) open.push(idea);
    else if (!idea.visits.some((v) => days.has(v.date))) {
      const there = (s: StopDates) => idea.visits.some((v) => has(s, v.date));
      const here = own.findIndex(there);
      const other = stops.find(there);
      const label =
        here >= 0
          ? `Planned on your ${ordinal(here + 1)} Stop here`
          : other
            ? `Planned in ${other.name}`
            : "Planned on other days";
      elsewhere.set(label, [...(elsewhere.get(label) ?? []), idea]);
    }
  }
  const order = [
    ...own.map((_, i) => `Planned on your ${ordinal(i + 1)} Stop here`),
    ...stops.map((s) => `Planned in ${s.name}`),
    "Planned on other days",
  ];
  return {
    open,
    elsewhere: [...elsewhere]
      .map(([label, list]) => ({ label, ideas: list }))
      .sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label)),
  };
}

/** Ideas of the areas opened by themselves together, and how far such an area is at most. */
const OPEN_IDEAS = 8;
const OPEN_KM = 60;

/**
 * Which areas near a Stop show their Ideas without a click: the closest few, as long as the list
 * stays short. Another Stop's own city never does, since its Ideas are planned from there.
 */
export function openAreas(
  groups: readonly { area: { key: string }; km: number; ideas: readonly unknown[] }[],
  isStop: (key: string) => boolean,
): Set<string> {
  const open = new Set<string>();
  let shown = 0;
  for (const { area, km, ideas } of groups) {
    if (isStop(area.key)) continue;
    if (km > OPEN_KM || shown + ideas.length > OPEN_IDEAS) break;
    shown += ideas.length;
    open.add(area.key);
  }
  return open;
}

type Badge = { entryId: string; date: string; position: number };

/** A day's Visits of these Ideas, in the Day Plan's order. */
export function visitsOn<V extends Badge, T extends { visits: readonly V[] }>(
  ideas: readonly T[],
  date: string,
) {
  return ideas
    .flatMap((idea) => idea.visits.filter((v) => v.date === date).map((visit) => ({ idea, visit })))
    .sort((a, b) => a.visit.position - b.visit.position);
}

/** The scope a Stop opens in: today while you are there, else all of it. */
export function openScope(stop: Pick<StopDates, "arriveDate" | "departDate">, today: string) {
  return has(stop, today) ? { day: today } : {};
}

/**
 * Which of a Destination's Stops to open when only the Destination is known: the one under way,
 * else the next to come, else the last.
 */
export function stopAt<S extends StopDates>(
  stops: readonly S[],
  destinationId: string,
  today: string,
): S | undefined {
  const here = stops.filter((s) => s.destinationId === destinationId);
  return here.find((s) => today <= s.departDate) ?? here.at(-1);
}
