import { useQueries } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  LabelTab,
  ListRow,
  Pictogram,
  PlaceName,
  separated,
  Sheet,
  StopCode,
  useToast,
} from "../../components/index.ts";
import { useDeleteIdea, useDestination, useSaveIdea, type Idea, type IdeaInput } from "../../data/board.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { ideasQuery, useDayPlan } from "../../data/day.ts";
import { useWaitingIds } from "../../data/offline.ts";
import { useIdeaFromPlace, type IdeaFromPlaceInput } from "../../data/places.ts";
import { useRouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { MapView, type LatLng } from "../../map/index.ts";
import { dayOfMonth } from "../board/AddToDay.tsx";
import { DeleteDestination, DestinationNotes, DestinationTodos } from "../board/BoardSections.tsx";
import { IdeaDetail } from "../board/IdeaDetail.tsx";
import { IdeaForm } from "../board/IdeaForm.tsx";
import { IdeaFilters, IdeaRows } from "../board/IdeaList.tsx";
import {
  activeFilters,
  boardDays,
  byPriority,
  categoryLabels,
  filterIdeas,
  formatDuration,
  noFilter,
  shortDate,
  type IdeaFilter,
} from "../board/logic.ts";
import { dayContext } from "../day/context.ts";
import { DayPane } from "../day/DayPane.tsx";
import { isEntry, nowMinutes, pickNextUp } from "../day/plan.ts";
import { useDayActions } from "../day/useDayActions.tsx";
import { useReplan } from "../day/useReplan.ts";
import { VisitDetail } from "../day/VisitDetail.tsx";
import { plural } from "../route/format.ts";
import { mapFallback } from "../route/RouteMap.tsx";
import { StopStays } from "../route/StopStays.tsx";
import { dayTripsOn, dayTripsWithin } from "../dayTrips.ts";
import { destinationOf, TripFrame } from "../TripFrame.tsx";
import { tripClock } from "../tripClock.ts";
import { AddPlaceField, type NewIdea } from "./AddPlaceField.tsx";
import { dayLink, destinationLink, stopLink } from "./links.ts";
import { groupIdeas, sideDestinations, visitsOn, whichStop } from "./logic.ts";
import { ideaMarker, stopMapData } from "./mapData.ts";
import { ScopeRow } from "./ScopeRow.tsx";
import board from "../board/Board.module.css";
import styles from "./Stop.module.css";

type Stop = Overview["stops"][number];
type Destination = Overview["destinations"][number];

/** What the detail pane (desktop) or the sheet (phone) shows. */
type Panel =
  | { kind: "idea"; id: string }
  | { kind: "visit"; key: string; date: string; hop?: boolean }
  | { kind: "new"; start: string }
  | { kind: "edit"; id: string }
  | null;

const PIN_ID = "draft-pin";

/**
 * The Stop view, one level below the Route: everything about one Stop, on `day` (its Day Plan and
 * the Ideas to fill it with) or all of it (the Ideas, each day in short, Stays, notes, To-dos). A
 * Destination without a Stop (a Day Trip, a Stopover) has the same page without a scope of its own.
 */
export function StopPage({
  tripId,
  overview,
  destination,
  stop,
  day,
}: {
  tripId: string;
  overview: Overview;
  destination: Destination;
  /** Left out for a Destination without one. */
  stop?: Stop;
  /** The day shown; undefined is All. */
  day?: string;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const isPhone = useIsPhone();
  const online = useIsOnline();
  const waiting = useWaitingIds();
  const today = tripClock(overview).date;

  // The days this page plans: the Stop's own, or those a Day Trip or Stopover can go on.
  const days: Overview["days"] = stop
    ? overview.days.filter((d) => d.date >= stop.arriveDate && d.date <= stop.departDate)
    : boardDays(overview, destination.id).flatMap((d) => overview.days.filter((o) => o.date === d.date));
  const dates = new Set(days.map((d) => d.date));
  // On a day marked as a Day Trip, that Destination's Ideas are offered next to the Stop's own.
  const based = stop ? sideDestinations(overview, stop) : [];
  const notBased = (d: Destination) => d.id !== destination.id && !based.includes(d);
  const tripsToday = day
    ? dayTripsOn(overview, day).flatMap((t) => (notBased(t.destination) ? [t.destination] : []))
    : [];
  const sides = [...based, ...tripsToday];
  // On All they only give the names of the Visits on those days.
  const guests =
    stop && !day ? dayTripsWithin(overview, stop.arriveDate, stop.departDate).filter(notBased) : [];

  const detailQuery = useDestination(tripId, destination.id);
  const ideaQueries = useQueries({
    queries: [destination, ...sides, ...guests].map((d) => ideasQuery(tripId, d.id)),
  });
  const ideasLoaded = ideaQueries[0]!.isSuccess;
  const ideas = ideaQueries.slice(0, 1 + sides.length).flatMap((q) => q.data ?? []);
  const known = ideaQueries.flatMap((q) => q.data ?? []);

  // On All there is no Day Plan: the context then only serves names and languages.
  const ctx = dayContext(tripId, day ?? days[0]?.date ?? overview.trip.startDate, overview, stop?.id);
  const planQuery = useDayPlan(tripId, ctx.date, !!day);
  const plan = day ? planQuery.data : undefined;
  const actions = useDayActions(ctx, plan);
  const replan = useReplan(ctx, plan);
  const saveIdea = useSaveIdea(tripId, destination.id);
  const deleteIdea = useDeleteIdea(tripId, destination.id);
  const fromPlace = useIdeaFromPlace(tripId, destination.id);

  const [filter, setFilter] = useState<IdeaFilter>(noFilter);
  const [panelState, setPanel] = useState<Panel>(null);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [picking, setPicking] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mapShown, setMapShown] = useState(false);

  // A Visit's details belong to its day; an Idea's stay open while you look at other days.
  const panel = panelState?.kind === "visit" && panelState.date !== day ? null : panelState;
  const editing = panel?.kind === "new" || panel?.kind === "edit";
  const picked =
    panel?.kind === "idea" || panel?.kind === "edit" ? known.find((i) => i.id === panel.id) : null;
  const planItems = plan?.items.filter(isEntry) ?? [];
  const visit = panel?.kind === "visit" ? planItems.find((i) => i.key === panel.key) : undefined;
  const nextUp = plan && day === today ? pickNextUp(plan.items, nowMinutes(ctx.timeZone)) : null;

  const close = () => {
    setPanel(null);
    setPin(null);
    setPicking(false);
  };
  const openIdea = (id: string) => {
    setPin(null);
    setPicking(false);
    setPanel({ kind: "idea", id });
  };
  const openNew = (start: string, at: LatLng | null = null) => {
    fromPlace.reset();
    saveIdea.reset();
    setPin(at);
    setPanel({ kind: "new", start });
  };
  const goScope = (to: string | undefined) => {
    if (stop) void navigate(stopLink(tripId, overview, stop.id, to ?? null));
  };

  /** Creates an Idea and, with a date, schedules it in the same go. One Undo takes both back. */
  const create = async (made: Promise<Pick<Idea, "id" | "name">>, date: string | undefined) => {
    const idea = await made;
    const undo = () => deleteIdea.mutate(idea.id);
    if (date) replan.schedule(idea, date, undo);
    else toast.undoable(`${idea.name} added to ${destination.name}`, undo);
    return idea.id;
  };
  const addNew = async (idea: NewIdea, date?: string) => {
    const id = crypto.randomUUID();
    try {
      await create(
        idea.kind === "place"
          ? fromPlace.mutateAsync({ id, ref: idea.ref, session: idea.session })
          : idea.kind === "link"
            ? fromPlace.mutateAsync({ id, url: idea.url })
            : saveIdea.mutateAsync({ id, isNew: true, input: { name: idea.name } }),
        date,
      );
      return true;
    } catch (error) {
      const why = error instanceof Error ? error.message : "try again";
      toast.show({
        message: `${idea.kind === "link" ? "The place" : idea.name} wasn't added: ${why}`,
        icon: "error",
      });
      return false;
    }
  };
  const addIdea = (idea: Idea, date: string) => replan.planFor(idea, null, date);

  // The form shows why it failed itself.
  const saveNew = (made: Promise<Pick<Idea, "id" | "name">>, ideaOnly: boolean) =>
    void create(made, ideaOnly ? undefined : day).then(openIdea, () => {});
  const save = (input: IdeaInput, ideaOnly: boolean) => {
    if (panel?.kind === "edit")
      return saveIdea.mutate(
        { id: panel.id, input, isNew: false },
        {
          onSuccess: () => {
            openIdea(panel.id);
            toast.show({ message: `${input.name} saved`, icon: "check" });
          },
        },
      );
    saveNew(saveIdea.mutateAsync({ id: crypto.randomUUID(), input, isNew: true }), ideaOnly);
  };
  const saveFromPlace = (input: IdeaFromPlaceInput, ideaOnly: boolean) =>
    saveNew(fromPlace.mutateAsync({ ...input, id: crypto.randomUUID() }), ideaOnly);

  // What the list shows.
  const stopsHere = overview.stops.filter((s) => s.destinationId === destination.id);
  const isTrip = (idea: Idea) => [...tripsToday, ...guests].some((d) => d.id === idea.destinationId);
  const groups = groupIdeas(ideas, dates, stopsHere);
  // What a Day Trip's Destination has planned for its own Stop is that Stop's business.
  const elsewhere = groups.elsewhere
    .map((g) => ({ ...g, ideas: g.ideas.filter((i) => !isTrip(i)) }))
    .filter((g) => g.ideas.length > 0);
  /** The days here an Idea can go on: one of a Day Trip only on the days marked for it. */
  const daysFor = (idea: Idea) =>
    isTrip(idea)
      ? days.filter((d) => dayTripsOn(overview, d.date).some((t) => t.destination.id === idea.destinationId))
      : days;
  const shown = (list: readonly Idea[]) => byPriority(filterIdeas(list, filter));
  const openOwn = groups.open.filter((i) => i.destinationId === destination.id);
  const position =
    destination.lat !== null && destination.lng !== null
      ? { lat: destination.lat, lng: destination.lng }
      : null;

  const sideTitle = (side: Destination) =>
    tripsToday.includes(side) ? `Day trip: ${side.name}` : `Also from here: ${side.name}`;

  const rowProps = {
    langOf: ctx.langOf,
    day,
    days,
    selectedId: panel?.kind === "idea" ? panel.id : null,
    hoveredId: hovered,
    onSelect: (id: string) => (panel?.kind === "idea" && panel.id === id ? close() : openIdea(id)),
    onHover: setHovered,
    onAdd: addIdea,
  };

  const list = (
    <div className={styles.pane}>
      <Header overview={overview} destination={destination} stop={stop} tripId={tripId} />
      <AddPlaceField
        destinationName={destination.name}
        ideas={ideas}
        days={days}
        day={day}
        near={position}
        onAddIdea={addIdea}
        onAddNew={addNew}
        onShow={(idea) => openIdea(idea.id)}
        onForm={openNew}
      />
      {day && (
        <DayPane
          ctx={ctx}
          query={planQuery}
          actions={actions}
          phone={isPhone}
          nextUpKey={nextUp?.key}
          selectedId={visit?.key ?? null}
          onSelect={(key, hop) =>
            visit?.key === key && !hop ? close() : setPanel({ kind: "visit", key, date: day, hop })
          }
          onDragChange={setDragging}
          onDropIdea={(id) => {
            const idea = ideas.find((i) => i.id === id);
            if (idea) addIdea(idea, day);
          }}
        />
      )}
      <IdeasWithoutDay
        ideas={openOwn}
        filterable={day ? groups.open : ideas}
        filter={filter}
        onFilter={setFilter}
        empty={
          ideasLoaded
            ? ideas.some((i) => i.destinationId === destination.id)
              ? `Every Idea in ${destination.name} has a day.`
              : "No Ideas here yet. Collect what you might do, long before choosing days."
            : ideaQueries[0]!.isError || !online
              ? "The Ideas weren't saved for offline use. They load when you're back online."
              : "Loading the Ideas…"
        }
      >
        <IdeaRows label="Ideas without a day" ideas={shown(openOwn)} {...rowProps} />
      </IdeasWithoutDay>
      {!day &&
        days
          .filter((d) => stop || visitsOn(ideas, d.date).length > 0)
          .map((d) => (
            <DayInShort
              key={d.date}
              day={d}
              today={today}
              stopNumber={stop?.number ?? ctx.stopNumber}
              link={stop ? stopLink(tripId, overview, stop.id, d.date) : dayLink(tripId, overview, d.date)}
              visits={visitsOn(filterIdeas(known, filter), d.date)}
              hidden={activeFilters(filter) > 0}
              known={visitsOn(known, d.date).length}
              dayTrips={dayTripsOn(overview, d.date).map((t) => t.destination.name)}
              langOf={ctx.langOf}
              waiting={waiting}
              selectedId={rowProps.selectedId}
              onSelect={rowProps.onSelect}
              onHover={setHovered}
            />
          ))}
      {sides.map((side) => {
        const open = groups.open.filter((i) => i.destinationId === side.id);
        return (
          <section key={side.id} className={board.section} aria-label={sideTitle(side)}>
            <div className={board.sectionHead}>
              <LabelTab as="h2">{sideTitle(side)}</LabelTab>
              <Link {...destinationLink(tripId, overview, side.id)} className={styles.quietLink}>
                Notes and all Ideas
              </Link>
            </div>
            {open.length ? (
              <IdeaRows label={`Ideas in ${side.name}`} ideas={shown(open)} {...rowProps} />
            ) : (
              <p className={styles.empty}>
                {ideas.some((i) => i.destinationId === side.id)
                  ? `Every Idea in ${side.name} has a day.`
                  : `No Ideas in ${side.name} yet.`}
              </p>
            )}
          </section>
        );
      })}
      {elsewhere.map((group) => (
        <details key={group.label} className={styles.folded}>
          <summary>
            {group.label} <span className={styles.count}>{group.ideas.length}</span>
          </summary>
          <IdeaRows label={group.label} ideas={shown(group.ideas)} {...rowProps} />
        </details>
      ))}
      {!day && stop && <Stays tripId={tripId} overview={overview} stop={stop} />}
      {!day && detailQuery.data && (
        <>
          <DestinationNotes tripId={tripId} destination={detailQuery.data} />
          <DestinationTodos tripId={tripId} destination={detailQuery.data} ideas={ideas} />
          <DeleteDestination
            tripId={tripId}
            destination={detailQuery.data}
            ideas={ideas.filter((i) => i.destinationId === destination.id)}
            overview={overview}
          />
        </>
      )}
      {actions.overlays}
    </div>
  );

  const main = () => {
    if (!picked || !day || picked.visits.some((v) => v.date === day)) return undefined;
    const here = picked.visits.filter((v) => dates.has(v.date) && v.status === "planned");
    const from = here.length === 1 ? here[0]! : null;
    return {
      label: `${from ? "Move" : "Add"} to ${dayOfMonth(day)}`,
      icon: from ? "event" : "add",
      onClick: () => replan.planFor(picked, from, day),
    };
  };
  const formTitle = panel?.kind === "edit" ? `Edit ${picked?.name ?? "Idea"}` : "New Idea";
  const onClose = isPhone ? undefined : close;
  const detail: ReactNode = editing ? (
    <IdeaForm
      key={panel.kind === "edit" ? panel.id : "new"}
      idea={panel.kind === "edit" ? (picked ?? undefined) : undefined}
      start={panel.kind === "new" ? panel.start : undefined}
      day={panel.kind === "new" && day ? dayOfMonth(day) : undefined}
      pin={pin}
      onClearPin={() => setPin(null)}
      onPickOnMap={isPhone ? undefined : () => setPicking((p) => !p)}
      picking={picking}
      busy={saveIdea.isPending || fromPlace.isPending}
      error={
        fromPlace.isError
          ? `The Idea wasn't added: ${fromPlace.error.message}`
          : saveIdea.isError
            ? "The Idea didn't save. Check the fields and the connection, then try again."
            : undefined
      }
      onSave={save}
      placeContext={{ near: position, lang: destination.lang }}
      onSaveFromPlace={saveFromPlace}
      onPin={setPin}
      onCancel={() => (panel.kind === "edit" ? openIdea(panel.id) : close())}
    />
  ) : plan && visit?.entry.idea && panel?.kind === "visit" ? (
    <VisitDetail
      key={visit.key}
      item={visit}
      plan={plan}
      ctx={ctx}
      actions={actions}
      focusHop={panel.hop}
      onOpenIdea={
        ideas.some((i) => i.id === visit.entry.ideaId) ? () => openIdea(visit.entry.ideaId!) : undefined
      }
      onClose={onClose}
    />
  ) : picked && panel?.kind === "idea" ? (
    <IdeaDetail
      key={picked.id}
      idea={picked}
      stop={picked.visits.some((v) => dates.has(v.date)) ? ctx.stopNumber : undefined}
      lang={ctx.langOf(picked.destinationId) ?? null}
      days={daysFor(picked)}
      main={main()}
      onAdd={(date) => addIdea(picked, date)}
      onRemove={(v) => replan.unplan(picked, v)}
      onEdit={() => {
        saveIdea.reset();
        fromPlace.reset();
        setPin(picked.lat !== null && picked.lng !== null ? { lat: picked.lat, lng: picked.lng } : null);
        setPanel({ kind: "edit", id: picked.id });
      }}
      onDelete={() => {
        close();
        deleteIdea.mutate(picked.id, {
          onSuccess: () => toast.show({ message: `${picked.name} deleted`, icon: "delete" }),
          onError: () => toast.show({ message: `${picked.name} wasn't deleted. Try again.`, icon: "error" }),
        });
      }}
      onClose={onClose}
    />
  ) : null;

  const data = stopMapData({
    id: stop?.id ?? destination.id,
    destinationId: destination.id,
    stopNumber: ctx.stopNumber,
    days: dates,
    stays: stop?.stays ?? [],
    ideas,
    plan,
    nextUpKey: nextUp?.key,
  });
  /** An Idea in the Day Plan shown has its Visit's marker. */
  const markerOf = (ideaId: string | null | undefined) =>
    ideaId ? (planItems.find((i) => i.entry.ideaId === ideaId)?.key ?? ideaMarker(ideaId)) : null;
  const moving = panel?.kind === "edit" ? markerOf(panel.id) : null;
  const map = (
    <div className={board.mapPane}>
      <MapView
        label={`Map of ${destination.name}`}
        markers={[
          ...data.markers.filter((m) => m.id !== moving),
          ...(editing && pin
            ? [{ id: PIN_ID, kind: "idea" as const, icon: "add_location", position: pin, label: "New pin" }]
            : []),
        ]}
        lines={data.lines}
        fitTo={data.fitTo}
        fitKey={data.fitKey}
        fallback={mapFallback(overview, destination.id)}
        selectedId={visit?.key ?? markerOf(picked?.id)}
        hoveredId={markerOf(hovered)}
        onMarkerHover={(id) =>
          setHovered(
            id?.startsWith("idea:")
              ? id.slice("idea:".length)
              : (planItems.find((i) => i.key === id)?.entry.ideaId ?? null),
          )
        }
        onMarkerClick={(id) => {
          if (id.startsWith("idea:")) openIdea(id.slice("idea:".length));
          else if (day && planItems.some((i) => i.key === id))
            setPanel({ kind: "visit", key: id, date: day });
        }}
        onMapClick={
          picking
            ? (at) => {
                setPicking(false);
                if (editing) setPin(at);
                else openNew("", at);
              }
            : undefined
        }
      />
      <div className={board.mapTools}>
        <IconButton
          icon="add_location_alt"
          label="Drop a pin to add an Idea"
          pressed={picking}
          onClick={() => setPicking((p) => !p)}
        />
        {picking && <span className={board.mapHint}>Click the map to drop a pin</span>}
      </div>
    </div>
  );

  const row = stop && (
    <ScopeRow
      overview={overview}
      stop={stop}
      days={days}
      today={today}
      day={day}
      open={ideasLoaded ? openOwn.length : undefined}
      onScope={goScope}
      onStop={(id) => void navigate(stopLink(tripId, overview, id))}
      dragging={dragging}
    />
  );
  const scopes = [undefined, ...days.map((d) => d.date)];
  const dayLabel = day ? ctx.dayName(day).split(" · ")[0]! : null;
  const swipe = (direction: "next" | "previous") => {
    const to = scopes.indexOf(day) + (direction === "next" ? 1 : -1);
    if (to >= 0 && to < scopes.length) goScope(scopes[to]);
  };

  return (
    <TripFrame
      tripId={tripId}
      view="stop"
      stopId={stop?.id ?? overview.stops.find((s) => s.destinationId === destination.baseDestinationId)?.id}
      crumbs={[{ label: destination.name }, ...(dayLabel ? [{ label: dayLabel }] : [])]}
      subBar={row}
      listLabel={destination.name}
      list={list}
      map={map}
      detail={
        editing ? (
          <div className={board.pane}>
            <div className={board.detailHead}>
              <LabelTab>{formTitle}</LabelTab>
              <IconButton icon="close" label="Close" onClick={close} />
            </div>
            {detail}
          </div>
        ) : (
          (detail ?? undefined)
        )
      }
      phone={{
        tab: "route",
        title: separated([destination.name, dayLabel]),
        pager: row,
        // Swiping moves the map there, not the day.
        onSwipe: stop && !mapShown ? swipe : undefined,
        fullBleed: mapShown,
        content: (
          <>
            {mapShown ? map : list}
            <div className={mapShown ? styles.switchOnMap : styles.switch}>
              <Button icon={mapShown ? "list" : "map"} onClick={() => setMapShown((m) => !m)}>
                {mapShown ? "List" : "Map"}
              </Button>
            </div>
            <Sheet
              open={detail !== null}
              onClose={close}
              title={editing ? formTitle : (visit?.entry.idea?.name ?? picked?.name ?? "")}
            >
              {detail}
            </Sheet>
          </>
        ),
      }}
    />
  );
}

/** The Destination's name, and this Stop's dates and place among the Stops there. */
function Header({
  tripId,
  overview,
  destination,
  stop,
}: {
  tripId: string;
  overview: Overview;
  destination: Destination;
  stop?: Stop;
}) {
  const base = destination.baseDestinationId && destinationOf(overview, destination.baseDestinationId);
  return (
    <header className={board.header}>
      <div className={board.titleLine}>
        {stop && <StopCode stop={stop.number} size="m" />}
        <h1 className={board.title}>
          <PlaceName
            name={destination.name}
            local={
              destination.localName
                ? { text: destination.localName, lang: destination.lang ?? "und" }
                : undefined
            }
          />
        </h1>
      </div>
      {stop && (
        <p className={board.meta}>
          {separated([
            `${shortDate(stop.arriveDate)} – ${shortDate(stop.departDate)}`,
            plural(stop.nights, "night"),
            whichStop(overview.stops, stop),
            stop.stays.length === 0 && "No Stay yet",
          ])}
        </p>
      )}
      {!stop && (
        <p className={board.dayTrips}>
          {base ? (
            <>
              Day Trip from <Link {...destinationLink(tripId, overview, base.id)}>{base.name}</Link>
            </>
          ) : (
            "No Stop here"
          )}
        </p>
      )}
    </header>
  );
}

/** The Ideas still to plan, with the filters folded behind one button. */
function IdeasWithoutDay({
  ideas,
  filterable,
  filter,
  onFilter,
  empty,
  children,
}: {
  ideas: readonly Idea[];
  /** The Ideas the filters count. */
  filterable: readonly Idea[];
  filter: IdeaFilter;
  onFilter: (filter: IdeaFilter) => void;
  empty: string;
  children: ReactNode;
}) {
  const [filtering, setFiltering] = useState(false);
  const active = activeFilters(filter);
  const matches = filterIdeas(ideas, filter).length;
  return (
    <section className={board.section} aria-label="Ideas without a day">
      <div className={board.sectionHead}>
        <span className={styles.sectionTitle}>
          <LabelTab as="h2">Ideas without a day</LabelTab>
          <span className={styles.count}>
            {active && matches !== ideas.length ? `${matches} of ${ideas.length}` : ideas.length}
          </span>
        </span>
        {(filterable.length > 1 || active > 0) && (
          <Button
            variant="quiet"
            icon="filter_list"
            aria-expanded={filtering}
            onClick={() => setFiltering((f) => !f)}
          >
            {active ? `Filter: ${active}` : "Filter"}
          </Button>
        )}
      </div>
      {filtering && (
        <>
          <IdeaFilters ideas={filterable} filter={filter} onChange={onFilter} />
          {active > 0 && (
            <div>
              <Button variant="quiet" onClick={() => onFilter(noFilter)}>
                Clear filters
              </Button>
            </div>
          )}
        </>
      )}
      {!ideas.length ? (
        <p className={styles.empty}>{empty}</p>
      ) : matches ? (
        children
      ) : (
        <p className={styles.empty}>No Idea matches the filter.</p>
      )}
    </section>
  );
}

/** A day on All: its Visits in order, and the way into its Day Plan. */
function DayInShort({
  day,
  today,
  stopNumber,
  link,
  visits,
  hidden,
  known,
  dayTrips,
  langOf,
  waiting,
  selectedId,
  onSelect,
  onHover,
}: {
  day: Overview["days"][number];
  today: string;
  stopNumber: number;
  link: ReturnType<typeof dayLink>;
  visits: { idea: Idea; visit: Idea["visits"][number] }[];
  /** A filter is on, so `visits` may leave some out. */
  hidden: boolean;
  /** How many Visits the day has whose Ideas are known here, filtered or not. */
  known: number;
  /** The Destinations it is a Day Trip to. */
  dayTrips: string[];
  langOf: (destinationId: string) => string | undefined;
  waiting: ReadonlySet<string>;
  selectedId: string | null;
  onSelect: (ideaId: string) => void;
  onHover: (ideaId: string | null) => void;
}) {
  // A Travel Day's Day Plan can hold Visits of the Stop before or after.
  const others = day.visits - known;
  const name = `Day ${day.dayNumber} · ${shortDate(day.date)}`;
  return (
    <section className={board.section} aria-label={name}>
      <Link {...link} className={styles.dayLink}>
        <h2 className={styles.dayName}>
          {name}
          {day.isTravelDay && <Icon name="train" size={20} label="Travel Day" />}
        </h2>
        {day.date === today && <LabelTab variant="now">Now</LabelTab>}
        <Icon name="chevron_right" size={20} className={styles.dayChevron} />
      </Link>
      {dayTrips.length > 0 && <p className={board.dayTrips}>Day trip to {dayTrips.join(" and ")}</p>}
      {visits.length > 0 && (
        <ol className={board.rows} aria-label={`Visits on ${name}`}>
          {visits.map(({ idea, visit }) => (
            <li
              key={visit.entryId}
              onPointerEnter={() => onHover(idea.id)}
              onPointerLeave={() => onHover(null)}
            >
              <ListRow
                media={
                  <Pictogram category={idea.category} stop={stopNumber} muted={visit.status !== "planned"} />
                }
                tone={visit.status === "planned" ? "default" : "muted"}
                title={
                  <PlaceName
                    name={idea.name}
                    local={
                      idea.localName
                        ? { text: idea.localName, lang: langOf(idea.destinationId) ?? "und" }
                        : undefined
                    }
                  />
                }
                meta={separated([
                  formatDuration(idea.durationMin),
                  categoryLabels[idea.category],
                  visit.status !== "planned" && visit.status,
                  waiting.has(visit.entryId) && "waiting",
                ])}
                selected={selectedId === idea.id}
                onSelect={() => onSelect(idea.id)}
              />
            </li>
          ))}
        </ol>
      )}
      {others > 0 && (
        <p className={styles.empty}>
          {plural(others, "Visit")} {known ? "more " : ""}from another Destination
        </p>
      )}
      {!visits.length && others <= 0 && (
        <p className={styles.empty}>
          {hidden && known ? "No Visit matches the filter." : "Nothing planned yet"}
        </p>
      )}
    </section>
  );
}

/** This Stop's Stays, each with its dates, times and Booking Status, Edit, and "Add a Stay". */
function Stays({ tripId, overview, stop }: { tripId: string; overview: Overview; stop: Stop }) {
  const mutations = useRouteMutations(tripId);
  return (
    <section className={board.section} aria-label="Stays">
      <div>
        <LabelTab as="h2">Stays</LabelTab>
      </div>
      <StopStays tripId={tripId} overview={overview} stop={stop} mutations={mutations} editable rows />
    </section>
  );
}

/** A Stop that isn't on the route (any more): deleted, or an old link. */
export function MissingStop({ tripId }: { tripId: string }) {
  const gone = (
    <EmptyState icon="wrong_location" title="This Stop isn't on the route">
      It may have been removed.{" "}
      <Link to="/trips/$tripId/route" params={{ tripId }}>
        Back to the Route
      </Link>
    </EmptyState>
  );
  return <TripFrame tripId={tripId} view="stop" list={gone} phone={{ tab: "route", title: "Stop" }} />;
}
