import { CITY_KM, kmBetween } from "@travelog/domain/rules";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Banner } from "../../components/Banner.tsx";
import { Button } from "../../components/Button.tsx";
import { SectionTitle, StopNumber } from "../../components/Labels.tsx";
import { EmptyState } from "../../components/EmptyState.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Segmented } from "../../components/Segmented.tsx";
import { Sheet } from "../../components/Sheet.tsx";
import { SortableList } from "../../components/SortableList.tsx";
import { useToast } from "../../components/Toast.tsx";
import { cityNearQuery } from "../../data/cities.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { useRouteMutations, type RouteMutations } from "../../data/route.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import { useScriptFonts } from "../../design/fonts.ts";
import { font } from "../../design/tokens.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import type { MapViewProps } from "../../map/index.ts";
import { useIdeaPanel } from "../board/useIdeaPanel.tsx";
import { dayContext } from "../day/context.ts";
import { useReplan } from "../day/useReplan.ts";
import { daysNear, useNearness } from "../nearness.ts";
import { stopLink } from "../stop/links.ts";
import { TripFrame } from "../TripFrame.tsx";
import { NotesEditor, StopForm, type StopPreview } from "./forms.tsx";
import { TripDatesForm } from "./TripDatesForm.tsx";
import { formatDate, formatMoney, plural } from "./format.ts";
import { ideaSections, type AreaGroup } from "./ideaAreas.ts";
import { IdeasPane } from "./IdeasPane.tsx";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { LegDetail } from "./LegDetail.tsx";
import { RouteMap } from "./RouteMap.tsx";
import { RouteTimeline, destinationName, stopName, type RouteSelection } from "./RouteTimeline.tsx";
import { DetailHead, StopDetail } from "./StopDetail.tsx";
import { legRoute, offRouteLegs } from "./timeline.ts";
import { openTodoCount, TodoPanel, TODOS_ID } from "./TodoPanel.tsx";
import styles from "./Route.module.css";
import board from "../board/Board.module.css";
import stopStyles from "../stop/Stop.module.css";
import { SEPARATOR, Separated } from "../../components/Separated.tsx";

export type RouteTab = "route" | "ideas" | "todos" | "notes";

