import { CITY_KM, kmBetween } from "@travelog/domain/rules";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banner,
  Button,
  Details,
  DetailSection,
  EmptyState,
  Icon,
  IconButton,
  ListRow,
  PaneHead,
  separated,
  Sheet,
  SortableList,
  StopNumber,
  Tabs,
  useToast,
} from "../../components/index.ts";
import { cityNearQuery } from "../../data/cities.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { useRouteMutations, type RouteMutations } from "../../data/route.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import { scriptsOf, useScriptFonts } from "../../design/fonts.ts";
import { useEscape } from "../../lib/useEscape.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import type { MapArea } from "../../map/index.ts";
import { onMap } from "../board/OnMapNote.tsx";
import { useIdeaPanel } from "../board/useIdeaPanel.tsx";
import { dayContext } from "../day/context.ts";
import { useReplan } from "../day/useReplan.ts";
import { daysNear, useNearness } from "../nearness.ts";
import { stopLink } from "../stop/links.ts";
import { TripFrame } from "../TripFrame.tsx";
import { useDocumentAccess } from "../../data/documents.ts";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import { NotesEditor } from "../NotesEditor.tsx";
import { StopForm, type StopPreview } from "./forms.tsx";
import { TripDatesForm } from "./TripDatesForm.tsx";
import { formatDate, formatDateRange, formatMoney, plural } from "./format.ts";
import { ideaSections, type AreaGroup } from "./ideaAreas.ts";
import { IdeasPane } from "./IdeasPane.tsx";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { LegDetail } from "./LegDetail.tsx";
import { RouteMap } from "./RouteMap.tsx";
import { RouteTimeline, destinationName, stopName, type RouteSelection } from "./RouteTimeline.tsx";
import { StayPanel, stayTitle, stopOfStay } from "./StayPanel.tsx";
import { StopDetail } from "./StopDetail.tsx";
import { conflictText, legRoute, offRouteLegs } from "./timeline.ts";
import { openTodoCount, TodoPanel, TODOS_ID } from "./TodoPanel.tsx";
import styles from "./Route.module.css";
import board from "../board/Board.module.css";

export type RouteTab = "route" | "ideas" | "todos" | "notes";

/** What the Route view shows, kept in the URL so it survives a reload and the back button works. */
export type RouteSearch = {
  stop?: string;
  leg?: string;
  /** With `stop`: this Stay's details, or the form for a new one ("new"). */
  stay?: string;
  /** With `stay`: its form, with the calendar open to change its dates. */
  stayDates?: boolean;
  /** Open the new-Stop form at this 0-based position. */
  add?: number;
  /** With `add`: the area of Ideas the new Stop is for. */
  area?: string;
  /** Open the Trip's dates. */
  dates?: boolean;
  tab?: RouteTab;
  /** Open this Idea's details. */
  idea?: string;
  /** With the Ideas: all there are, not only those near a Stop. */
  scope?: "everywhere";
};

export function validateRouteSearch(search: Record<string, unknown>): RouteSearch {
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const add = typeof search.add === "number" ? search.add : Number.NaN;
  const tab =
    search.tab === "route" || search.tab === "ideas" || search.tab === "todos" || search.tab === "notes"
      ? search.tab
      : undefined;
  return {
    stop: str(search.stop),
    leg: str(search.leg),
    stay: str(search.stay),
    stayDates: search.stayDates === true ? true : undefined,
    add: Number.isInteger(add) && add >= 0 ? add : undefined,
    area: str(search.area),
    dates: search.dates === true ? true : undefined,
    tab,
    idea: str(search.idea),
    scope: search.scope === "everywhere" ? search.scope : undefined,
  };
}

type RouteViewProps = {
  tripId: string;
  search: RouteSearch;
  setSearch: (next: RouteSearch) => void;
};

/** Degrees the map may show for a search to prefer what is on it; wider it looks everywhere. */
const SEARCH_SPAN = 20;

/** The Route level: the route, the Ideas, the To-dos and the Trip's notes beside one map. */
export function RouteView(props: RouteViewProps) {
  const overview = useOverview(props.tripId).data;
  return overview ? <LoadedRoute {...props} overview={overview} /> : null;
}

