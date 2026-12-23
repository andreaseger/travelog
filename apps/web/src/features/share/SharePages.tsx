import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, useEffect, type ReactNode } from "react";
import {
  EmptyState,
  Icon,
  LabelTab,
  ListRow,
  Pictogram,
  PlaceName,
  SEPARATOR,
  Separated,
  separated,
  StopCode,
  VisitRow,
} from "../../components/index.ts";
import {
  isGone,
  sharedDayQuery,
  sharedTripQuery,
  type SharedItem,
  type SharedTrip,
} from "../../data/share.ts";
import { useScriptFonts } from "../../design/fonts.ts";
import { font, transportIcons } from "../../design/tokens.ts";
import { HopLine, RideRow, SegmentTile } from "../day/DayPlanList.tsx";
import { formatDate, formatDuration, plural } from "../route/format.ts";
import { legSummary, modeWords, rideEnds, segmentsOfRide, stopoverText } from "../route/timeline.ts";
import { SharedDayMap, SharedRouteMap } from "./ShareMap.tsx";
import styles from "./Share.module.css";

/** Share link pages stay out of search engines, like the API answers behind them. */
function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.append(meta);
    return () => meta.remove();
  }, []);
}

/**
 * The plain frame of a Share link page: the mark, the Trip name and that it is read-only. The map
 * sits beside the list, or above it on the phone.
 */
function ShareShell({ title, map, children }: { title: string; map?: ReactNode; children: ReactNode }) {
  useNoIndex();
  useEffect(() => {
    document.title = title ? `${title} · Travelog` : "Travelog";
  }, [title]);
  return (
    <div className={styles.shareShell}>
      <header className={styles.shareBar}>
        <img src="/favicon.svg" width={30} height={30} alt="Travelog" />
        <span className={styles.shareTitle}>{title}</span>
        <LabelTab>Shared · read-only</LabelTab>
      </header>
      <main className={styles.shareBody}>
        <div className={styles.content}>{children}</div>
        {map}
      </main>
    </div>
  );
}

function Unavailable({ error }: { error: Error }) {
  return (
    <ShareShell title="">
      {isGone(error) ? (
        <EmptyState icon="link_off" title="This Trip is no longer shared">
          The Share link was revoked, or the address isn't complete. Ask the person who sent it for a new
          link.
        </EmptyState>
      ) : (
        <EmptyState icon="cloud_off" title="The Trip didn't load">
          Check the connection and reload the page. ({error.message})
        </EmptyState>
      )}
    </ShareShell>
  );
}

function useTripFonts(trip: SharedTrip | undefined) {
  useScriptFonts(
    (trip?.destinations ?? []).flatMap((d) =>
      d.lang && d.lang in font.localScript ? [d.lang as keyof typeof font.localScript] : [],
    ),
  );
}

const destinationOf = (trip: SharedTrip, id: string) => trip.destinations.find((d) => d.id === id);
const stopOf = (trip: SharedTrip, id: string | null | undefined) => trip.stops.find((s) => s.id === id);

function DestinationName({ trip, destinationId }: { trip: SharedTrip; destinationId: string }) {
  const d = destinationOf(trip, destinationId);
  return (
    <PlaceName
      name={d?.name ?? "?"}
      local={d?.localName ? { text: d.localName, lang: d.lang ?? "und" } : undefined}
    />
  );
}

const stopName = (trip: SharedTrip, stopId: string | null) =>
  stopId === null
    ? trip.trip.homeName
    : (destinationOf(trip, stopOf(trip, stopId)?.destinationId ?? "")?.name ?? "?");

type SharedLeg = SharedTrip["legs"][number];
type Travel = Pick<SharedLeg, "modes" | "modesTentative"> & {
  title: string | null;
  segments: NonNullable<SharedLeg["selected"]>["segments"];
};

