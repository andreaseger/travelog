import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Banner } from "../../components/Banner.tsx";
import { Button } from "../../components/Button.tsx";
import { LabelTab, StopCode } from "../../components/Chip.tsx";
import { EmptyState } from "../../components/EmptyState.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Segmented } from "../../components/Segmented.tsx";
import { Sheet } from "../../components/Sheet.tsx";
import { SortableList } from "../../components/SortableList.tsx";
import { useToast } from "../../components/Toast.tsx";
import { useRouteMutations, type RouteMutations } from "../../data/route.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { stopLink } from "../stop/links.ts";
import { TripFrame } from "../TripFrame.tsx";
import { NotesEditor, StopForm, type StopPreview } from "./forms.tsx";
import { TripDatesForm } from "./TripDatesForm.tsx";
import { formatDate, formatMoney, plural } from "./format.ts";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { LegDetail } from "./LegDetail.tsx";
import { RouteMap } from "./RouteMap.tsx";
import { RouteTimeline, destinationName, stopName, type RouteSelection } from "./RouteTimeline.tsx";
import { DetailHead, StopDetail } from "./StopDetail.tsx";
import { offRouteLegs } from "./timeline.ts";
import { openTodoCount, TodoPanel, TODOS_ID } from "./TodoPanel.tsx";
import styles from "./Route.module.css";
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
    search.tab === "ideas" || search.tab === "todos" || search.tab === "notes" ? search.tab : undefined;
  return {
    stop: str(search.stop),
    leg: str(search.leg),
    stay: str(search.stay),
    add: Number.isInteger(add) && add >= 0 ? add : undefined,
    dates: search.dates === true ? true : undefined,
    tab,
    idea: str(search.idea),
  };
}

export function RouteView({
  tripId,
  search,
  setSearch,
}: {
  tripId: string;
  search: RouteSearch;
  setSearch: (next: RouteSearch) => void;
}) {
  const overview = useOverview(tripId).data;
  const isPhone = useIsPhone();
  const mutations = useRouteMutations(tripId);
  // The New Stop's place, pinned on the Route map until it is saved or the form closes.
  const [preview, setPreview] = useState<StopPreview | null>(null);
  const navigate = useNavigate();
  const picked = useRef(search.stop);
  useEffect(() => {
    picked.current = search.stop;
  }, [search.stop]);
  if (!overview) return null;

  const tab = search.tab ?? "route";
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
    if (s.type === "stop" && picked.current === s.id) return void navigate(stopLink(tripId, overview, s.id));
    picked.current = s.type === "stop" ? s.id : undefined;
    select(s);
  };
  const open: OpenRoute = (to) => setSearch({ tab: search.tab, ...to });
  const close = () => open({});
  const insertStop = (position: number) => setSearch({ tab: search.tab, add: position });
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
        tone="conflict"
        action={
          (isPhone || tab !== "todos") && (
            <Button
              variant="quiet"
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
  if (search.dates) {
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
        <StopForm
          overview={overview}
          position={Math.min(search.add, overview.stops.length)}
          mutations={mutations}
          onDone={(id) => setSearch({ tab: search.tab, stop: id })}
          onCancel={close}
          onPreview={setPreview}
          showMap={isPhone}
        />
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
    detailTitle = `${stopName(overview, leg.fromStopId)} → ${stopName(overview, leg.toStopId)}`;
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

  if (isPhone) {
    return (
      <TripFrame
        tripId={tripId}
        view="route"
        banner={banner}
        list={null}
        phone={{
          tab: "route",
          title: overview.trip.name,
          content: (
            <>
              {routeList}
              <TodoPanel tripId={tripId} overview={overview} mutations={mutations} onOpen={open} compact />
              <Sheet open={detail !== null} onClose={close} title={detailTitle}>
                {detail}
              </Sheet>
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
              onChange={(next) => setSearch({ ...search, tab: next === "route" ? undefined : next })}
              options={[
                { value: "route", label: "Route" },
                { value: "todos", label: todoCount ? `To-dos ${todoCount}` : "To-dos" },
                { value: "notes", label: "Notes" },
              ]}
            />
          </div>
          {tab === "route" && routeList}
          {tab === "todos" && (
            <TodoPanel tripId={tripId} overview={overview} mutations={mutations} onOpen={open} />
          )}
          {tab === "notes" && (
            <div className={styles.pane}>
              <LabelTab as="h2">Trip notes</LabelTab>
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
      map={
        <RouteMap
          overview={overview}
          selected={selected}
          onSelect={pick}
          preview={search.add !== undefined ? preview : null}
        />
      }
      detail={detail ?? undefined}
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
        icon="route"
        title="No Stops yet"
        actions={
          <Button variant="primary" icon="add" onClick={() => onInsertStop(0)}>
            Add the first Stop
          </Button>
        }
      >
        Where do you go first after leaving {trip.homeName}?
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
                <StopCode stop={stop.number} />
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
          <LabelTab as="h3">Legs off the route</LabelTab>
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
            <span className={styles.mono}>{formatMoney(overview.totals.eur, "EUR")}</span>
          </div>
          <span className={`${styles.small} ${styles.muted}`}>
            {overview.totals.missingRates.length > 0
              ? `Without ${plural(overview.totals.missingRates.length, "price")} that have no exchange rate yet (${[...new Set(overview.totals.missingRates.map((m) => m.currency))].join(", ")}).`
              : "Stays, selected Leg Options and Visits, in EUR at each date's rate."}
          </span>
        </div>
      )}
    </>
  );
}
