import { kmBetween, positionOf } from "@travelog/domain/rules";
import { Link, useNavigate, type LinkProps } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  CategoryIcon,
  EmptyState,
  Icon,
  Button,
  IconButton,
  Loading,
  PlaceName,
  SectionTitle,
  Separated,
  separated,
  Sheet,
} from "../../components/index.ts";
import { useDestination, type Idea } from "../../data/board.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { useDayPlan } from "../../data/day.ts";
import { useWaitingIds } from "../../data/offline.ts";
import { useRouteMutations } from "../../data/route.ts";
import { useSetStopSettings } from "../../data/settings.ts";
import type { Overview } from "../../data/trip.ts";
import { useEscape } from "../../lib/useEscape.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { MapView } from "../../map/index.ts";
import { dayOfMonth } from "../board/AddToDay.tsx";
import { DeleteDestination, DestinationNotes, DestinationTodos } from "../board/BoardSections.tsx";
import { IdeaFold } from "../board/IdeaFold.tsx";
import { FilterHead, IdeaRows } from "../board/IdeaList.tsx";
import {
  activeFilters,
  byPriority,
  filterIdeas,
  noFilter,
  shortDate,
  type IdeaFilter,
} from "../board/logic.ts";
import { useIdeaPanel } from "../board/useIdeaPanel.tsx";
import { dayContext, type DayContext } from "../day/context.ts";
import { DayPane } from "../day/DayPane.tsx";
import { isEntry, nowMinutes, pickNextUp } from "../day/plan.ts";
import { useDayActions } from "../day/useDayActions.tsx";
import { useReplan } from "../day/useReplan.ts";
import { VisitDetail } from "../day/VisitDetail.tsx";
import { destinationLocalName } from "../localName.ts";
import {
  destinationOfStop,
  kmText,
  outingKind,
  outingWords,
  stopIdeas,
  stopoversOn,
  useNearness,
  whereIs,
} from "../nearness.ts";
import { formatDateRange, plural } from "../route/format.ts";
import { mapFallback } from "../route/RouteMap.tsx";
import { Thumb } from "../pictures/Picture.tsx";
import { useDestinationPicture } from "../pictures/useDestinationPicture.ts";
import { StopSettings } from "../settings/StopSettings.tsx";
import { StayPanel, stayTitle, stopOfStay, type OpenStay } from "../route/StayPanel.tsx";
import { StopStays } from "../route/StopStays.tsx";
import { TripFrame } from "../TripFrame.tsx";
import { tripClock } from "../tripClock.ts";
import { AddPlaceField } from "./AddPlaceField.tsx";
import { stopLink } from "./links.ts";
import { groupIdeas, openAreas, visitsOn, whichStop } from "./logic.ts";
import { ideaMarker, stopMapData } from "./mapData.ts";
import { ReachControl } from "./ReachControl.tsx";
import { SuggestIdeas } from "../suggestions/SuggestIdeas.tsx";
import { ScopeRow } from "./ScopeRow.tsx";
import board from "../board/Board.module.css";
import styles from "./Stop.module.css";

type Stop = Overview["stops"][number];
type Group = ReturnType<typeof stopIdeas>["near"][number];

/**
 * The Stop view, one level below the Route: everything about one Stop, on `day` (its Day Plan and
 * the Ideas to fill it with) or all of it (the Ideas, each day in short, Stays, notes, To-dos). Its
 * Ideas are the Trip's that are in the city, near it, or on the way to the next Stop. On the phone it is
 * always all of it: its days open in Days.
 */