/** A Leg: one line, or one for each of its rides with its Stopovers between them. */
function LegRows({
  trip,
  leg,
  from,
  to,
}: {
  trip: SharedTrip;
  leg: SharedLeg | undefined;
  from: string | null;
  to: string | null;
}) {
  const ends = [stopName(trip, from), stopName(trip, to)] as const;
  if (!leg?.stopovers.length) {
    const travel = leg && {
      ...leg,
      title: leg.selected?.title ?? null,
      segments: leg.selected?.segments ?? [],
    };
    return (
      <li>
        <TravelRow route={ends.join(" → ")} travel={travel} />
      </li>
    );
  }
  return leg.rides.map((ride, i) => {
    const stopover = leg.stopovers[i];
    return (
      <Fragment key={ride.from ?? "start"}>
        <li>
          <TravelRow
            route={rideEnds(leg, ride, ends).join(" → ")}
            travel={{ ...ride, segments: segmentsOfRide(leg, ride) }}
          />
        </li>
        {stopover && (
          <li>
            <ListRow
              leading={<span className={styles.stopover} aria-hidden="true" />}
              title={stopover.name}
              meta={
                <Separated
                  parts={[
                    "Stopover",
                    <span key="date" className={styles.mono}>
                      {formatDate(stopover.date)}
                    </span>,
                    ...stopoverText(stopover.visits),
                  ]}
                />
              }
            />
          </li>
        )}
      </Fragment>
    );
  });
}

/** Getting from one place to the next in one line: the modes, the title or Segments, times and duration. */
function TravelRow({ route, travel }: { route: string; travel: Travel | undefined }) {
  const segments = travel?.segments ?? [];
  const summary = legSummary(segments);
  const modes = travel?.modes ?? [];
  const mode = modes[0];
  if (!summary)
    return (
      <ListRow
        leading={
          mode ? (
            <Icon name={transportIcons[mode]} size={20} label={mode} />
          ) : (
            <Icon name="more_vert" size={20} />
          )
        }
        title={<span className={styles.muted}>{route}</span>}
        meta={
          modes.length === 0
            ? "Travel not decided yet"
            : travel?.modesTentative
              ? `Ideally ${modeWords(modes)}, not decided yet`
              : `By ${modeWords(modes, "and")}, not booked yet`
        }
      />
    );
  const names = segments.map((s) => [s.carrier, s.number].filter(Boolean).join(" ")).filter(Boolean);
  return (
    <ListRow
      leading={<Icon name={transportIcons[mode ?? "train"]} size={20} label={mode} />}
      title={travel?.title || route}
      meta={
        <Separated
          parts={[
            <span key="when" className={styles.mono}>
              {formatDate(summary.departDate)}
              {SEPARATOR}
              {summary.times}
            </span>,
            formatDuration(summary.minutes),
            names.join(", "),
          ]}
        />
      }
    />
  );
}

/** Home, each Stop with its dates and Stay, and the Leg between each pair, with its Stopovers. */
function RouteList({ trip }: { trip: SharedTrip }) {
  const rows: ReactNode[] = [];
  const legBetween = (from: string | null, to: string | null) =>
    trip.legs.find((l) => l.fromStopId === from && l.toStopId === to);
  let previous: string | null = null;
  rows.push(
    <li key="home-start">
      <ListRow
        leading={<Icon name="home" filled size={20} />}
        title={`Home · ${trip.trip.homeName}`}
        meta={<span className={styles.mono}>{formatDate(trip.trip.startDate)}</span>}
      />
    </li>,
  );
  for (const stop of trip.stops) {
    rows.push(
      <LegRows
        key={`leg-${stop.id}`}
        trip={trip}
        leg={legBetween(previous, stop.id)}
        from={previous}
        to={stop.id}
      />,
    );
    const stays = stop.stays.map((s) => s.name).join(", ");
    rows.push(
      <li key={stop.id}>
        <ListRow
          leading={<StopCode stop={stop.number} />}
          title={<DestinationName trip={trip} destinationId={stop.destinationId} />}
          meta={
            <Separated
              parts={[
                <span key="dates" className={styles.mono}>
                  {formatDate(stop.arriveDate)} – {formatDate(stop.departDate)}
                </span>,
                plural(stop.nights, "night"),
                stays,
              ]}
            />
          }
        />
      </li>,
    );
    previous = stop.id;
  }
  if (trip.stops.length > 0)
    rows.push(
      <LegRows key="leg-home" trip={trip} leg={legBetween(previous, null)} from={previous} to={null} />,
    );
  rows.push(
    <li key="home-end">
      <ListRow
        leading={<Icon name="home" filled size={20} />}
        title={`Home · ${trip.trip.homeName}`}
        meta={<span className={styles.mono}>{formatDate(trip.trip.endDate)}</span>}
      />
    </li>,
  );
  return (
    <ol className={styles.list} aria-label="Route">
      {rows}
    </ol>
  );
}

const dayStops = (trip: SharedTrip, stopIds: readonly string[]) =>
  stopIds.map((id) => stopName(trip, id)).join(" → ");