/** What the Route view shows, kept in the URL so it survives a reload and the back button works. */
export type RouteSearch = {
  stop?: string;
  leg?: string;
  /** With `stop`: open this Stay's form to change its dates, or a new one ("new"). */
  stay?: string;
  /** Open the new-Stop form at this 0-based position. */
  add?: number;
  /** With `add`: the area of Ideas the new Stop is for. */
  area?: string;
  /** Open the Trip's dates. */
  dates?: boolean;
  tab?: RouteTab;
  /** Open this Idea's details. */
  idea?: string;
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
    add: Number.isInteger(add) && add >= 0 ? add : undefined,
    area: str(search.area),
    dates: search.dates === true ? true : undefined,
    tab,
    idea: str(search.idea),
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

function LoadedRoute({ tripId, search, setSearch, overview }: RouteViewProps & { overview: Overview }) {
  const isPhone = useIsPhone();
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
  const { query: ideasQuery, ideas, areas } = useNearness(tripId, overview);
  // The Trip's Destinations bring their scripts; before there are any, the Ideas' cities do.
  useScriptFonts(
    [...new Set(ideas.map((i) => i.city?.lang))].filter(
      (lang): lang is keyof typeof font.localScript => !!lang && lang in font.localScript,
    ),
  );
  const [hovered, setHovered] = useState<string | null>(null);
  const [mapShown, setMapShown] = useState(false);
  const [view, setView] = useState<Parameters<NonNullable<MapViewProps["onView"]>>[0] | null>(null);
  const [fitKey, setFitKey] = useState(0);
  // The map reports every move; a search only cares about the rough place, and says so to no one.
  const onView = useCallback<NonNullable<MapViewProps["onView"]>>(({ center, span }) => {
    const next = { center: { lat: tenth(center.lat), lng: tenth(center.lng) }, span: tenth(span) };
    setView((v) =>
      v?.center.lat === next.center.lat && v.center.lng === next.center.lng && v.span === next.span
        ? v
        : next,
    );
  }, []);
  const near = view && view.span <= SEARCH_SPAN ? view.center : null;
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
    stopOf: () => undefined,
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
    if (s.type === "stop" && picked.current === s.id) return void navigate(stopLink(tripId, overview, s.id));
    picked.current = s.type === "stop" ? s.id : undefined;
    select(s);
  };
  const open: OpenRoute = (to) => {
    panel.dismiss();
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

  const conflicts = overview.todos.filter((t) => t.kind === "conflict").length;
  const banner =
    conflicts > 0 ? (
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
        {plural(conflicts, "Conflict")}: planned or booked things don't match the route.
      </Banner>
    ) : undefined;

  const detailProps = { tripId, overview, mutations, onOpen: open, onDeleted: close };
  let detail: React.ReactNode = null;
  let detailTitle = "";
  if (panel.content) {
    detailTitle = panel.title;
    detail = isPhone ? panel.content : panel.pane;
  } else if (search.dates) {
    detailTitle = "Trip dates";
    detail = (
      <div className={styles.pane}>
        {!isPhone && <DetailHead label="Trip dates" onClose={close} />}
        <TripDatesForm overview={overview} mutations={mutations} onDone={close} />
      </div>
    );
  } else if (search.add !== undefined) {
    detailTitle = "New Stop";
    detail = (
      <div className={styles.pane}>
        {!isPhone && <DetailHead label="New Stop" onClose={close} />}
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
    );
  } else if (selected?.type === "stop" && overview.stops.some((s) => s.id === selected.id)) {
    const stop = overview.stops.find((s) => s.id === selected.id)!;
    detailTitle = `Stop ${String(stop.number).padStart(2, "0")}`;
    detail = (
      <StopDetail
        key={stop.id}
        {...detailProps}
        stopId={stop.id}
        onInsertStop={insertStop}
        stay={search.stay}
        editable={!isPhone}
        onClose={isPhone ? undefined : close}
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
        onClose={isPhone ? undefined : close}
      />
    );
  }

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
          fitKey,
          onMapClick: panel.onMapClick,
          onView,
        }}
      />
      {tab === "ideas" && <div className={board.mapTools}>{panel.pinTool}</div>}
    </div>
  );
  const showTab = (next: RouteTab) =>
    setSearch({ ...search, tab: next === "route" && overview.stops.length ? undefined : next });

  if (isPhone) {
    const onIdeas = tab === "ideas";
    const onMap = onIdeas && mapShown;
    const sheet = (
      <Sheet open={detail !== null} onClose={close} title={detailTitle}>
        {detail}
      </Sheet>
    );
    return (
      <TripFrame
        tripId={tripId}
        view="route"
        // Its button leads to the To-dos below the route.
        banner={onIdeas ? undefined : banner}
        list={null}
        phone={{
          tab: "route",
          title: overview.trip.name,
          fullBleed: onMap,
          content: (
            <>
              {!onMap && (
                <div className={styles.phoneTabs}>
                  <Segmented
                    label="Show"
                    value={onIdeas ? "ideas" : "route"}
                    onChange={showTab}
                    options={[
                      { value: "route", label: "Route" },
                      { value: "ideas", label: "Ideas" },
                    ]}
                  />
                </div>
              )}
              {onIdeas ? (
                <>
                  {mapShown ? map : ideasPane}
                  <div className={mapShown ? stopStyles.switchOnMap : stopStyles.switch}>
                    <Button icon={mapShown ? "list" : "map"} onClick={() => setMapShown((m) => !m)}>
                      {mapShown ? "List" : "Map"}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  {routeList}
                  <TodoPanel
                    tripId={tripId}
                    overview={overview}
                    mutations={mutations}
                    onOpen={open}
                    compact
                  />
                </>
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
            <Segmented
              label="Show"
              value={tab}
              onChange={showTab}
              options={[
                { value: "route", label: "Route" },
                { value: "ideas", label: "Ideas" },
                { value: "todos", label: todoCount ? `To-dos ${todoCount}` : "To-dos" },
                { value: "notes", label: "Notes" },
              ]}
            />
          </div>
          {tab === "route" && routeList}
          {tab === "ideas" && ideasPane}
          {tab === "todos" && (
            <TodoPanel tripId={tripId} overview={overview} mutations={mutations} onOpen={open} />
          )}
          {tab === "notes" && (
            <div className={styles.pane}>
              <SectionTitle as="h2">Trip notes</SectionTitle>
              <NotesEditor
                label="Trip notes"
                value={overview.trip.notes}
                busy={mutations.patchTrip.isPending}
                onSave={(notes) => mutations.patchTrip.mutateAsync({ notes })}
              />
            </div>
          )}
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

  return (
    <>
      <div className={styles.pane}>
        <p className={styles.summary}>
          <Separated
            parts={[
              <button
                key="dates"
                type="button"
                className={styles.datesButton}
                aria-label={`Trip dates ${formatDate(trip.startDate)} to ${formatDate(trip.endDate)}: change`}
                onClick={onEditDates}
              >
                <span className={styles.mono}>
                  {formatDate(trip.startDate)} – {formatDate(trip.endDate)}
                </span>
                <Icon name="edit_calendar" size={16} />
              </button>,
              plural(overview.days.length, "day"),
              plural(stops.length, "Stop"),
              plural(nights, "night"),
            ]}
          />
        </p>
        {!compact && (
          <div className={styles.actions}>
            {reordering ? (
              <Button variant="primary" icon="check" onClick={() => setReordering(false)}>
                Done
              </Button>
            ) : (
              <>
                <Button variant="primary" icon="add" onClick={() => onInsertStop(stops.length)}>
                  Add Stop
                </Button>
                <Button icon="swap_vert" onClick={() => setReordering(true)} disabled={stops.length < 2}>
                  Reorder
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      {reordering ? (
        <div className={styles.timeline}>
          <SortableList
            label="Stops in order"
            items={stops}
            getId={(s) => s.id}
            getLabel={(s) => destinationName(overview, s.destinationId).name}
            onReorder={(ids, movedId) => {
              const before = stops.map((s) => s.id);
              const name = stopName(overview, movedId);
              mutations.reorderStops.mutate(ids, {
                onSuccess: () =>
                  toast.undoable(`${name} moved to place ${ids.indexOf(movedId) + 1}`, () =>
                    mutations.reorderStops.mutate(before),
                  ),
              });
            }}
            renderItem={(stop, { handle }) => (
              <div className={styles.reorderRow}>
                <StopNumber stop={stop.number} />
                <span>{destinationName(overview, stop.destinationId).name}</span>
                <span className={`${styles.small} ${styles.muted}`}>{plural(stop.nights, "night")}</span>
                {handle}
              </div>
            )}
          />
          <p className={`${styles.small} ${styles.muted}`}>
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
          compact={compact}
        />
      )}
      {off.length > 0 && (
        <section className={styles.offRoute} aria-label="Legs off the route">
          <SectionTitle as="h3">Legs off the route</SectionTitle>
          <p className={`${styles.small} ${styles.muted}`}>
            These Legs connect Stops that are no longer next to each other.
          </p>
          {off.map((leg) => (
            <button
              key={leg.id}
              type="button"
              className={styles.linkButton}
              onClick={() => onSelect({ type: "leg", id: leg.id })}
            >
              {stopName(overview, leg.fromStopId)} → {stopName(overview, leg.toStopId)}
              {leg.selected && `${SEPARATOR}${leg.selected.title}`}
            </button>
          ))}
        </section>
      )}
      {!compact && (
        <div className={styles.footer}>
          <div className={styles.totalLine}>
            <strong>Trip total</strong>
            <span className={styles.mono}>
              {formatMoney(overview.totals.amount, overview.totals.currency)}
            </span>
          </div>
          <span className={`${styles.small} ${styles.muted}`}>
            {overview.totals.missingRates.length > 0
              ? `Without ${plural(overview.totals.missingRates.length, "price")} that have no exchange rate yet (${[...new Set(overview.totals.missingRates.map((m) => m.currency))].join(", ")}).`
              : `Stays, selected Leg Options and Visits, in ${overview.totals.currency} at each date's rate.`}
          </span>
        </div>
      )}
    </>
  );
}
