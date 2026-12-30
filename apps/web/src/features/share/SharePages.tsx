import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import {
  EmptyState,
  Icon,
  SectionTitle,
  Kicker,
  ListRow,
  CategoryIcon,
  SEPARATOR,
  Separated,
  separated,
  Logo,
  VisitRow,
} from "../../components/index.ts";
import {
  isGone,
  sharedDayQuery,
  sharedTripQuery,
  type SharedItem,
  type SharedTrip,
} from "../../data/share.ts";
import { HopLine, RideRow, SegmentIcon } from "../day/DayPlanList.tsx";
import { Cover, Thumb } from "../pictures/Picture.tsx";
import { formatDate, formatDuration, plural } from "../route/format.ts";
import { destinationOf, SharedRoute, stopName, stopOf, useTripFonts } from "./SharedRoute.tsx";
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
        <Logo size={30} label="Travelog" />
        <span className={styles.shareTitle}>{title}</span>
        <Kicker>Shared · read-only</Kicker>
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
        <EmptyState title="This Trip is no longer shared">
          The Share link was revoked, or the address isn't complete. Ask the person who sent it for a new
          link.
        </EmptyState>
      ) : (
        <EmptyState title="The Trip didn't load">
          Check the connection and reload the page. ({error.message})
        </EmptyState>
      )}
    </ShareShell>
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
        {trip.trip.picture && <Cover picture={trip.trip.picture} rounded />}
        <div>
          <h1>{trip.trip.name}</h1>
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
        <SectionTitle as="h2">
          <span id="share-route">Route</span>
        </SectionTitle>
        <SharedRoute trip={trip} />
      </section>
      <section className={styles.section} aria-labelledby="share-days">
        <SectionTitle as="h2">
          <span id="share-days">Day Plans</span>
        </SectionTitle>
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
                    {separated([formatDate(day.date), day.title])}
                  </Link>
                }
                meta={separated([
                  day.isHome ? "Home" : dayStops(trip, day.stopIds),
                  day.isTravelDay && "Travel Day",
                  outingsText(trip, day.date),
                ])}
                trailing={
                  <>
                    <Thumb picture={day.picture} size="small" />
                    <Icon name="chevron_right" size={20} />
                  </>
                }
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
function ItemRow({ item, lang }: { item: SharedItem; lang: string }) {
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
        media={<CategoryIcon category="stay" />}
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
        media={<SegmentIcon mode={s.mode} />}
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
            <ItemRow item={item} lang={lang} />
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
  const picture = trip.days[index]?.picture;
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
      <section className={styles.section} aria-labelledby="share-day">
        <Link to="/share/$token" params={{ token }} className={styles.backLink}>
          <Icon name="arrow_back" size={20} />
          Route and all days
        </Link>
        {picture && <Cover picture={picture} rounded />}
        <div>
          <h1 id="share-day">
            {plan.dayNumber ? `Day ${plan.dayNumber} · ` : ""}
            {formatDate(plan.date)}
          </h1>
          {plan.title && <p className={styles.dayTitle}>{plan.title}</p>}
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
