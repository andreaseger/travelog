import { CITY_KM, kmBetween, type Located, positionOf, stopsAround } from "@travelog/domain/rules";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  IconButton,
  Menu,
  Sheet,
  Tabs,
  separated,
  useToast,
  type IdeaCategory,
  type SheetDetent,
} from "../../components/index.ts";
import { useIdeas, type Idea } from "../../data/board.ts";
import { useDayPlan } from "../../data/day.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { DayRow } from "../../layouts/DayRow.tsx";
import { MapView, type MapMarker } from "../../map/index.ts";
import { useIdeaPanel } from "../board/useIdeaPanel.tsx";
import { tripToday, type DayContext } from "../day/context.ts";
import { DayMissing } from "../day/DayMissing.tsx";
import { useDayTitle } from "../day/DayTitle.tsx";
import { DaySettings } from "../day/DayPane.tsx";
import { AllDaysSheet } from "../day/MoveSheet.tsx";
import { isVisit, nowMinutes, pickNextUp, shortDate, tonight, type VisitItem } from "../day/plan.ts";
import { planMapData } from "../day/planMap.ts";
import { useDayActions } from "../day/useDayActions.tsx";
import { useReplan } from "../day/useReplan.ts";
import { destinationOfStop, stopoversOn, useNearness } from "../nearness.ts";
import { mapFallback } from "../route/RouteMap.tsx";
import { StaySheet } from "../route/StayPanel.tsx";
import { daysLink, stopLink } from "../stop/links.ts";
import { SuggestIdeas } from "../suggestions/SuggestIdeas.tsx";
import { TripFrame } from "../TripFrame.tsx";
import { AddPlace } from "./AddPlace.tsx";
import { gapsOf } from "./gaps.ts";
import { aroundYou, nearby, type Point } from "./nearby.ts";
import { NearbyList } from "./NearbyList.tsx";
import { NewFind } from "./NewFind.tsx";
import { NextUpLine } from "./NextUpLine.tsx";
import { PlaceCard } from "./PlaceCard.tsx";
import { PlanList } from "./PlanList.tsx";
import { useMyLocation } from "./useMyLocation.ts";
import { useDayPicture } from "../pictures/useDayPicture.ts";
import styles from "./Days.module.css";

const YOU = "you";
const WALK_M = 2500;
/** From further away, such as from home, your distance to a place says nothing. */
const AREA_KM = 300;
/** Markers of Ideas that aren't on the day shown; Visits use their entry id. */
const ideaMarker = (id: string) => `idea:${id}`;

/** What belongs to one day and is gone on the next. */
type OnDay = {
  /** The Idea whose card is open. */
  selectedId: string | null;
  /** The Idea to look around at, instead of around the day. */
  nearId: string | null;
  category: IdeaCategory | null;
  /** What the map was last asked to show, besides the day. */
  look: { key: number; at: readonly string[] } | null;
};
const fresh: OnDay = { selectedId: null, nearId: null, category: null, look: null };

/**
 * Days, the phone's first tab: one screen for every day of the Trip. The map on top and a sheet
 * over it with the day's plan and what else is near, to follow the day and to plan it alike. Today
 * adds what is next up and where you are; a day to come shows where it has room.
 */