function LoadedRoute({
  tripId,
  search,
  setSearch: setAll,
  overview,
}: RouteViewProps & { overview: Overview }) {
  const setSearch = (next: RouteSearch) => setAll({ scope: search.scope, ...next });
  const isPhone = useIsPhone();
  const hasDocuments = useDocumentAccess().enabled;
  const mutations = useRouteMutations(tripId);
  // The New Stop's place, pinned on the Route map until it is saved or the form closes.
  const [preview, setPreview] = useState<StopPreview | null>(null);
  const navigate = useNavigate();
  const picked = useRef(search.stop);
  useEffect(() => {
    picked.current = search.stop;
  }, [search.stop]);

  // Without a route yet, planning starts with collecting Ideas.
  const tab = search.tab ?? (overview.stops.length ? "route" : "ideas");
  const online = useIsOnline();
  // Before there is a Stop nothing is near one, so planning starts with everything there is.
  const everywhere = tab === "ideas" && (!overview.stops.length || search.scope === "everywhere");
  const {
    query: ideasQuery,
    ideas,
    areas,
  } = useNearness(tripId, overview, everywhere ? "everywhere" : "near");
  // The Trip's Destinations bring their scripts; before there are any, the Ideas' cities do.
  useScriptFonts(scriptsOf(ideas));
  const [hovered, setHovered] = useState<string | null>(null);
  const [mapShown, setMapShown] = useState(false);
  const [view, setView] = useState<MapArea | null>(null);
  const [fitKey, setFitKey] = useState(0);
  // A search only cares about the rough place, and says so to no one.
  const [lat, lng] = [tenth(view?.center.lat ?? 0), tenth(view?.center.lng ?? 0)];
  const zoomedIn = !!view && view.span <= SEARCH_SPAN;
  const near = useMemo(() => (zoomedIn ? { lat, lng } : null), [zoomedIn, lat, lng]);
  // Of everything there is, the list has what the map shows.
  const listed = useMemo(() => (everywhere ? onMap(ideas, view) : ideas), [everywhere, ideas, view]);
  const replan = useReplan(dayContext(tripId, overview.trip.startDate, overview), undefined);
  const panel = useIdeaPanel({
    tripId,
    overview,
    ideas,
    areas,
    from: null,
    replan,
    selectedId: search.idea ?? null,
    onSelect: (idea) => setSearch({ tab: search.tab, idea: idea ?? undefined }),
    near,
    // One without a place can go on any day.
    daysFor: (idea) =>
      areas.has(idea.id) || !overview.stops.length ? daysNear(overview, idea) : overview.days,
    onMade: ({ lat, lng }) => {
      // A place added beyond the map's edge is shown all the same.
      if (lat == null || lng == null || !view) return;
      const away = Math.max(Math.abs(lat - view.center.lat), Math.abs(lng - view.center.lng));
      if (away > view.span / 2) setFitKey((k) => k + 1);
    },
  });

  const selected: RouteSelection = search.stop
    ? { type: "stop", id: search.stop }
    : search.leg
      ? { type: "leg", id: search.leg }
      : null;
  const select = (s: NonNullable<RouteSelection>) =>
    setSearch({ tab: search.tab, [s.type]: s.id } as RouteSearch);
  /**
   * A Stop clicked in the list or on the map is selected; clicked again it opens. The ref knows the
   * selection before the URL does, so the two clicks of a double-click count.
   */
  const pick = (s: NonNullable<RouteSelection>) => {
    panel.dismiss();
    setLastStay(null);
    if (s.type === "stop" && picked.current === s.id) return void navigate(stopLink(tripId, overview, s.id));
    picked.current = s.type === "stop" ? s.id : undefined;
    select(s);
  };
  /** The Stay the Stop's details are back from. */
  const [lastStay, setLastStay] = useState<string | null>(null);
  const open: OpenRoute = (to) => {
    panel.dismiss();
    setLastStay(null);
    setSearch({ tab: search.tab, ...to });
  };
  const close = () => open({});
  const insertStop = (position: number, area?: string) => {
    panel.dismiss();
    setSearch({ tab: search.tab, add: position, area });
  };
  const editDates = () => setSearch({ tab: search.tab, dates: true });
  // Opens the Leg, where one tap on a mode adds a Leg Option.
  const addOption = (legId: string) => setSearch({ tab: search.tab, leg: legId });
  /** Re-creates a Leg the user deleted; the route makes every other Leg itself. */
  const addLeg = (fromStopId: string | null, toStopId: string | null) => {
    const id = crypto.randomUUID();
    mutations.createLeg.mutate(
      { id, fromStopId, toStopId },
      { onSuccess: () => select({ type: "leg", id }) },
    );
  };

  const conflicts = overview.todos.filter((t) => t.kind === "conflict");
  const banner =
    conflicts.length > 0 ? (
      <Banner
        tone="problem"
        action={
          (isPhone || tab !== "todos") && (
            <Button
              variant="text"
              // The phone has them below the route, in the same page.
              onClick={() =>
                isPhone
                  ? document.getElementById(TODOS_ID)?.scrollIntoView({ block: "start" })
                  : setSearch({ ...search, tab: "todos" })
              }
            >
              Review
            </Button>
          )
        }
      >
        <b>{plural(conflicts.length, "Conflict")}.</b> {conflictText(conflicts)}
      </Banner>
    ) : undefined;

  const detailProps = { tripId, overview, mutations, onOpen: open, onDeleted: close };
  let detail: React.ReactNode = null;
  let detailTitle = "";
  let escape = close;
  if (panel.content) {
    detailTitle = panel.title;
    detail = isPhone ? panel.content : panel.pane;
  } else if (search.dates) {
    detailTitle = "Trip dates";
    detail = (
      <Details>
        <PaneHead title="Trip dates" onClose={close} />
        <div className={styles.formPane}>
          <TripDatesForm overview={overview} mutations={mutations} onDone={close} />
        </div>
      </Details>
    );
  } else if (search.add !== undefined) {
    detailTitle = "New Stop";
    detail = (
      <Details>
        <PaneHead title="New Stop" onClose={close} />
        <div className={styles.formPane}>
          {search.area && ideasQuery.isLoading ? null : (
            <NewStop
              // Another area starts the form again.
              key={search.area ?? ""}
              group={areaGroup(overview, ideas, areas, search.area)}
              overview={overview}
              position={Math.min(search.add, overview.stops.length)}
              mutations={mutations}
              onDone={(id) => setSearch({ tab: search.tab, stop: id })}
              onCancel={close}
              onPreview={setPreview}
              showMap={isPhone}
            />
          )}
        </div>
      </Details>
    );
  } else if (selected?.type === "stop" && overview.stops.some((s) => s.id === selected.id)) {
    const stop = overview.stops.find((s) => s.id === selected.id)!;
    const stay =
      search.stay === "new" || stopOfStay(overview, search.stay)?.id === stop.id ? search.stay : undefined;
    const back = () => {
      open({ stop: stop.id });
      setLastStay(stay ?? null);
    };
    detailTitle = stay ? stayTitle(overview, stay) : `Stop ${stop.number}`;
    if (stay) escape = back;
    detail = stay ? (
      <StayPanel
        tripId={tripId}
        overview={overview}
        mutations={mutations}
        open={stay}
        stop={stop}
        pickDates={search.stayDates}
        onDatesDone={() => open({ stop: stop.id, stay })}
        onOpen={(id) => open({ stop: stop.id, stay: id })}
        onBack={back}
        onClose={close}
      />
    ) : (
      <StopDetail
        key={stop.id}
        {...detailProps}
        stopId={stop.id}
        onInsertStop={insertStop}
        returnTo={lastStay}
        editable={!isPhone}
        onClose={close}
      />
    );
  } else if (selected?.type === "leg" && overview.legs.some((l) => l.id === selected.id)) {
    const leg = overview.legs.find((l) => l.id === selected.id)!;
    detailTitle = legRoute(leg, [stopName(overview, leg.fromStopId), stopName(overview, leg.toStopId)]);
    detail = (
      <LegDetail
        key={leg.id}
        tripId={tripId}
        overview={overview}
        mutations={mutations}
        onOpen={open}
        legId={leg.id}
        onClose={close}
      />
    );
  }

  useEscape(detail ? escape : null);

  const routeList = (
    <RouteList
      overview={overview}
      mutations={mutations}
      selected={selected}
      onSelect={pick}
      onAddLeg={addLeg}
      onAddOption={addOption}
      onInsertStop={insertStop}
      onEditDates={editDates}
      compact={isPhone}
    />
  );

  const ideasPane = (
    <IdeasPane
      tripId={tripId}
      overview={overview}
      ideas={ideas}
      listed={listed}
      scope={everywhere ? "everywhere" : "near"}
      onScope={(scope) => {
        panel.close();
        setView(null);
        setAll({ tab: search.tab, scope: scope === "everywhere" ? scope : undefined });
      }}
      onShowAll={() => {
        setView(null);
        setFitKey((k) => k + 1);
      }}
      areas={areas}
      status={ideasQuery.isSuccess ? "ready" : ideasQuery.isError || !online ? "missing" : "loading"}
      panel={panel}
      replan={replan}
      near={near}
      selectedId={search.idea ?? null}
      hoveredId={hovered}
      onHover={setHovered}
      onMakeStop={insertStop}
      onPlanFrom={(stopId) => void navigate(stopLink(tripId, overview, stopId, null))}
    />
  );
  const map = (
    <div className={board.mapPane}>
      <RouteMap
        overview={overview}
        selected={selected}
        onSelect={pick}
        preview={search.add !== undefined ? preview : null}
        ideas={{
          ideas,
          open: tab === "ideas",
          selectedId: search.idea ?? null,
          hoveredId: hovered,
          onSelect: panel.open,
          onHover: setHovered,
          extra: panel.pinMarker,
          movingId: panel.movingId,
          fitKey: `${everywhere} ${fitKey}`,
          onMapClick: panel.onMapClick,
          onView: setView,
        }}
      />
      {tab === "ideas" && <div className={board.mapTools}>{panel.pinTool}</div>}
    </div>
  );
  const showTab = (next: RouteTab) =>
    setSearch({ ...search, tab: next === "route" && overview.stops.length ? undefined : next });

  const todoPane = <TodoPanel tripId={tripId} overview={overview} mutations={mutations} onOpen={open} />;
  const notesPane = (
    <>
      <NotesEditor
        // The phone's bar says Trip notes already, unless there is more below them.
        title={isPhone && !hasDocuments ? overview.trip.name : "Trip notes"}
        label="Trip notes"
        value={overview.trip.notes}
        busy={mutations.patchTrip.isPending}
        onSave={(notes) => mutations.patchTrip.mutateAsync({ notes })}
      />
      <DocumentsSection tripId={tripId} ownerType="trip" ownerId={tripId} name={overview.trip.name} />
    </>
  );

  if (isPhone) {
    const onIdeas = tab === "ideas";
    const onMap = onIdeas && mapShown;
    const sheet = (
      <Sheet bare open={detail !== null} onClose={close} title={detailTitle}>
        {detail}
      </Sheet>
    );
    // Opened from More, which they go back to.
    if (tab === "todos" || tab === "notes") {
      return (
        <TripFrame
          tripId={tripId}
          view="route"
          list={null}
          phone={{
            tab: "more",
            title: (
              <h1>{tab === "todos" ? "To-dos" : hasDocuments ? "Notes and Documents" : "Trip notes"}</h1>
            ),
            back: {
              label: "Back to More",
              onClick: () => void navigate({ to: "/trips/$tripId/more", params: { tripId } }),
            },
            content: (
              <div className={styles.flush}>
                {tab === "todos" ? todoPane : notesPane}
                {sheet}
              </div>
            ),
          }}
        />
      );
    }
    return (
      <TripFrame
        tripId={tripId}
        view="route"
        // Its button leads to the To-dos below the route.
        banner={onIdeas ? undefined : banner}
        list={null}
        phone={{
          tab: onIdeas ? "ideas" : "route",
          title: onIdeas ? <h1>Ideas</h1> : overview.trip.name,
          fullBleed: onMap,
          action: onIdeas && (
            <IconButton
              icon={mapShown ? "list" : "map"}
              label={mapShown ? "List" : "Map"}
              size={24}
              tooltip={false}
              onClick={() => setMapShown((m) => !m)}
            />
          ),
          content: (
            <>
              {onIdeas ? (
                <>{mapShown ? map : ideasPane}</>
              ) : (
                <div className={styles.flush}>
                  {routeList}
                  <TodoPanel
                    tripId={tripId}
                    overview={overview}
                    mutations={mutations}
                    onOpen={open}
                    compact
                  />
                </div>
              )}
              {sheet}
            </>
          ),
        }}
      />
    );
  }

  const todoCount = openTodoCount(overview);
  return (
    <TripFrame
      tripId={tripId}
      view="route"
      banner={banner}
      listLabel="Route"
      list={
        <>
          <div className={styles.listHead}>
            <Tabs
              label="Show"
              value={tab}
              onChange={showTab}
              options={[
                { value: "route", label: "Route" },
                { value: "ideas", label: "Ideas" },
                { value: "todos", label: "To-dos", count: todoCount },
                { value: "notes", label: "Notes" },
              ]}
            />
          </div>
          {tab === "route" && routeList}
          {tab === "ideas" && ideasPane}
          {tab === "todos" && todoPane}
          {tab === "notes" && notesPane}
        </>
      }
      map={map}
      detail={detail ?? undefined}
    />
  );
}

