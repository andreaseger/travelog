import { Link } from "@tanstack/react-router";
import { Icon, IconButton, Menu } from "../../components/index.ts";
import { useTripFixes } from "../../data/fixes.ts";
import { dayTripsOn } from "../dayTrips.ts";
import { destinationLink } from "../stop/links.ts";
import type { DayContext } from "./context.ts";
import { longDate } from "./plan.ts";
import styles from "./DayTripsLine.module.css";

/**
 * "Day trip to Kyoto" in a day's header, with the way to take it back.
 */
export function DayTripsLine({ ctx }: { ctx: DayContext }) {
  const { tripId, overview, date } = ctx;
  const fixes = useTripFixes(tripId);
  const trips = dayTripsOn(overview, date);
  if (!trips.length) return null;
  return (
    <div className={styles.line}>
      {trips.map(({ id, destination }) => (
        <span key={id} className={styles.trip}>
          <Icon name="tour" size={18} />
          <span>
            Day trip to <Link {...destinationLink(tripId, overview, destination.id)}>{destination.name}</Link>
          </span>
          <IconButton
            icon="close"
            label={`No day trip to ${destination.name}`}
            onClick={() =>
              fixes.removeDayTrip(
                { id, date, destinationId: destination.id },
                `No day trip to ${destination.name} on ${longDate(date)} any more.`,
              )
            }
          />
        </span>
      ))}
    </div>
  );
}

/** Marks the day as a Day Trip to one of the Trip's other Destinations. */
export function AddDayTrip({ ctx }: { ctx: DayContext }) {
  const { tripId, overview, date } = ctx;
  const fixes = useTripFixes(tripId);
  const here = new Set([
    ...ctx.destinationIds,
    ...overview.stops.filter((s) => s.arriveDate <= date && date <= s.departDate).map((s) => s.destinationId),
  ]);
  const others = overview.destinations.filter((d) => !here.has(d.id));
  if (!others.length) return null;
  return (
    <div>
      <Menu
        label="Add a day trip"
        text="Add a day trip"
        icon="tour"
        align="start"
        items={others.map((d) => ({
          id: d.id,
          label: d.name,
          onSelect: () => fixes.addDayTrip(date, d.id, `Day trip to ${d.name} on ${longDate(date)}.`),
        }))}
      />
    </div>
  );
}
