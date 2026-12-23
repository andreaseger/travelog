import type { Overview } from "../data/trip.ts";
import type { DateRange } from "./dateRange.ts";
import { RangeCalendar } from "./RangeCalendar.tsx";
import { stopBand } from "./route/forms.tsx";
import { formatDate, plural } from "./route/format.ts";
import { destinationName } from "./route/RouteTimeline.tsx";
import { planTripDates } from "./tripDates.ts";
import styles from "./route/Route.module.css";

/** Booked Stays, and booked Legs with dates: they keep their dates when everything else moves. */
function bookedCount(overview: Overview) {
  const stays = overview.stops.flatMap((s) => s.stays).filter((s) => s.bookingStatus === "booked");
  const legs = overview.legs.filter((l) =>
    l.rides.some((r) => r.bookingStatus === "booked" && r.segmentIds.length > 0),
  );
  return stays.length + legs.length;
}

/**
 * The Trip's dates on one calendar, with the Stops' nights marked. A new start offers "Move
 * everything with it" (on unless turned off): every Stop, Stay, Leg and Day Plan moves as many
 * days, and the end too until another is picked. See `planTripDates`.
 */
export function TripDatesFields({
  overview,
  value,
  onChange,
  moveEverything,
  onMoveEverythingChange,
}: {
  overview: Overview;
  value: DateRange;
  onChange: (range: DateRange) => void;
  moveEverything: boolean;
  onMoveEverythingChange: (on: boolean) => void;
}) {
  const { trip } = overview;
  const newStart = !!value.start && value.start !== trip.startDate;
  const plan = planTripDates(trip, value, moveEverything);
  const shift = value.start ? Math.abs(plan.ok ? plan.days : 0) : 0;
  const booked = bookedCount(overview);
  const length = plural(overview.days.length, "day");

  let note: string | undefined;
  if (plan.ok && !value.end) {
    note = plan.days
      ? `Back home ${formatDate(plan.patch.endDate)}, keeping its ${length}, or pick another day.`
      : `Back home ${formatDate(plan.patch.endDate)}, or pick another day.`;
  }

  return (
    <>
      <RangeCalendar
        label="Leave home and Back home"
        unit="days"
        value={value}
        onChange={onChange}
        ends={{ start: "Leave home", end: "Back home" }}
        prompts={{ start: "Pick the day you leave home", end: "pick the day you're back home" }}
        bands={overview.stops.map((s) => stopBand(s, destinationName(overview, s.destinationId).name))}
        bandsLabel="Nights at the Stops"
        note={note}
      />
      {newStart && overview.stops.length > 0 && (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={moveEverything}
            onChange={(event) => onMoveEverythingChange(event.target.checked)}
          />
          <span>
            Move everything with it
            <small>
              {moveEverything && plan.ok && plan.days !== 0
                ? `Every Stop, Stay, Leg and Day Plan moves ${plural(shift, "day")} ${plan.days > 0 ? "later" : "earlier"}.`
                : "The Stops stay on their dates; they must still fit in the Trip."}
              {moveEverything &&
                booked > 0 &&
                (booked === 1
                  ? " 1 booked Stay or Leg keeps its dates and becomes a Conflict: check the booking."
                  : ` ${booked} booked Stays and Legs keep their dates and become Conflicts: check the bookings.`)}
            </small>
          </span>
        </label>
      )}
    </>
  );
}