export function StopPage({
  tripId,
  overview,
  stop,
  day,
  idea,
  stay: stayInAddress,
}: {
  tripId: string;
  overview: Overview;
  stop: Stop;
  /** The day shown; undefined is All. */
  day?: string;
  /** The Idea to open with. */
  idea?: string;
  /** The Stay whose details are open, or "new" for the form that adds one. */
  stay?: OpenStay;
}) {
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const online = useIsOnline();
  const waiting = useWaitingIds();
  const today = tripClock(overview).date;
  const destination = destinationOfStop(overview, stop);

  const days = overview.days.filter((d) => d.date >= stop.arriveDate && d.date <= stop.departDate);
  const dates = new Set(days.map((d) => d.date));

  const mutations = useRouteMutations(tripId);
  const detailQuery = useDestination(tripId, destination.id);
  const { query: ideasQuery, ideas, areas, outings } = useNearness(tripId, overview);
  const setOwn = useSetStopSettings(tripId);
  const picture = useDestinationPicture(tripId, destination);

  // On All there is no Day Plan: the context then only serves names and languages.
  const ctx = dayContext(tripId, day ?? days[0]?.date ?? overview.trip.startDate, overview, stop.id);
  const planQuery = useDayPlan(tripId, ctx.date, !!day);
  const plan = day ? planQuery.data : undefined;
  const actions = useDayActions(ctx, plan);
  const replan = useReplan(ctx, plan);

  const [filter, setFilter] = useState<IdeaFilter>(noFilter);
  const [selectedId, setSelectedId] = useState<string | null>(idea ?? null);
  const [visitState, setVisit] = useState<{ key: string; date: string; hop?: boolean } | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mapShown, setMapShown] = useState(false);
  /** The reach being tried out, drawn on the map; null while its control is closed. */
  const [reachDraft, setReachDraft] = useState<number | null>(null);

  // One that was deleted has nothing to show.
  const stay = stayInAddress === "new" || stopOfStay(overview, stayInAddress) ? stayInAddress : undefined;
  /** The Stop on a day or on All, with this Stay open. It stays open from day to day. */
  const scopeLink = (to: string | undefined, open = stay) => {
    const link = stopLink(tripId, overview, stop.id, to ?? null);
    return open ? { ...link, search: { ...link.search, stay: open } } : link;
  };
  const showStay = (open: OpenStay | undefined) =>
    void navigate({ ...scopeLink(day, open), search: { day, stay: open }, replace: true });
  const closeStay = () => stay && showStay(undefined);

  const position = positionOf(destination);
  const addIdea = (idea: Idea, date: string) => replan.planFor(idea, null, date);
  const panel = useIdeaPanel({
    tripId,
    overview,
    ideas,
    areas,
    from: destination,
    day,
    replan,
    selectedId,
    onSelect: (id) => {
      if (id) closeStay();
      setSelectedId(id);
    },
    near: position,
    daysFor: () => days,
    mainFor: (idea) => {
      if (!day || idea.visits.some((v) => v.date === day)) return undefined;
      const here = idea.visits.filter((v) => dates.has(v.date) && v.status === "planned");
      const from = here.length === 1 ? here[0]! : null;
      return {
        label: `${from ? "Move" : "Add"} to ${dayOfMonth(day)}`,
        icon: from ? "event" : "add",
        onClick: () => replan.planFor(idea, from, day),
      };
    },
  });

  // A Visit's details belong to its day; an Idea's stay open while you look at other days.
  const planItems = plan?.items.filter(isEntry) ?? [];
  const visit =
    visitState && visitState.date === day && !panel.content && !stay
      ? planItems.find((i) => i.key === visitState.key)
      : undefined;
  const nextUp = plan && day === today ? pickNextUp(plan.items, nowMinutes(ctx.timeZone)) : null;
  const close = () => {
    setVisit(null);
    panel.close();
    closeStay();
  };
  const openStay = (id: OpenStay) => {
    if (id === stay && !panel.content) return close();
    setVisit(null);
    panel.close();
    showStay(id);
  };
  const openVisit = (key: string, date: string, hop?: boolean) => {
    panel.close();
    closeStay();
    setVisit({ key, date, hop });
  };
  const goScope = (to: string | undefined) => void navigate(scopeLink(to));

  // What the list shows: the Ideas in the city, near it and on the way to the next Stop.
  const around = stopIdeas(overview, stop, ideas, areas);
  const near = around.near.flatMap((g) => g.ideas);
  const passing = around.onTheWay.flatMap((g) => g.ideas);
  const next = overview.stops[stop.number];
  // On a Travel Day you are in two cities: what the other one has is offered as well.
  const otherStop =
    day && overview.days.find((d) => d.date === day)?.isTravelDay
      ? overview.stops.find(
          (s) =>
            s.id !== stop.id &&
            s.destinationId !== destination.id &&
            s.arriveDate <= day &&
            day <= s.departDate,
        )
      : undefined;
  const other = otherStop && destinationOfStop(overview, otherStop);
  // Where you spend the day on the way comes first, however far it is.
  const via = day ? stopoversOn(overview, day, ideas) : [];
  const atStopover = new Set(via.flatMap((v) => v.ideas.map((i) => i.id)));
  const shownHere = new Set([...around.city, ...near, ...passing].map((i) => i.id));
  const otherAround = otherStop && stopIdeas(overview, otherStop, ideas, areas);
  const otherGroups: Group[] =
    other && otherAround
      ? [
          {
            area: {
              key: other.id,
              name: other.name,
              lat: other.lat,
              lng: other.lng,
              destinationId: other.id,
            },
            km: kmBetween(destination, other) ?? 0,
            ideas: otherAround.city,
          },
          ...otherAround.near,
        ].map((g) => ({ ...g, ideas: g.ideas.filter((i) => !shownHere.has(i.id)) }))
      : [];
  const onDays = ideas.filter((i) => i.visits.some((v) => dates.has(v.date)));
  const visible = [
    ...new Set([
      ...via.flatMap((v) => v.ideas),
      ...around.city,
      ...near,
      ...passing,
      ...otherGroups.flatMap((g) => g.ideas),
      ...onDays,
    ]),
  ];
  const seen = new Set(visible);
  // Search goes from the city outwards, and then through the rest of the Trip.
  const searched = [...visible, ...ideas.filter((i) => !seen.has(i))];

  const named = overview.stops.map((s) => ({ ...s, name: destinationOfStop(overview, s).name }));
  const { open: openOwn } = groupIdeas(around.city, dates, destination.id, named);
  const { elsewhere } = groupIdeas([...around.city, ...near, ...passing], dates, destination.id, named);
  const unplanned = (groups: readonly Group[]) =>
    groups
      .map((g) => ({ ...g, ideas: g.ideas.filter((i) => !i.visits.length && !atStopover.has(i.id)) }))
      .filter((g) => g.ideas.length > 0);
  const nearGroups = unplanned(around.near);
  const wayGroups = unplanned(around.onTheWay);
  const thereGroups = unplanned(otherGroups);
  const shown = (list: readonly Idea[]) => byPriority(filterIdeas(list, filter));
  const stopAtArea = (key: string) => overview.stops.find((s) => s.destinationId === key);
  const openByItself = openAreas(nearGroups, (key) => !!stopAtArea(key));

  const rowProps = {
    localOf: ctx.localOf,
    day,
    days,
    selectedId: panel.editing ? null : selectedId,
    hoveredId: hovered,
    onSelect: (id: string) => (selectedId === id && !panel.editing ? close() : panel.open(id)),
    onHover: setHovered,
    onAdd: addIdea,
  };

  const areaFolds = (groups: readonly Group[], from: string, isOpen: (key: string) => boolean) =>
    groups.flatMap(({ area, km, ideas }) => {
      const list = shown(ideas);
      if (!list.length) return [];
      return (
        <IdeaFold
          key={area.key}
          title={area.name}
          stop={stopAtArea(area.key)?.number}
          meta={km > 0 && `${kmText(km)} from ${from}`}
          ideas={list}
          defaultOpen={isOpen(area.key)}
        >
          <IdeaRows label={`Ideas in ${area.name}`} ideas={list} {...rowProps} />
        </IdeaFold>
      );
    });
  const reach = position && (
    <ReachControl
      name={destination.name}
      reachKm={destination.reachKm}
      levels={{ ...overview.settings, stop: destination.own }}
      draft={reachDraft}
      onDraft={setReachDraft}
      onSave={(reachKm) => setOwn.mutate({ id: destination.id, own: { reachKm } })}
    />
  );
  const nearRows = areaFolds(nearGroups, destination.name, (key) => openByItself.has(key));

  const search = (
    <AddPlaceField
      localOf={ctx.localOf}
      label={day ? `Find a place for ${dayOfMonth(day)}` : `Find or add a place in ${destination.name}`}
      ideas={searched}
      where={(idea) => whereIs(idea, areas, destination)}
      days={days}
      day={day}
      near={position}
      onAddIdea={addIdea}
      onAddNew={panel.addNew}
      onShow={(idea) => panel.open(idea.id)}
      onForm={(start) => {
        closeStay();
        panel.openNew(start);
      }}
    />
  );
  const dayTrips = days.flatMap((d) =>
    (outings.get(d.date) ?? []).map((outing) => ({ outing, date: d.date })),
  );
  const list = (
    <div className={styles.pane}>
      {day ? (
        <DayPane
          ctx={ctx}
          query={planQuery}
          actions={actions}
          search={search}
          nextUpKey={nextUp?.key}
          selectedId={visit?.key ?? null}
          selectedStayId={stay}
          onSelectStay={openStay}
          onSelect={(key, hop) => (visit?.key === key && !hop ? close() : openVisit(key, day, hop))}
          onDragChange={setDragging}
          onDropIdea={(id) => {
            const idea = ideas.find((i) => i.id === id);
            if (idea) addIdea(idea, day);
          }}
        />
      ) : (
        <>
          <div className={styles.cover}>{picture.cover}</div>
          <header className={styles.head}>
            {!isPhone && (
              <div className={styles.titleLine}>
                <h1 className={styles.title}>
                  <span className={styles.number}>{stop.number}</span>{" "}
                  <PlaceName name={destination.name} local={destinationLocalName(overview, destination)} />
                </h1>
                {picture.find}
              </div>
            )}
            <p className={styles.headMeta}>
              <Separated
                parts={[
                  formatDateRange(stop.arriveDate, stop.departDate),
                  plural(stop.nights, "night"),
                  whichStop(overview.stops, stop),
                  stop.stays.length === 0 && "No Stay yet",
                  ...dayTrips.map(({ outing, date }) => (
                    <span key={date + outing.area.key}>
                      {outingKind(outing.kind)}{" "}
                      <Link {...scopeLink(date)} aria-label={outingWords(outing)}>
                        {outing.area.name}
                      </Link>
                    </span>
                  )),
                ]}
              />
            </p>
            <div className={styles.search}>{search}</div>
            <div className={styles.more}>
              <SuggestIdeas tripId={tripId} destination={destination} />
              {/* The phone names the Stop in its bar, so there is no heading to put the icon beside. */}
              {isPhone && picture.find && (
                <Button variant="text" icon="image" onClick={picture.open!}>
                  Find a picture
                </Button>
              )}
            </div>
          </header>
        </>
      )}
      {via.map(({ stopover, ideas }) => {
        const open = ideas.filter((i) => !i.visits.length);
        return (
          <section
            key={stopover.key}
            className={styles.section}
            aria-label={`Ideas at the Stopover ${stopover.name}`}
          >
            <div className={styles.sectionHead}>
              <SectionTitle as="h2">Stopover in {stopover.name}</SectionTitle>
            </div>
            {open.length ? (
              <IdeaRows label={`Ideas in ${stopover.name}`} ideas={shown(open)} {...rowProps} />
            ) : (
              <p className={styles.empty}>
                {ideas.length
                  ? `Every Idea in ${stopover.name} has a day.`
                  : `No Ideas in ${stopover.name} yet. Search for a place above.`}
              </p>
            )}
          </section>
        );
      })}
      <IdeasInCity
        name={destination.name}
        ideas={openOwn}
        filterable={openOwn.length ? visible.filter((i) => !day || !i.visits.length) : []}
        filter={filter}
        onFilter={setFilter}
        empty={
          ideasQuery.isSuccess
            ? around.city.length
              ? `Every Idea in ${destination.name} has a day.`
              : "No Ideas here yet. Collect what you might do, long before choosing days."
            : ideasQuery.isError || !online
              ? "The Ideas weren't saved for offline use. They load when you're back online."
              : null
        }
        suggest={day && <SuggestIdeas tripId={tripId} destination={destination} />}
      >
        <IdeaRows label={`Ideas in ${destination.name}`} ideas={shown(openOwn)} {...rowProps} />
      </IdeasInCity>
      {reach && ideasQuery.isSuccess && (
        <section className={styles.section} aria-label={`Near ${destination.name}`}>
          <div className={styles.sectionHead}>
            <SectionTitle as="h2">Near {destination.name}</SectionTitle>
            {reach}
          </div>
          {nearRows.length ? (
            nearRows
          ) : (
            <p className={styles.empty}>
              {nearGroups.length
                ? "No Idea near here matches the filter."
                : "No Ideas without a day around the city."}
            </p>
          )}
        </section>
      )}
      {next && wayGroups.length > 0 && (
        <section className={styles.section} aria-label={`On the way to ${named[stop.number]!.name}`}>
          <div className={styles.sectionHead}>
            <SectionTitle as="h2">On the way to {named[stop.number]!.name}</SectionTitle>
          </div>
          {areaFolds(wayGroups, destination.name, () => day === stop.departDate)}
        </section>
      )}
      {other && thereGroups.length > 0 && (
        <section className={styles.section} aria-label={`Around ${other.name}`}>
          <div className={styles.sectionHead}>
            <SectionTitle as="h2">Around {other.name}</SectionTitle>
          </div>
          {thereGroups.map((group) =>
            areaFolds([group], group.area.key === other.id ? destination.name : other.name, () => false),
          )}
        </section>
      )}
      {!day &&
        days.map((d) => (
          <DayInShort
            key={d.date}
            day={d}
            today={today}
            link={scopeLink(d.date)}
            visits={visitsOn(filterIdeas(onDays, filter), d.date)}
            hidden={activeFilters(filter) > 0}
            outings={(outings.get(d.date) ?? []).map(outingWords)}
            localOf={ctx.localOf}
            waiting={waiting}
            selectedId={rowProps.selectedId}
            onSelect={rowProps.onSelect}
            onHover={setHovered}
          />
        ))}
      {elsewhere.map((group) => {
        const list = shown(group.ideas);
        return (
          list.length > 0 && (
            <IdeaFold key={group.label} title={group.label} ideas={list}>
              <IdeaRows label={group.label} ideas={list} {...rowProps} />
            </IdeaFold>
          )
        );
      })}
      {!day && (
        <div className={styles.about}>
          <StopStays overview={overview} stop={stop} open={stay} onOpen={openStay} />
          {detailQuery.data && (
            <>
              <DestinationNotes tripId={tripId} destination={detailQuery.data} />
              <DestinationTodos tripId={tripId} destination={detailQuery.data} ideas={around.city} />
            </>
          )}
          <StopSettings tripId={tripId} overview={overview} destination={destination} />
          {detailQuery.data && (
            <DeleteDestination tripId={tripId} destination={detailQuery.data} overview={overview} />
          )}
        </div>
      )}
      {actions.overlays}
    </div>
  );

  const detail: ReactNode = panel.content ? (
    isPhone ? (
      panel.content
    ) : (
      panel.pane
    )
  ) : stay ? (
    <StayPanel
      tripId={tripId}
      overview={overview}
      mutations={mutations}
      open={stay}
      stop={stop}
      onOpen={showStay}
      onClose={close}
    />
  ) : plan && visit?.entry.idea ? (
    <VisitDetail
      key={visit.key}
      item={visit}
      plan={plan}
      ctx={ctx}
      actions={actions}
      focusHop={visitState?.hop}
      onOpenIdea={
        ideas.some((i) => i.id === visit.entry.ideaId) ? () => panel.open(visit.entry.ideaId!) : undefined
      }
      onClose={close}
    />
  ) : null;

  useEscape(detail ? close : null);

  const data = stopMapData({
    id: stop.id,
    destination,
    stopNumber: stop.number,
    days: dates,
    stays: stop.stays,
    ideas: panel.picked && !seen.has(panel.picked) ? [...visible, panel.picked] : visible,
    plan,
    nextUpKey: nextUp?.key,
    today,
    reachKm: reachDraft,
  });
  /** An Idea in the Day Plan shown has its Visit's marker. */
  const markerOf = (ideaId: string | null | undefined) =>
    ideaId ? (planItems.find((i) => i.entry.ideaId === ideaId)?.key ?? ideaMarker(ideaId)) : null;
  const moving = markerOf(panel.movingId);
  const map = (
    <div className={board.mapPane}>
      <MapView
        label={`Map of ${destination.name}`}
        city={{ tripId, destinationId: destination.id }}
        markers={[...data.markers.filter((m) => m.id !== moving), ...panel.pinMarker]}
        lines={data.lines}
        groupIdeas={data.markers.length > GROUP_FROM}
        fitTo={data.fitTo}
        fitKey={data.fitKey}
        fallback={mapFallback(overview, destination.id)}
        selectedId={visit?.key ?? markerOf(panel.picked?.id) ?? (stay ? `stay:${stay}` : null)}
        hoveredId={markerOf(hovered)}
        onMarkerHover={(id) =>
          setHovered(
            id?.startsWith("idea:")
              ? id.slice("idea:".length)
              : (planItems.find((i) => i.key === id)?.entry.ideaId ?? null),
          )
        }
        onMarkerClick={(id) => {
          if (id.startsWith("idea:")) panel.open(id.slice("idea:".length));
          else if (id.startsWith("stay:")) openStay(id.slice("stay:".length));
          else if (day && planItems.some((i) => i.key === id)) openVisit(id, day);
        }}
        onMapClick={
          panel.onMapClick &&
          ((at) => {
            closeStay();
            panel.onMapClick!(at);
          })
        }
      />
      <div className={board.mapTools}>
        {panel.pinTool}
        {isPhone && <div className={styles.reachOnMap}>{reach}</div>}
      </div>
    </div>
  );

  const barTitle = <PlaceName name={destination.name} local={destinationLocalName(overview, destination)} />;
  const row = (
    <ScopeRow
      overview={overview}
      stop={stop}
      days={days}
      today={today}
      day={day}
      open={ideasQuery.isSuccess ? openOwn.length : undefined}
      outings={outings}
      onScope={goScope}
      onStop={(id) => void navigate(stopLink(tripId, overview, id))}
      dragging={dragging}
    />
  );

  return (
    <TripFrame
      tripId={tripId}
      view="stop"
      stopId={stop.id}
      bar={row}
      listLabel={destination.name}
      list={list}
      map={map}
      detail={detail ?? undefined}
      phone={{
        tab: "route",
        title: <h1>{barTitle}</h1>,
        back: {
          label: "Back to the Route",
          onClick: () =>
            void navigate({ to: "/trips/$tripId/route", params: { tripId }, search: { stop: undefined } }),
        },
        action: (
          <IconButton
            icon={mapShown ? "list" : "map"}
            label={mapShown ? "List" : "Map"}
            size={24}
            tooltip={false}
            onClick={() => setMapShown((m) => !m)}
          />
        ),
        pager: row,
        fullBleed: mapShown,
        content: (
          <>
            {mapShown ? map : list}
            <Sheet
              open={detail !== null}
              onClose={close}
              title={
                panel.content
                  ? panel.title
                  : stay
                    ? stayTitle(overview, stay)
                    : (visit?.entry.idea?.name ?? "")
              }
              bare={!panel.editing}
            >
              {detail}
            </Sheet>
          </>
        ),
      }}
    />
  );
}

