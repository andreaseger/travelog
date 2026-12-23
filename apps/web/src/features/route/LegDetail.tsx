import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment } from "react";
import { DetailHead, Details, Icon, separated } from "../../components/index.ts";
import { useTripFixes } from "../../data/fixes.ts";
import { legQuery, type LegOption, type RouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { NotesEditor } from "../NotesEditor.tsx";
import type { LegPlace } from "./forms.tsx";
import { formatDate } from "./format.ts";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { GoVia, StopoverPart } from "./GoVia.tsx";
import { isSameSpan, LegOptions, wholeLeg, type Span } from "./LegOptions.tsx";
import { LEG_NOTES_HINT, legPlace } from "./legParts.ts";
import { stopName } from "./RouteTimeline.tsx";
import { legRoute, rideEnds, ridesOfTodo, todoOwner } from "./timeline.ts";
import { LinkedTodos } from "./TodoPanel.tsx";
import styles from "./Route.module.css";

/**
 * A Leg in the detail pane or the phone's sheet: its Leg Options, or, when it goes via Stopovers,
 * those of each ride with the Stopovers between them; where else it could go via; and its notes.
 * Everything else (several Segments, platforms) is on the Leg's All details page.
 */
export function LegDetail({
  tripId,
  overview,
  legId,
  mutations,
  onOpen,
  onClose,
}: {
  tripId: string;
  overview: Overview;
  legId: string;
  mutations: RouteMutations;
  onOpen: OpenRoute;
  onClose?: () => void;
}) {
  const leg = useQuery(legQuery(tripId, legId));
  const fixes = useTripFixes(tripId);
  const summary = overview.legs.find((l) => l.id === legId);
  if (!summary) return null;

  const ends = [stopName(overview, summary.fromStopId), stopName(overview, summary.toStopId)] as const;
  const route = ends.join(" → ");
  const { stopovers, rides } = summary;
  const options = leg.data?.options ?? [];
  const generated = overview.todos.filter((t) => {
    const owner = todoOwner(overview, t);
    return owner?.type === "leg" && owner.id === legId;
  });
  const conflicts = generated.filter((t) => t.kind === "conflict");
  const travelDate = summary.selected?.segments[0]?.departDate ?? stopovers[0]?.date;
  const fromPlace = legPlace(overview, summary.fromStopId, "from");
  const toPlace = legPlace(overview, summary.toStopId, "to");
  /** Where a ride starts or ends, to book it. */
  const placeAt = (key: string | null, end: "from" | "to"): LegPlace => {
    const stopover = stopovers.find((s) => s.key === key);
    if (!stopover) return end === "from" ? fromPlace : toPlace;
    return { name: stopover.name, timeZone: toPlace.timeZone, date: stopover.date };
  };

  const pathOf = (span: Span) => rideEnds(summary, span, ends).join(" → ");
  const spans: Span[] = rides.map(({ from, to }) => ({ from, to }));
  /** The rides an option is for: the ids of stored Stopovers are their keys. */
  const spanOf = (option: LegOption): Span => {
    const known = (id: string | null) => (stopovers.some((s) => s.key === id) ? id : null);
    return { from: known(option.fromStopoverId), to: known(option.toStopoverId) };
  };
  /** "By JR Special Rapid, chosen for the whole Leg", for a ride that is part of more. */
  const sharedText = (span: Span) => {
    const ride = rides.find((r) => isSameSpan(r, span) && r.shared);
    const option = ride && options.find((o) => o.id === ride.optionId);
    if (!option) return null;
    const all = spanOf(option);
    return `By ${option.title}, chosen for ${isSameSpan(all, wholeLeg) ? "the whole Leg" : pathOf(all)}.`;
  };
  const optionsFor = (span: Span) => options.filter((o) => isSameSpan(spanOf(o), span));
  const group = (span: Span, title?: string) => (
    <LegOptions
      key={`${span.from} ${span.to}`}
      legId={legId}
      title={title}
      route={pathOf(span)}
      span={stopovers.length ? span : undefined}
      others={stopovers.length ? [wholeLeg, ...spans].map((s) => ({ span: s, route: pathOf(s) })) : []}
      options={optionsFor(span)}
      isConflict={conflicts.some((t) => ridesOfTodo(summary, t).some((ride) => covers(spans, span, ride)))}
      loading={leg.isPending}
      from={placeAt(span.from, "from")}
      to={placeAt(span.to, "to")}
      sharedText={sharedText(span)}
      fixes={fixes}
      mutations={mutations}
    />
  );
  /** What was chosen for several rides together: usually for the whole Leg, before it had a Stopover. */
  const shared = stopovers.length
    ? options
        .map(spanOf)
        .filter((span) => !spans.some((s) => isSameSpan(s, span)))
        .filter((span, i, all) => all.findIndex((s) => isSameSpan(s, span)) === i)
    : [];

  return (
    <Details>
      <DetailHead
        kind={separated(["Leg", travelDate && formatDate(travelDate)])}
        title={legRoute(summary, ends)}
        onClose={onClose}
      />
      <LinkedTodos
        tripId={tripId}
        overview={overview}
        mutations={mutations}
        generated={generated}
        linkIds={[legId]}
        onOpen={onOpen}
      />

      {stopovers.length === 0 && group(wholeLeg)}
      {shared.map((span) => group(span, isSameSpan(span, wholeLeg) ? "Whole Leg" : pathOf(span)))}
      {stopovers.length > 0 &&
        spans.map((span, i) => {
          const stopover = stopovers[i];
          return (
            <Fragment key={span.from ?? "start"}>
              {group(span, pathOf(span))}
              {stopover && (
                <StopoverPart
                  tripId={tripId}
                  overview={overview}
                  leg={summary}
                  stopover={stopover}
                  busy={fixes.busy(`direct:${stopover.key}`)}
                  onDirect={() => fixes.goDirect(legId, stopover, route)}
                />
              )}
            </Fragment>
          );
        })}

      {summary.fromStopId && summary.toStopId && (
        <GoVia
          key={stopovers.length}
          tripId={tripId}
          overview={overview}
          leg={summary}
          fixes={fixes}
          route={route}
        />
      )}

      <NotesEditor
        label="Notes about this Leg"
        value={summary.notes}
        hint={LEG_NOTES_HINT}
        busy={mutations.updateLeg.isPending}
        onSave={(notes) => mutations.updateLeg.mutateAsync({ id: legId, notes })}
      />

      <div className={styles.legFoot}>
        <Link to="/trips/$tripId/legs/$legId" params={{ tripId, legId }} className={styles.allDetails}>
          All details
          <Icon name="arrow_forward" size={20} />
        </Link>
      </div>
    </Details>
  );
}

/** Whether a ride is one of those in `span`. */
function covers(rides: readonly Span[], span: Span, ride: Span) {
  const at = rides.findIndex((r) => isSameSpan(r, ride));
  const first = rides.findIndex((r) => r.from === span.from);
  const last = rides.findIndex((r) => r.to === span.to);
  return first <= at && at <= last;
}