const tenth = (n: number) => Math.round(n * 10) / 10;

function areaGroup(
  overview: Overview,
  ideas: Parameters<typeof ideaSections>[1],
  areas: Parameters<typeof ideaSections>[2],
  key: string | undefined,
): AreaGroup | undefined {
  if (!key) return undefined;
  const { open, near, inStops } = ideaSections(overview, ideas, areas);
  return [...open, ...near, ...inStops].find((g) => g.area.key === key);
}

/** The New Stop form, filled in from an area of Ideas when it is for one. */
function NewStop({
  group,
  ...form
}: { group: AreaGroup | undefined } & Omit<Parameters<typeof StopForm>[0], "start">) {
  // Its name and key can change with the Ideas; the form keeps what it started with.
  const [area] = useState(group?.area);
  const { lat, lng, destinationId, name } = area ?? {};
  const at = lat != null && lng != null ? { lat, lng } : null;
  const fresh = !!at && !destinationId;
  const query = useQuery({ ...cityNearQuery(at ?? { lat: 0, lng: 0 }), enabled: fresh });
  if (destinationId) return <StopForm {...form} start={{ destinationId }} />;
  if (!fresh) return <StopForm {...form} />;
  // Offline the form opens without the time zone; saving a Stop needs the server anyway.
  if (query.isPending && query.fetchStatus !== "paused")
    return <p className={styles.muted}>Looking up {name}…</p>;
  const { city = null, timeZone = null } = query.data ?? {};
  return (
    <StopForm
      {...form}
      start={{
        city:
          // A lone sight in a city makes a Stop in that city, not one named after the sight.
          city && (city.name === name || (kmBetween(at, city) ?? Infinity) <= CITY_KM)
            ? city
            : {
                name: name!,
                localName: null,
                lang: city?.lang ?? null,
                countryCode: city?.countryCode ?? "",
                country: city?.country ?? "",
                region: null,
                timeZone: timeZone ?? city?.timeZone ?? "",
                population: 0,
                ...at,
              },
      }}
    />
  );
}