/** Markers from which Ideas too close to tell apart are drawn as one. */
const GROUP_FROM = 40;

/** The Ideas of the city still to plan, with the filters (for every group) behind one button. */
function IdeasInCity({
  name,
  ideas,
  filterable,
  filter,
  onFilter,
  empty,
  suggest,
  children,
}: {
  name: string;
  ideas: readonly Idea[];
  /** The Ideas the filters count. */
  filterable: readonly Idea[];
  filter: IdeaFilter;
  onFilter: (filter: IdeaFilter) => void;
  /** Why there are none; null while they load. */
  empty: string | null;
  /** The way to more of them, where nothing above offers it. */
  suggest: ReactNode;
  children: ReactNode;
}) {
  const active = activeFilters(filter);
  const matches = filterIdeas(ideas, filter).length;
  return (
    <section className={styles.section} aria-label={`Ideas in ${name}`}>
      <FilterHead
        title="Ideas without a day"
        count={
          active && matches !== ideas.length ? `${matches} of ${ideas.length}` : String(ideas.length || "")
        }
        ideas={filterable}
        filter={filter}
        onFilter={onFilter}
      />
      {!ideas.length ? (
        empty === null ? (
          <Loading label="Loading the Ideas…" />
        ) : (
          <>
            <p className={styles.empty}>{empty}</p>
            {suggest}
          </>
        )
      ) : matches ? (
        children
      ) : (
        <p className={styles.empty}>No Idea matches the filter.</p>
      )}
    </section>
  );
}