/** "Day trip · Nara" */
const outingsText = (trip: SharedTrip, date: string) =>
  trip.days.find((d) => d.date === date)?.outings.join(SEPARATOR);

/** The read-only Route overview and the list of days behind a Share link. */
export function SharedTripPage({ token }: { token: string }) {
  const query = useQuery(sharedTripQuery(token));
  const trip = query.data;
  useTripFonts(trip);
  if (query.error) return <Unavailable error={query.error} />;
  if (!trip)
    return (
      <ShareShell title="">
        <p className={styles.muted}>Loading the Trip…</p>
      </ShareShell>
    );
  return (
    <ShareShell title={trip.trip.name} map={<SharedRouteMap trip={trip} />}>
      <section className={styles.section} aria-labelledby="share-route">
        <div className={styles.head}>
          <h1 className={styles.h1}>{trip.trip.name}</h1>
          <p className={styles.muted}>
            <Separated
              parts={[
                <span key="dates" className={styles.mono}>
                  {formatDate(trip.trip.startDate)} – {formatDate(trip.trip.endDate)}
                </span>,
                plural(trip.days.length, "day"),
                plural(trip.stops.length, "Stop"),
              ]}
            />
          </p>
        </div>
        <LabelTab as="h2">
          <span id="share-route">Route</span>
        </LabelTab>
        <RouteList trip={trip} />
      </section>
      <section className={styles.section} aria-labelledby="share-days">
        <LabelTab as="h2">
          <span id="share-days">Day Plans</span>
        </LabelTab>
        <ol className={styles.list} aria-label="Days">
          {trip.days.map((day) => (
            <li key={day.date}>
              <ListRow
                leading={<span className={styles.mono}>{day.dayNumber ? `Day ${day.dayNumber}` : ""}</span>}
                title={
                  <Link
                    to="/share/$token/days/$date"
                    params={{ token, date: day.date }}
                    className={styles.dayLink}
                  >
                    {formatDate(day.date)}
                  </Link>
                }
                meta={separated([
                  day.isHome ? "Home" : dayStops(trip, day.stopIds),
                  day.isTravelDay && "Travel Day",
                  outingsText(trip, day.date),
                ])}
                trailing={<Icon name="chevron_right" size={20} />}
              />
            </li>
          ))}
        </ol>
      </section>
    </ShareShell>
  );
}

type SharedDayData = NonNullable<ReturnType<typeof useSharedDay>["data"]>;
const useSharedDay = (token: string, date: string) => useQuery(sharedDayQuery(token, date));

/** One entry of a shared Day Plan as a row; nothing in it can be changed. */
function ItemRow({ item, stop, lang }: { item: SharedItem; stop: number | undefined; lang: string }) {
  if ("stay" in item) {
    const title =
      item.key === "stay:start"
        ? `Leave ${item.stay.name}`
        : item.key === "stay:end"
          ? `Back at ${item.stay.name}`
          : item.kind === "checkOut"
            ? `Check out · ${item.stay.name}`
            : `Check in · ${item.stay.name}`;
    const time = item.key === "stay:start" ? item.leave : item.arrive;
    return (
      <ListRow
        leading={<span className={styles.mono}>{time}</span>}
        media={<Pictogram category="stay" stop={stop} />}
        title={title}
      />
    );
  }
  if ("segment" in item) {
    const s = item.segment;
    const service = [s.carrier, s.number].filter(Boolean).join(" ");
    return (
      <ListRow
        leading={<span className={styles.mono}>{item.kind === "arrival" ? s.arriveTime : s.departTime}</span>}
        media={<SegmentTile mode={s.mode} />}
        title={item.kind === "arrival" ? `Arrive · ${s.toName}` : service || `${s.fromName} → ${s.toName}`}
        meta={
          <span className={styles.mono}>
            {s.fromCode ?? s.fromName} {s.departTime} → {s.toCode ?? s.toName} {s.arriveTime}
          </span>
        }
      />
    );
  }
  if ("ride" in item) return <RideRow ride={item.ride} time={item.arrive} />;
  const { entry } = item;
  if (!entry.idea)
    return (
      <ListRow
        leading={<span className={styles.mono}>{item.arrive}</span>}
        media={<Icon name="sticky_note_2" size={24} />}
        title={entry.note || "Note"}
      />
    );
  const minutes = entry.durationMin ?? entry.idea.durationMin;
  return (
    <VisitRow
      time={item.arrive}
      stop={stop ?? 0}
      category={entry.idea.category}
      name={entry.idea.name}
      local={entry.idea.localName ? { text: entry.idea.localName, lang } : undefined}
      anchor={!!item.anchor}
      state={entry.status === "done" ? "done" : entry.status === "skipped" ? "skipped" : "default"}
      meta={minutes ? `About ${formatDuration(minutes)}` : undefined}
    />
  );
}

