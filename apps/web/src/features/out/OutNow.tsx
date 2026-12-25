import { positionOf, stopsAround } from "@travelog/domain/rules";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  FilterChip,
  IconButton,
  ListRow,
  CategoryIcon,
  PlaceName,
  Sheet,
  Tabs,
  Icon,
  Button,
  priorityText,
  VisitRow,
  separated,
  useToast,
  type IdeaCategory,
  type SheetDetent,
} from "../../components/index.ts";
import { useIdeas } from "../../data/board.ts";
import { useDayPlan, useSetStatus } from "../../data/day.ts";
import { useWaitingIds } from "../../data/offline.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { MapView, type MapMarker } from "../../map/index.ts";
import { categoryLabel, type DayContext } from "../day/context.ts";
import { planMapData } from "../day/planMap.ts";
import { usePhonePager } from "../day/PhoneDay.tsx";
import { formatDistance, formatDuration, isVisit, nowMinutes, pickNextUp, weekdayOf } from "../day/plan.ts";
import { ShowDriver, type DriverPlace } from "../day/ShowDriver.tsx";
import { useReplan } from "../day/useReplan.ts";
import { destinationOfStop } from "../nearness.ts";
import { mapFallback } from "../route/RouteMap.tsx";
import { openText } from "../OpeningHours.tsx";
import { TripFrame } from "../TripFrame.tsx";
import { aroundYou, nearby, type Spot } from "./nearby.ts";
import { StaySheet } from "../route/StayPanel.tsx";
import { PlaceCard } from "./PlaceCard.tsx";
import { QuickAdd } from "./QuickAdd.tsx";
import { useMyLocation } from "./useMyLocation.ts";
import styles from "./Out.module.css";

const YOU = "you";
const WALK_M = 2500;
/** Markers of Ideas that aren't on the day shown; Visits use their entry id. */
const ideaMarker = (id: string) => `idea:${id}`;

/**
 * Out now, the phone's map tab: what is around you. The day's Visits in order on
 * top, then everything else by distance, to change plans on the spot: one tap puts something
 * on the day, a picked place offers its other days, and Navigate hands over to the map app.
 */
