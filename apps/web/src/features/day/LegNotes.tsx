import type { Overview } from "../../data/trip.ts";
import { Icon, LabelTab } from "../../components/index.ts";
import { Markdown } from "../board/Markdown.tsx";
import { stopName } from "../route/RouteTimeline.tsx";
import styles from "./LegNotes.module.css";

type Leg = Overview["legs"][number];

/** The Leg a Segment belongs to, when it has notes. */
export const legWithNotes = (overview: Overview, segmentId: string): Leg | undefined =>
  overview.legs.find((l) => l.notes.trim() && l.selected?.segments.some((s) => s.id === segmentId));

/**
 * The Legs with notes that leave on a date by their Stop's dates alone: without a Segment they
 * have no row in the Day Plan to put the notes under.
 */
export function untimedLegsOn(overview: Overview, date: string): Leg[] {
  return overview.legs.filter((leg) => {
    if (!leg.notes.trim() || leg.selected?.segments.length) return false;
    const { stops, trip } = overview;
    const from = stops.findIndex((s) => s.id === leg.fromStopId);
    const to = stops.findIndex((s) => s.id === leg.toStopId);
    // Home is before the first Stop and after the last; a Leg off the route has no day.
    if ((leg.toStopId === null ? stops.length : to) !== from + 1) return false;
    return (stops[from]?.departDate ?? trip.startDate) === date;
  });
}

/** A Leg's notes on its Travel Day, to read: links, timetables, where to buy the ticket. */
export function LegNotes({
  overview,
  leg,
  title = false,
}: {
  overview: Overview;
  leg: Leg;
  title?: boolean;
}) {
  const name = `${stopName(overview, leg.fromStopId)} → ${stopName(overview, leg.toStopId)}`;
  return (
    <section className={styles.notes} aria-label={`Notes for ${name}`}>
      {title ? (
        <h3 className={styles.title}>
          {name}
          {leg.selected && <span className={styles.option}> {leg.selected.title}</span>}
        </h3>
      ) : (
        <LabelTab>
          <Icon name="sticky_note_2" size={14} /> Notes
        </LabelTab>
      )}
      <Markdown source={leg.notes} />
    </section>
  );
}

/** The notes of Legs without times, at the top of their Travel Day. */
export function UntimedLegNotes({ overview, date }: { overview: Overview; date: string }) {
  return untimedLegsOn(overview, date).map((leg) => (
    <LegNotes key={leg.id} overview={overview} leg={leg} title />
  ));
}