/** A day on All: its Visits in order, one line each, and the way into its Day Plan. */
function DayInShort({
  day,
  today,
  link,
  visits,
  hidden,
  outings,
  localOf,
  waiting,
  selectedId,
  onSelect,
  onHover,
}: {
  day: Overview["days"][number];
  today: string;
  link: LinkProps;
  visits: { idea: Idea; visit: Idea["visits"][number] }[];
  /** A filter is on, so `visits` may leave some out. */
  hidden: boolean;
  /** "Day trip to Nara", "Stopover in Himeji". */
  outings: string[];
  localOf: DayContext["localOf"];
  waiting: ReadonlySet<string>;
  selectedId: string | null;
  onSelect: (ideaId: string) => void;
  onHover: (ideaId: string | null) => void;
}) {
  const name = `Day ${day.dayNumber} · ${shortDate(day.date)}`;
  const note = separated([
    day.date === today && "Today",
    day.isTravelDay && "Travel Day",
    ...outings,
    !visits.length &&
      (!day.visits ? !day.isTravelDay && "Free" : hidden ? "No match" : plural(day.visits, "Visit")),
  ]);
  return (
    <section
      className={styles.section}
      aria-label={name}
      data-when={day.date < today ? "past" : day.date === today ? "today" : undefined}
    >
      <Link {...link} className={styles.dayLink} aria-label={separated([name, day.title, note])}>
        <span className={styles.dayText}>
          <span className={styles.dayLine}>
            <h2 className={styles.dayName}>{shortDate(day.date)}</h2>
            <span className={styles.dayNote}>{note}</span>
          </span>
          {day.title && <span className={styles.dayTitle}>{day.title}</span>}
        </span>
        <Thumb picture={day.picture} size="small" />
        <Icon name="chevron_right" size={20} />
      </Link>
      {visits.length > 0 && (
        <ol className={styles.visits} aria-label={`Visits on ${name}`}>
          {visits.map(({ idea, visit }) => (
            <li
              key={visit.entryId}
              onPointerEnter={() => onHover(idea.id)}
              onPointerLeave={() => onHover(null)}
            >
              <button
                type="button"
                className={styles.visit}
                data-status={visit.status}
                aria-current={selectedId === idea.id || undefined}
                onClick={() => onSelect(idea.id)}
              >
                {visit.status === "done" ? (
                  <Icon name="check" size={20} label="Done" />
                ) : (
                  <CategoryIcon category={idea.category} />
                )}
                <span className={styles.visitName}>
                  <PlaceName name={idea.name} local={localOf(idea)} />
                </span>
                {(visit.status === "skipped" || waiting.has(visit.entryId)) && (
                  <span className={styles.dayNote}>
                    {separated([
                      visit.status === "skipped" && "skipped",
                      waiting.has(visit.entryId) && "waiting",
                    ])}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** A Stop that isn't on the route (any more): deleted, or an old link. */
export function MissingStop({ tripId }: { tripId: string }) {
  const gone = (
    <EmptyState title="This Stop isn't on the route">
      It may have been removed.{" "}
      <Link to="/trips/$tripId/route" params={{ tripId }}>
        Back to the Route
      </Link>
    </EmptyState>
  );
  return <TripFrame tripId={tripId} view="stop" list={gone} phone={{ tab: "route", title: "Stop" }} />;
}