export function Days({ ctx }: { ctx: DayContext }) {
  const { tripId, date, destination, overview } = ctx;
  const navigate = useNavigate();
  const toast = useToast();
  const query = useDayPlan(tripId, date);
  const plan = query.data;
  const all = useIdeas(tripId).data ?? [];
  const { areas } = useNearness(tripId, overview);
  const actions = useDayActions(ctx, plan);
  const title = useDayTitle(ctx);
  const picture = useDayPicture(ctx, plan, { size: "low", rounded: true });

  // The sheet stays as it is from day to day.
  const [detent, setDetent] = useState<SheetDetent>("half");
  const [picked, setPicked] = useState<"plan" | "nearby" | null>(null);
  const [state, setState] = useState({ date, ...fresh });
  const { selectedId, nearId, category, look } = state.date === date ? state : fresh;
  const update = (patch: Partial<OnDay>) =>
    setState((s) => ({ ...(s.date === date ? s : fresh), ...patch, date }));
  const [open, setOpen] = useState<"allDays" | "times" | "add" | null>(null);
  /** What a new find is called so far; null while none is recorded. */
  const [find, setFind] = useState<string | null>(null);
  const [stayId, setStayId] = useState<string | null>(null);
  /** The Idea whose details are open, to edit it. */
  const [detailId, setDetailId] = useState<string | null>(null);

  const isToday = date === ctx.today;
  const me = useMyLocation(isToday, (message) => toast.show({ message }));
  const now = { date: ctx.today, minutes: nowMinutes(ctx.timeZone) };
  const dayWord = isToday ? "Today" : shortDate(date);
  /** On a button: "Today", "Thu 23". */
  const shortDay = isToday ? "Today" : shortDate(date).split(" ").slice(0, 2).join(" ");
  const visits = plan?.items.filter(isVisit) ?? [];
  const next = plan && isToday ? pickNextUp(plan.items, now.minutes) : null;
  const gaps = plan && date > ctx.today ? gapsOf(plan.items) : undefined;

  // An empty day opens on what could fill it; the Stay you leave and come back to is no plan.
  const isEmpty = !!plan && plan.items.every((i) => i.kind === "stay");
  const list = picked ?? (isEmpty && destination ? "nearby" : "plan");

  const here = stopsAround(overview.stops, date).map((s) => destinationOfStop(overview, s));
  const inTheArea =
    isToday &&
    !!me.position &&
    (!here.length || here.some((d) => (kmBetween(d, me.position) ?? 0) < AREA_KM));
  const you = inTheArea ? me.position : null;

  // Where distances count from: the place picked; today from you, or without a position from where the
  // day goes on; on any other day from whatever is on it.
  const point = (
    id: string | undefined,
    name: string | undefined,
    place: (Located & { destinationId?: string | null }) | null | undefined,
  ) => {
    const at = positionOf(place);
    return name && at ? [{ id, name, at, destinationId: place?.destinationId }] : [];
  };
  const markerOf = (ideaId: string) =>
    visits.find((v) => v.entry.ideaId === ideaId)?.key ?? ideaMarker(ideaId);
  const visitPoint = (v: VisitItem) => point(v.key, v.entry.idea?.name, v.entry.idea);
  const stay = plan && (tonight(plan) ?? plan.items.flatMap((i) => ("stay" in i ? [i.stay] : []))[0]);
  const nextVisit = next?.kind === "visit" ? next : visits.find((v) => v.entry.status === "planned");
  const around = nearId ? all.find((i) => i.id === nearId) : undefined;
  const points: Point[] =
    [
      around ? point(markerOf(around.id), around.name, around) : [],
      isToday
        ? [...point(YOU, "you", you), ...(nextVisit ? visitPoint(nextVisit) : [])].slice(0, 1)
        : visits.filter((v) => v.entry.status !== "skipped").flatMap(visitPoint),
      point(stay ? `stay:${stay.id}` : undefined, stay?.name, stay),
      point(undefined, destination && `the middle of ${destination.name}`, destination),
    ].find((p) => p.length) ?? [];
  const origin = points.length === 1 ? points[0] : undefined;

  // Where you spend a Travel Day on the way counts as well, however far it is from both Stops.
  const ideas = [
    ...new Set([...aroundYou(all, here, you), ...stopoversOn(overview, date, all).flatMap((s) => s.ideas)]),
  ];
  const spots = nearby(ideas, date, points).filter((s) => s.idea.id !== around?.id);
  const shown =
    list === "nearby" && category && spots.some((s) => !s.done && s.idea.category === category)
      ? spots.filter((s) => s.idea.category === category)
      : spots;

  // From a gap in the day, what is added goes into it.
  const after = visits.find((v) => v.entry.ideaId === around?.id)?.key;
  const replan = useReplan(ctx, plan, after);
  const backToPlan = () => {
    if (!around) return;
    update({ nearId: null, selectedId: null });
    setPicked("plan");
  };
  const planFor = (...args: Parameters<typeof replan.planFor>) => {
    replan.planFor(...args);
    if (args[2] === date) backToPlan();
  };
  const panel = useIdeaPanel({
    tripId,
    overview,
    ideas: all,
    areas,
    from: destination ?? null,
    day: date,
    replan,
    selectedId: detailId,
    onSelect: setDetailId,
    near: points[0]?.at ?? null,
    daysFor: () => ctx.stopDays,
  });

  const selected = all.find((i) => i.id === selectedId);
  const selectedVisit = selected && visits.find((v) => v.entry.ideaId === selected.id);
  // One found with + may be out of the day's reach, and planned elsewhere.
  const selectedSpot = selected && nearby([selected], date, points)[0];
  const selectedBadge = selectedVisit ? { entryId: selectedVisit.key, date } : (selectedSpot?.visit ?? null);

  const { markers, lines } = planMapData(plan?.items ?? [], () => ctx.stopNumber, {
    nextUpKey: next?.key,
    past: date < ctx.today,
  });
  const numbers = new Map(markers.map((m) => [m.id, m.number]));
  // The one picked and the one to look around at show wherever they are and whatever is filtered.
  const apart = new Set([selected, around].flatMap((i): Idea[] => (i ? [i] : [])));
  const extra = nearby([...apart], date, points).filter((e) => !shown.some((s) => s.idea.id === e.idea.id));
  const others = [...shown, ...extra].flatMap(({ idea, done }): MapMarker[] => {
    const position = positionOf(idea);
    if (!position) return [];
    const marker = {
      id: ideaMarker(idea.id),
      position,
      label: idea.name,
      icon: ideaCategoryIcons[idea.category],
      unnamed: !!done || list === "plan",
    };
    return [done ? { ...marker, kind: "done", when: "past" } : { ...marker, kind: "idea" }];
  });
  const dayMarkers = dayFit();
  if (isToday && me.position) markers.push({ id: YOU, kind: "you", position: me.position, label: "You" });

  /** The markers the map opens on: the day's, on a Travel Day to come those where you arrive. */
  function dayFit() {
    const ids = markers.map((m) => m.id);
    if (!ctx.day?.isTravelDay || isToday || !plan || !destination) return ids;
    const arrived = plan.items.findLastIndex((i) => ["segment", "arrival", "ride"].includes(i.kind));
    const there = plan.items
      .slice(arrived + 1)
      .map((i) => ("stay" in i ? `stay:${i.stay.id}` : i.key))
      .filter((id) => ids.includes(id));
    if (there.length) return there;
    return others.filter((m) => (kmBetween(m.position, destination) ?? Infinity) <= CITY_KM).map((m) => m.id);
  }
  const lookAt = (ids: readonly (string | undefined)[]) => ({
    look: { key: (look?.key ?? 0) + 1, at: ids.filter((id) => id !== undefined) },
  });
  const close = spots.filter((s) => s.meters !== null && s.meters < WALK_M).slice(0, 5);
  const select = (ideaId: string, fromList = false) => {
    // The card stands over the lower half: bring the place into what is left of the map.
    update({
      selectedId: ideaId,
      ...(fromList || detent !== "half" ? lookAt([markerOf(ideaId), origin?.id]) : {}),
    });
    if (detent !== "half") setDetent("half");
  };
  const lookAround = (ideaId: string) => {
    const at = all.find((i) => i.id === ideaId);
    const position = positionOf(at);
    const closest = position ? nearby(ideas, date, [{ name: "", at: position }]) : [];
    update({
      selectedId: null,
      nearId: ideaId,
      category: null,
      ...lookAt([
        markerOf(ideaId),
        ...closest
          .filter((s) => s.idea.id !== ideaId && s.meters !== null && !s.done)
          // Out of town the next few are more than a walk away.
          .filter((s, i) => i < 2 || (i < 5 && s.meters! < WALK_M))
          .map((s) => ideaMarker(s.idea.id)),
      ]),
    });
    setPicked("nearby");
    if (detent !== "half") setDetent("half");
  };
  const locate = () => {
    me.start();
    // With the nearest places, as far as they are a walk away.
    update(lookAt([YOU, ...close.map((s) => ideaMarker(s.idea.id))]));
    if (detent === "full") setDetent("half");
  };

  const go = (to: string) => void navigate(daysLink(tripId, to === tripToday(overview) ? undefined : to));
  const index = ctx.dates.indexOf(date);
  const swipe = (direction: "next" | "previous") => {
    const to = ctx.dates[index + (direction === "next" ? 1 : -1)];
    if (to) go(to);
  };

  const openCount = visits.filter((v) => v.entry.status === "planned").length;
  const atPeek = detent === "peek" && !selected && list === "plan" && next;
  const content = (
    <>
      <div
        className={styles.mapArea}
        data-detent={detent}
        data-locate={isToday || undefined}
        data-no-swipe=""
      >
        <MapView
          label={`Map of ${destination?.name ?? ctx.dayName(date)}`}
          city={destination && { tripId, destinationId: destination.id }}
          markers={[...others, ...markers]}
          lines={lines}
          selectedId={selected ? markerOf(selected.id) : null}
          onMarkerClick={(id) => {
            const visit = visits.find((v) => v.key === id);
            if (visit?.entry.ideaId) select(visit.entry.ideaId);
            else if (id.startsWith("idea:")) select(id.slice("idea:".length));
            else if (id.startsWith("stay:")) setStayId(id.slice("stay:".length));
          }}
          fitTo={look?.at ?? (dayMarkers.length > 0 ? dayMarkers : undefined)}
          fitKey={`${date}:${look?.key ?? 0}`}
          groupIdeas={others.length > 40}
          fallback={mapFallback(overview, destination?.id)}
        />
      </div>
      {isToday && (
        <div className={styles.locate}>
          <IconButton
            icon={me.searching ? "location_searching" : "my_location"}
            label="Show where I am"
            pressed={!!me.position}
            tooltip={false}
            onClick={locate}
          />
        </div>
      )}
      <Sheet
        modal={false}
        placement="bottom"
        flush
        title={selected?.name ?? dayWord}
        tabs={
          atPeek ? (
            <NextUpLine item={atPeek} onOpen={() => setDetent("half")} />
          ) : (
            !selected && (
              <Tabs
                label="Show"
                value={list}
                onChange={(id) => {
                  setPicked(id);
                  if (detent === "peek") setDetent("half");
                }}
                options={[
                  { value: "plan", label: plan ? `Plan · ${openCount}` : "Plan" },
                  { value: "nearby", label: `Nearby · ${spots.filter((s) => !s.done).length}` },
                ]}
              />
            )
          )
        }
        actions={
          !selected &&
          !atPeek &&
          ctx.day && (
            <IconButton
              icon="add"
              label={`Add a place to ${dayWord}`}
              size={24}
              tooltip={false}
              onClick={() => setOpen("add")}
            />
          )
        }
        onClose={selected ? () => update({ selectedId: null }) : undefined}
        detent={detent}
        onDetentChange={setDetent}
      >
        {selected && (
          <div key={selected.id} className={styles.scroll} data-under-line="" data-no-swipe="">
            <PlaceCard
              idea={selected}
              ctx={ctx}
              item={selectedVisit}
              plannedOn={selectedBadge?.date ?? null}
              from={
                selectedSpot?.from ??
                (origin && origin.id !== selectedVisit?.key && origin.id !== markerOf(selected.id)
                  ? origin
                  : null)
              }
              onPlan={(to) => planFor(selected, selectedBadge, to)}
              onUnplan={() => selectedBadge && replan.unplan(selected, selectedBadge)}
              onStatus={(status) => selectedVisit && actions.status(selectedVisit, status)}
              onLookAround={() => lookAround(selected.id)}
              onEdit={() => (selectedVisit ? actions.openEdit(selectedVisit) : panel.open(selected.id))}
              onShowDriver={() =>
                actions.showDriverFor({
                  name: selected.name,
                  localName: selected.localName,
                  lang: ctx.langOf(selected),
                  address: selected.address,
                })
              }
            />
          </div>
        )}
        {/* Each keeps its own scroll position; another day starts at the top. */}
        <div
          key={`plan ${date}`}
          className={styles.scroll}
          hidden={!!selected || !!atPeek || list !== "plan"}
        >
          {plan ? (
            <PlanList
              plan={plan}
              ctx={ctx}
              title={title.line}
              cover={picture.cover}
              actions={actions}
              next={next}
              large={detent === "full"}
              numbers={numbers}
              gaps={gaps}
              onSelect={(ideaId) => select(ideaId, true)}
              onSelectStay={setStayId}
              onLookAround={lookAround}
              onNearby={() => setPicked("nearby")}
            />
          ) : (
            <DayMissing ctx={ctx} query={query} />
          )}
        </div>
        <div
          key={`nearby ${date} ${nearId}`}
          className={styles.scroll}
          data-under-line=""
          hidden={!!selected || list !== "nearby"}
        >
          <NearbyList
            spots={spots}
            shown={shown}
            ctx={ctx}
            now={now}
            day={shortDay}
            category={category}
            onCategory={(next) => update({ category: next })}
            around={around}
            onAround={() => update({ nearId: null, look: null })}
            nearestTo={points.length > 1 ? "the day's Visits" : origin?.name}
            onSelect={(ideaId) => select(ideaId, true)}
            onPlan={(spot) => planFor(spot.idea, spot.visit, date)}
          />
          {destination && <SuggestIdeas tripId={tripId} destination={destination} />}
        </div>
      </Sheet>
      {open === "add" && (
        <AddPlace
          ctx={ctx}
          dayWord={dayWord}
          ideas={nearby(all, "", points).map((s) => s.idea)}
          areas={areas}
          near={points[0]?.at ?? null}
          onClose={() => setOpen(null)}
          onAddIdea={(idea, to) => {
            planFor(idea, null, to);
            setOpen(null);
          }}
          onAddNew={async (idea, to) => {
            const made = await panel.addNew(idea, to);
            if (made) {
              setOpen(null);
              if (to) backToPlan();
            }
            return made;
          }}
          onShow={(idea) => {
            setOpen(null);
            select(idea.id, true);
          }}
          onFind={(start) => {
            setOpen(null);
            setFind(start);
          }}
        />
      )}
      {find !== null && (
        <NewFind
          tripId={tripId}
          destination={destination}
          start={find}
          day={dayWord}
          here={you}
          near={points[0]?.at ?? null}
          onClose={() => setFind(null)}
          onAdded={(idea, ideaOnly) => {
            setFind(null);
            if (ideaOnly) toast.show({ message: `${idea.name} added to the Ideas` });
            else {
              replan.schedule(idea, date);
              backToPlan();
            }
            select(idea.id, true);
          }}
        />
      )}
      {plan && open === "times" && (
        <Sheet fit open title="Start and end of the day" onClose={() => setOpen(null)}>
          <DaySettings plan={plan} ctx={ctx} />
        </Sheet>
      )}
      <Sheet open={panel.content !== null} onClose={panel.close} title={panel.title} bare={!panel.editing}>
        {panel.content}
      </Sheet>
      <StaySheet tripId={tripId} overview={overview} open={stayId} onClose={() => setStayId(null)} />
      <AllDaysSheet
        ctx={ctx}
        open={open === "allDays"}
        onClose={() => setOpen(null)}
        onPick={(to) => {
          setOpen(null);
          go(to);
        }}
      />
      {actions.overlays}
    </>
  );

  return (
    <TripFrame
      tripId={tripId}
      list={content}
      phone={{
        tab: "days",
        title: <h1>{separated([dayWord, destination?.name ?? overview.trip.homeName])}</h1>,
        action: (
          <>
            <IconButton
              icon="calendar_month"
              label="All days"
              size={24}
              tooltip={false}
              onClick={() => setOpen("allDays")}
            />
            {(plan || ctx.stop) && (
              <Menu
                label="Actions for this day"
                size={24}
                items={[
                  ...(plan
                    ? [
                        {
                          ...title.item,
                          onSelect: () => {
                            // It is typed at the top of the plan.
                            update({ selectedId: null });
                            setPicked("plan");
                            if (detent === "peek") setDetent("half");
                            title.item.onSelect();
                          },
                        },
                        ...picture.item,
                        {
                          id: "times",
                          label: "Start and end of the day",
                          icon: "schedule",
                          onSelect: () => setOpen("times"),
                        },
                      ]
                    : []),
                  ...(ctx.stop && destination
                    ? [
                        {
                          id: "stop",
                          label: `All of ${destination.name}`,
                          icon: "location_city",
                          onSelect: () => void navigate(stopLink(tripId, overview, ctx.stop!.id, null)),
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </>
        ),
        pager: <DayRow days={overview.days} today={ctx.today} selected={date} onSelect={go} />,
        fullBleed: true,
        onSwipe: swipe,
        content,
      }}
    />
  );
}
