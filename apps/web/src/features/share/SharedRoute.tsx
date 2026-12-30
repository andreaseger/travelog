import { Fragment, type ReactNode } from "react";
import { Icon, PlaceName, Separated } from "../../components/index.ts";
import type { SharedTrip } from "../../data/share.ts";
import { useScriptFonts } from "../../design/fonts.ts";
import { font } from "../../design/tokens.ts";
import { Thumb } from "../pictures/Picture.tsx";
import { formatDate, formatDateRange, formatDuration } from "../route/format.ts";
import { LegMark, ModeIcons, Nights, Times } from "../route/RouteTimeline.tsx";
import rows from "../route/RouteTimeline.module.css";
import { clockText, legSummary, modeWords, segmentsOfRide, stopoverText } from "../route/timeline.ts";
import { todayIso } from "../TripFrame.tsx";
import styles from "./Share.module.css";

export function useTripFonts(trip: SharedTrip | undefined) {
  useScriptFonts(
    (trip?.destinations ?? []).flatMap((d) =>
      d.lang && d.lang in font.localScript ? [d.lang as keyof typeof font.localScript] : [],
    ),
  );
}

export const destinationOf = (trip: SharedTrip, id: string) => trip.destinations.find((d) => d.id === id);
export const stopOf = (trip: SharedTrip, id: string | null | undefined) =>
  trip.stops.find((s) => s.id === id);

function DestinationName({ trip, destinationId }: { trip: SharedTrip; destinationId: string }) {
  const d = destinationOf(trip, destinationId);
  return (
    <PlaceName
      name={d?.name ?? "?"}
      local={d?.localName ? { text: d.localName, lang: d.lang ?? "und" } : undefined}
    />
  );
}

export const stopName = (trip: SharedTrip, stopId: string | null) =>
  stopId === null
    ? trip.trip.homeName
    : (destinationOf(trip, stopOf(trip, stopId)?.destinationId ?? "")?.name ?? "?");

type SharedLeg = SharedTrip["legs"][number];
type Travel = Pick<SharedLeg, "modes" | "modesTentative"> & {
  title: string | null;
  bookingStatus: string | null;
  segments: NonNullable<SharedLeg["selected"]>["segments"];
};

/** A Leg or one of its rides: how, its times, and with what, as there are no details to open. */
function TravelRow({
  travel,
  inside,
  past,
}: {
  travel: Travel | undefined;
  inside?: boolean;
  past: boolean;
}) {
  const { segments = [], modes = [], modesTentative = false, title, bookingStatus } = travel ?? {};
  const summary = legSummary(segments);
  const names = segments.map((s) => [s.carrier, s.number].filter(Boolean).join(" ")).filter(Boolean);
  const open = modes.length ? `Ideally ${modeWords(modes)}` : "Travel not decided yet";
  return (
    <li className={`${rows.row} ${rows.leg}`} data-inside={inside || undefined}>
      {modes.length ? <ModeIcons modes={modes} tentative={modesTentative} /> : <span />}
      <span className={rows.legText}>
        {summary ? (
          <>
            <Times text={summary.times} />
            <span className={rows.meta}>
              <Separated
                parts={[formatDuration(summary.minutes), clockText(summary.clock), names.join(", ") || title]}
              />
            </span>
          </>
        ) : (
          <span className={title ? undefined : rows.muted}>{title ?? open}</span>
        )}
      </span>
      {bookingStatus && <LegMark conflict={false} status={bookingStatus} past={past} />}
    </li>
  );
}

function LegRows({ leg, past, today }: { leg: SharedLeg | undefined; past: boolean; today: string }) {
  if (!leg?.stopovers.length)
    return (
      <TravelRow
        past={past}
        travel={
          leg && {
            modes: leg.modes,
            modesTentative: leg.modesTentative,
            title: leg.selected?.title ?? null,
            bookingStatus: leg.selected?.bookingStatus ?? null,
            segments: leg.selected?.segments ?? [],
          }
        }
      />
    );
  return leg.rides.map((ride, i) => {
    const stopover = leg.stopovers[i];
    return (
      <Fragment key={ride.from ?? "start"}>
        <TravelRow inside={i > 0} past={past} travel={{ ...ride, segments: segmentsOfRide(leg, ride) }} />
        {stopover && (
          <li className={`${rows.row} ${rows.leg}`} data-inside>
            <span
              className={rows.stopover}
              data-planned={stopover.visits > 0 || undefined}
              data-past={stopover.date < today || undefined}
              aria-hidden="true"
            />
            <span className={rows.legText}>
              <span>{stopover.name}</span>
              <span className={rows.meta}>
                <Separated parts={["Stopover", ...stopoverText(stopover.visits)]} />
              </span>
            </span>
            <span className={rows.meta}>{formatDate(stopover.date)}</span>
          </li>
        )}
      </Fragment>
    );
  });
}

/**
 * The route as in the planner's list, without anything to press. The link doesn't tell how certain a
 * Stay is, so every night is a filled block: they show how long, and where the Trip is today.
 */
export function SharedRoute({ trip }: { trip: SharedTrip }) {
  const today = todayIso(undefined);
  const home = (key: string, date: string) => (
    <li key={key} className={`${rows.row} ${rows.home}`}>
      <Icon name="home" size={20} />
      <strong>Home · {trip.trip.homeName}</strong>
      <span className={rows.meta}>{formatDate(date)}</span>
    </li>
  );
  const leg = (from: string | null, to: string | null, arrives: string) => (
    <LegRows
      key={`leg-${to}`}
      leg={trip.legs.find((l) => l.fromStopId === from && l.toStopId === to)}
      past={arrives < today}
      today={today}
    />
  );
  const list: ReactNode[] = [home("start", trip.trip.startDate)];
  trip.stops.forEach((stop, i) => {
    const { arriveDate, departDate, nights } = stop;
    list.push(
      leg(trip.stops[i - 1]?.id ?? null, stop.id, arriveDate),
      <li key={stop.id} className={`${rows.row} ${rows.stop}`}>
        <span className={rows.number}>
          <span className={styles.srOnly}>Stop </span>
          {stop.number}
        </span>
        <Thumb picture={destinationOf(trip, stop.destinationId)?.picture} />
        <div className={rows.lines}>
          <div className={rows.titleLine}>
            <span className={rows.name}>
              <DestinationName trip={trip} destinationId={stop.destinationId} />
            </span>
            <span className={rows.meta}>{formatDateRange(arriveDate, departDate)}</span>
          </div>
          <Nights
            today={today}
            stop={{
              arriveDate,
              departDate,
              nights,
              stays: [{ checkInDate: arriveDate, checkOutDate: departDate, bookingStatus: "booked" }],
            }}
          />
          {stop.stays.length > 0 && (
            <div className={rows.stay}>{stop.stays.map((s) => s.name).join(", ")}</div>
          )}
        </div>
      </li>,
    );
  });
  const last = trip.stops.at(-1);
  if (last) list.push(leg(last.id, null, trip.trip.endDate));
  list.push(home("end", trip.trip.endDate));
  return (
    <ol className={`${rows.timeline} ${styles.route}`} aria-label="Route">
      {list}
    </ol>
  );
}