function RouteList({
  overview,
  mutations,
  selected,
  onSelect,
  onAddLeg,
  onAddOption,
  onInsertStop,
  onEditDates,
  compact,
}: {
  overview: Overview;
  mutations: RouteMutations;
  selected: RouteSelection;
  onSelect: (s: NonNullable<RouteSelection>) => void;
  onAddLeg: (from: string | null, to: string | null) => void;
  onAddOption: (legId: string) => void;
  onInsertStop: (position: number) => void;
  onEditDates: () => void;
  compact: boolean;
}) {
  const toast = useToast();
  const [reordering, setReordering] = useState(false);
  const { trip, stops } = overview;
  const nights = stops.reduce((n, s) => n + s.nights, 0);
  const off = offRouteLegs(overview);

  if (stops.length === 0)
    return (
      <EmptyState
        title="No Stops yet"
        actions={
          <Button variant="primary" icon="add" onClick={() => onInsertStop(0)}>
            Add the first Stop
          </Button>
        }
      >
        Where do you go first after leaving {trip.homeName}? Not sure yet: collect places under Ideas.
      </EmptyState>
    );

  const datesLabel = `Trip dates ${formatDate(trip.startDate)} to ${formatDate(trip.endDate)}: change`;
  const dates = formatDateRange(trip.startDate, trip.endDate);
  return (
    <>
      <header className={styles.routeHead}>
        <div>
          {compact ? (
            <strong>{dates}</strong>
          ) : (
            <button
              type="button"
              className={styles.datesButton}
              aria-label={datesLabel}
              onClick={onEditDates}
            >
              {dates}
              <Icon name="edit_calendar" size={18} />
            </button>
          )}
          <p className={styles.quiet}>
            {separated([
              !compact && plural(overview.days.length, "day"),
              plural(stops.length, "Stop"),
              plural(nights, "night"),
            ])}
          </p>
        </div>
        {compact ? (
          <IconButton icon="edit_calendar" size={24} label={datesLabel} onClick={onEditDates} />
        ) : reordering ? (
          <Button onClick={() => setReordering(false)}>Done</Button>
        ) : (
          <>
            <IconButton
              icon="swap_vert"
              label="Reorder Stops"
              disabledReason={stops.length < 2 ? "There is only one Stop" : undefined}
              onClick={() => setReordering(true)}
            />
            <IconButton icon="add" label="Add Stop" onClick={() => onInsertStop(stops.length)} />
          </>
        )}
      </header>
      {reordering ? (
        <div className={styles.reorder}>
          <SortableList
            label="Stops in order"
            items={stops}
            getId={(s) => s.id}
            getLabel={(s) => destinationName(overview, s.destinationId).name}
            onReorder={(ids, movedId) => {
              const name = stopName(overview, movedId);
              mutations.reorderStops.mutate(ids, {
                onSuccess: ({ undo }) =>
                  toast.undoable(`${name} moved to place ${ids.indexOf(movedId) + 1}`, () =>
                    mutations.undo.mutate(undo),
                  ),
              });
            }}
            renderItem={(stop, { handle }) => (
              <ListRow
                media={
                  <span className={styles.reorderNumber}>
                    <StopNumber stop={stop.number} />
                  </span>
                }
                title={destinationName(overview, stop.destinationId).name}
                trailing={<span className={styles.quiet}>{plural(stop.nights, "night")}</span>}
                handle={handle}
              />
            )}
          />
          <p className={styles.quiet}>
            Each Stop keeps its nights. Legs that no longer connect neighbours are listed below the route.
          </p>
        </div>
      ) : (
        <RouteTimeline
          overview={overview}
          selected={selected}
          onSelect={onSelect}
          onAddLeg={compact ? undefined : onAddLeg}
          onAddOption={compact ? undefined : onAddOption}
        />
      )}
      {off.length > 0 && (
        <DetailSection title="Legs off the route">
          <p className={styles.quiet}>These Legs connect Stops that are no longer next to each other.</p>
          {off.map((leg) => (
            <button
              key={leg.id}
              type="button"
              className={styles.linkButton}
              onClick={() => onSelect({ type: "leg", id: leg.id })}
            >
              {separated([
                `${stopName(overview, leg.fromStopId)} → ${stopName(overview, leg.toStopId)}`,
                leg.selected?.title,
              ])}
            </button>
          ))}
        </DetailSection>
      )}
      {!compact && (
        <div className={styles.total}>
          <div>
            <strong>Trip total</strong>
            <strong>{formatMoney(overview.totals.amount, overview.totals.currency)}</strong>
          </div>
          <p className={styles.quiet}>
            {overview.totals.missingRates.length > 0
              ? `Without ${plural(overview.totals.missingRates.length, "price")} that have no exchange rate yet (${[...new Set(overview.totals.missingRates.map((m) => m.currency))].join(", ")}).`
              : `Stays, selected Leg Options and Visits, in ${overview.totals.currency} at each date's rate.`}
          </p>
        </div>
      )}
    </>
  );
}