/** The Stop each item of a day belongs to: on a Travel Day, what follows the last ride or the check-in belongs to the Stop arrived at. */
function stopsOfItems(trip: SharedTrip, plan: SharedDayData) {
  const first = stopOf(trip, plan.stopIds[0]);
  const last = stopOf(trip, plan.stopIds.at(-1));
  const checkIn = plan.items.findIndex((i) => i.kind === "checkIn");
  const before = checkIn < 0 ? plan.items : plan.items.slice(0, checkIn);
  const ride = before.findLastIndex((i) => i.kind === "segment" || i.kind === "ride");
  const arrival = ride < 0 ? checkIn : ride;
  return (index: number) => (arrival >= 0 && index >= arrival ? last : first);
}

function DayPlanRows({ trip, plan }: { trip: SharedTrip; plan: SharedDayData }) {
  const stopAt = stopsOfItems(trip, plan);
  return (
    <ol className={styles.list} aria-label="Day Plan">
      {plan.items.map((item, index) => {
        const current = stopAt(index);
        const lang = destinationOf(trip, current?.destinationId ?? "")?.lang ?? "und";
        return (
          <li key={item.key}>
            {item.hop && <HopLine hop={item.hop} />}
            <ItemRow item={item} stop={current?.number} lang={lang} />
          </li>
        );
      })}
    </ol>
  );
}

/** One Day Plan behind a Share link, as a list, with the previous and next day. */
export function SharedDayPage({ token, date }: { token: string; date: string }) {
  const tripQuery = useQuery(sharedTripQuery(token));
  const dayQuery = useSharedDay(token, date);
  const trip = tripQuery.data;
  useTripFonts(trip);
  const error = tripQuery.error ?? dayQuery.error;
  if (error) return <Unavailable error={error} />;
  if (!trip || !dayQuery.data)
    return (
      <ShareShell title={trip?.trip.name ?? ""}>
        <p className={styles.muted}>Loading the day…</p>
      </ShareShell>
    );
  const plan = dayQuery.data;
  const index = trip.days.findIndex((d) => d.date === date);
  const previous = trip.days[index - 1];
  const next = trip.days[index + 1];
  const visits = plan.items.filter((i) => i.kind === "visit").length;
  const stopAt = stopsOfItems(trip, plan);
  return (
    <ShareShell
      title={trip.trip.name}
      map={
        <SharedDayMap
          plan={plan}
          label={`Map of ${plan.dayNumber ? `Day ${plan.dayNumber}, ` : ""}${formatDate(plan.date)}`}
          stopAt={(index) => stopAt(index)?.number}
        />
      }
    >
      <section className={`${styles.section} ${styles.dayPage}`} aria-labelledby="share-day">
        <Link to="/share/$token" params={{ token }} className={styles.backLink}>
          <Icon name="arrow_back" size={20} />
          Route and all days
        </Link>
        <div className={styles.head}>
          <h1 id="share-day" className={styles.h1}>
            {plan.dayNumber ? `Day ${plan.dayNumber} · ` : ""}
            {formatDate(plan.date)}
          </h1>
          <p className={styles.muted}>
            {separated([
              plan.isHome ? "Home" : dayStops(trip, plan.stopIds),
              plan.isTravelDay && "Travel Day",
              outingsText(trip, plan.date),
              visits > 0 && plural(visits, "Visit"),
            ])}
          </p>
        </div>
        {plan.items.length ? (
          <DayPlanRows trip={trip} plan={plan} />
        ) : (
          <p className={styles.muted}>Nothing planned for this day yet.</p>
        )}
        <nav className={styles.pager} aria-label="Other days">
          {previous ? (
            <Link
              to="/share/$token/days/$date"
              params={{ token, date: previous.date }}
              className={styles.backLink}
            >
              <Icon name="chevron_left" size={20} />
              {formatDate(previous.date)}
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link
              to="/share/$token/days/$date"
              params={{ token, date: next.date }}
              className={styles.backLink}
            >
              {formatDate(next.date)}
              <Icon name="chevron_right" size={20} />
            </Link>
          )}
        </nav>
      </section>
    </ShareShell>
  );
}