export function OutNow({ ctx }: { ctx: DayContext }) {
  const { tripId, date, destination } = ctx;
  const navigate = useNavigate();
  const toast = useToast();
  const plan = useDayPlan(tripId, date).data;
  const all = useIdeas(tripId).data ?? [];
  const waiting = useWaitingIds();
  const setStatus = useSetStatus(tripId);
  const replan = useReplan(ctx, plan);
  const me = useMyLocation((message) => toast.show({ message }));
  const pager = usePhonePager(
    ctx,
    (to) =>
      void navigate({
        to: "/trips/$tripId/map",
        params: { tripId },
        search: to === ctx.today ? {} : { date: to },
      }),
  );

  const here = stopsAround(ctx.overview.stops, date).map((s) => destinationOfStop(ctx.overview, s));
  const ideas = aroundYou(all, here, me.position);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [category, setCategory] = useState<IdeaCategory | null>(null);
  const [detent, setDetent] = useState<SheetDetent>("half");
  const [picked, setPicked] = useState<"day" | "nearby" | null>(null);
  const [adding, setAdding] = useState(false);
  const [stayId, setStayId] = useState<string | null>(null);
  const [driver, setDriver] = useState<DriverPlace | null>(null);
  /** What the map was last asked to show, besides the day. */
  const [look, setLook] = useState<{ key: number; at: readonly string[] } | null>(null);

  const isToday = date === ctx.today;
  const now = { date: ctx.today, minutes: nowMinutes(ctx.timeZone) };
  const dayLabel = isToday ? "Today" : ctx.dayName(date).split(" · ")[0]!;
  const visits = plan?.items.filter(isVisit) ?? [];
  const next = plan && isToday ? pickNextUp(plan.items, now.minutes) : null;
  const nextVisit =
    next?.kind === "visit" ? next : (visits.find((v) => v.entry.status === "planned") ?? null);
  const stay = plan?.items.flatMap((i) => ("stay" in i ? [i.stay] : []))[0];

  // An empty day opens on what could fill it.
  const list = picked ?? (plan && visits.length === 0 && destination ? "nearby" : "day");

  // Distances count from you; without a position from where the day goes on.
  const origin = [
    { id: YOU, name: "you", at: me.position },
    {
      id: nextVisit?.key,
      name: nextVisit?.entry.idea?.name,
      at: positionOf(nextVisit?.entry.idea),
      destinationId: nextVisit?.entry.idea?.destinationId,
    },
    {
      id: stay && `stay:${stay.id}`,
      name: stay?.name,
      at: positionOf(stay),
      destinationId: stay?.destinationId,
    },
    { id: undefined, name: destination && `the middle of ${destination.name}`, at: positionOf(destination) },
  ].flatMap(({ name, at, ...rest }) => (name && at ? [{ ...rest, name, at }] : []))[0];

  const spots = nearby(ideas, date, origin?.at ?? null);
  const counts = new Map<IdeaCategory, number>();
  // What is done is there to look up, not to go to.
  const open = spots.filter((s) => !s.done);
  for (const { idea } of open) counts.set(idea.category, (counts.get(idea.category) ?? 0) + 1);
  const shown = category && counts.has(category) ? spots.filter((s) => s.idea.category === category) : spots;

  const selected = all.find((i) => i.id === selectedId);
  const selectedVisit = selected && visits.find((v) => v.entry.ideaId === selected.id);
  const selectedSpot = selected && spots.find((s) => s.idea.id === selected.id);
  const selectedBadge = selectedVisit ? { entryId: selectedVisit.key, date } : (selectedSpot?.visit ?? null);
  const markerOf = (ideaId: string) =>
    visits.find((v) => v.entry.ideaId === ideaId)?.key ?? ideaMarker(ideaId);

  const { markers, lines } = planMapData(plan?.items ?? [], () => ctx.stopNumber, { nextUpKey: next?.key });
  const dayMarkers = markers.map((m) => m.id);
  const others = shown.flatMap(({ idea, done }): MapMarker[] => {
    const position = positionOf(idea);
    if (!position) return [];
    const icon = ideaCategoryIcons[idea.category];
    const marker = { id: ideaMarker(idea.id), position, label: idea.name, icon };
    return [done ? { ...marker, kind: "done", when: "past", unnamed: true } : { ...marker, kind: "idea" }];
  });
  if (me.position) markers.push({ id: YOU, kind: "you", position: me.position, label: "You" });

  const lookAt = (ids: (string | undefined)[]) =>
    setLook((l) => ({ key: (l?.key ?? 0) + 1, at: ids.filter((id) => id !== undefined) }));
  const select = (ideaId: string | null, fromList = false) => {
    setSelectedId(ideaId);
    if (!ideaId) return;
    // The sheet rises over part of the map: bring the place back into what is left of it.
    if (detent === "peek") setDetent("half");
    if (fromList || detent === "peek") lookAt([markerOf(ideaId), origin?.id]);
  };
  const locate = () => {
    me.start();
    // With the nearest places, as far as they are a walk away.
    const close = shown.filter((s) => s.meters !== null && s.meters < WALK_M).slice(0, 5);
    lookAt([YOU, ...close.map((s) => ideaMarker(s.idea.id))]);
  };
  const spotRow = ({ idea, visit, done, meters }: Spot) => (
    <ListRow
      key={idea.id}
      media={<CategoryIcon category={idea.category} />}
      title={<PlaceName name={idea.name} local={ctx.localOf(idea)} />}
      meta={separated([
        meters !== null && formatDistance(meters),
        !done && !visit && priorityText[idea.priority],
        done && `done ${weekdayOf(done)} ${+done.slice(8, 10)}`,
        visit && `on ${weekdayOf(visit.date)} ${+visit.date.slice(8, 10)}`,
        !done && openText(idea.hours, date, now),
        visit && waiting.has(visit.entryId) && "waiting",
      ])}
      trailing={
        done ? (
          <Icon name="check" size={22} label="Done" className={styles.done} />
        ) : (
          <Button
            variant="text"
            icon={visit ? "event_repeat" : "add"}
            aria-label={`${visit ? "Move" : "Add"} ${idea.name} to ${dayLabel}`}
            onClick={() => replan.planFor(idea, visit, date)}
          >
            {dayLabel}
          </Button>
        )
      }
      onSelect={() => select(idea.id, true)}
      tone={done ? "muted" : "default"}
    />
  );

  const overview = (
    <div>
      <section aria-label={`Visits, ${dayLabel}`} data-under-line="" hidden={list !== "day"}>
        {visits.map((item, i) => {
          const idea = item.entry.idea!;
          const { status } = item.entry;
          return (
            <VisitRow
              key={item.key}
              time={item.arrive}
              category={idea.category}
              name={`${i + 1}. ${idea.name}`}
              local={ctx.localOf(idea)}
              meta={separated([
                formatDuration(item.entry.durationMin ?? idea.durationMin),
                status === "planned" && openText(idea.hours, date, now),
              ])}
              warning={item.hoursProblem ?? undefined}
              anchor={!!item.anchor}
              waiting={waiting.has(item.key)}
              state={status === "planned" ? (item.key === next?.key ? "nextUp" : "default") : status}
              onToggleDone={
                status === "skipped"
                  ? undefined
                  : () => setStatus(item.key, date, status === "done" ? "planned" : "done")
              }
              onSelect={() => select(idea.id, true)}
            />
          );
        })}
        {plan && visits.length === 0 && <p className={styles.muted}>Nothing planned for this day yet.</p>}
      </section>
      {list === "nearby" && (
        <section className={styles.nearby} aria-label="Nearby">
          {counts.size > 1 && (
            <fieldset className={styles.filters} aria-label="Show only">
              {[...counts]
                .sort((a, b) => b[1] - a[1])
                .map(([id, count]) => (
                  <FilterChip
                    key={id}
                    label={categoryLabel(id)}
                    count={count}
                    pressed={category === id}
                    onClick={() => setCategory(category === id ? null : id)}
                  />
                ))}
            </fieldset>
          )}
          <div>{shown.map(spotRow)}</div>
          {origin && spots.length > 0 && <p className={styles.muted}>Nearest to {origin.name} first</p>}
          {spots.length === 0 && (
            <p className={styles.muted}>
              {destination
                ? `No other Ideas around ${destination.name}. Add what you find on the way.`
                : "No Destination on this day."}
            </p>
          )}
        </section>
      )}
    </div>
  );

  const content = (
    <>
      <div className={styles.mapArea} data-detent={detent}>
        <MapView
          label={`Map of ${destination?.name ?? ctx.dayName(date)}`}
          city={destination && { tripId, destinationId: destination.id }}
          markers={[...others, ...markers]}
          lines={lines}
          selectedId={selected ? markerOf(selected.id) : null}
          onMarkerClick={(id) => {
            const visit = visits.find((v) => v.key === id);
            if (visit) select(visit.entry.ideaId);
            else if (id.startsWith("idea:")) select(id.slice("idea:".length));
            else if (id.startsWith("stay:")) setStayId(id.slice("stay:".length));
          }}
          fitTo={look?.at ?? (dayMarkers.length > 0 ? dayMarkers : undefined)}
          fitKey={`${date}:${look?.key ?? 0}`}
          groupIdeas={others.length > 40}
          fallback={mapFallback(ctx.overview, destination?.id)}
        />
      </div>
      <div className={styles.locate}>
        <IconButton
          icon={me.searching ? "location_searching" : "my_location"}
          label="Show where I am"
          pressed={!!me.position}
          tooltip={false}
          onClick={locate}
        />
      </div>
      <Sheet
        // Its own scroll position for each: the list stays where it was.
        modal={false}
        placement="bottom"
        title={selected?.name ?? "Around you"}
        tabs={
          !selected && (
            <Tabs
              label="Show"
              value={list}
              onChange={(id) => {
                setPicked(id);
                if (detent === "peek") setDetent("half");
              }}
              options={[
                {
                  value: "day",
                  label: `Day Plan · ${visits.filter((v) => v.entry.status === "planned").length}`,
                },
                { value: "nearby", label: `Nearby · ${open.length}` },
              ]}
            />
          )
        }
        actions={
          !selected &&
          destination && (
            <IconButton
              icon="add_location_alt"
              label="Add a find"
              tooltip={false}
              onClick={() => setAdding(true)}
            />
          )
        }
        onClose={selected ? () => select(null) : undefined}
        detent={detent}
        onDetentChange={setDetent}
      >
        {selected && (
          <PlaceCard
            idea={selected}
            ctx={ctx}
            item={selectedVisit}
            plannedOn={selectedBadge?.date ?? null}
            from={origin && origin.id !== selectedVisit?.key ? origin : null}
            onPlan={(to) => replan.planFor(selected, selectedBadge, to)}
            onUnplan={() => selectedBadge && replan.unplan(selected, selectedBadge)}
            onStatus={(status) => selectedVisit && setStatus(selectedVisit.key, date, status)}
            onShowDriver={() =>
              setDriver({
                name: selected.name,
                localName: selected.localName,
                lang: ctx.langOf(selected),
                address: selected.address,
              })
            }
          />
        )}
        <div hidden={!!selected}>{overview}</div>
      </Sheet>
      {adding && destination && (
        <QuickAdd
          tripId={tripId}
          destination={destination}
          here={me.position}
          near={origin?.at ?? null}
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false);
            select(id);
          }}
        />
      )}
      <StaySheet tripId={tripId} overview={ctx.overview} open={stayId} onClose={() => setStayId(null)} />
      <ShowDriver place={driver} onClose={() => setDriver(null)} />
      {pager.sheet}
    </>
  );

  return (
    <TripFrame
      tripId={tripId}
      list={content}
      phone={{
        tab: "map",
        title: `${ctx.dayName(date).split(" · ")[0]} · ${destination?.name ?? ctx.overview.trip.homeName}`,
        pager: pager.pager,
        fullBleed: true,
        content,
      }}
    />
  );
}
