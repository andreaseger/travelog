import { Fragment } from "react";
import type { TripFixes } from "../../data/fixes.ts";
import type { LegOption, RouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import type { LegPlace } from "./forms.tsx";
import { StopoverPart } from "./GoVia.tsx";
import { isSameSpan, LegOptions, type RenderOption, wholeLeg, type Span } from "./LegOptions.tsx";
import { legPlace } from "./legParts.ts";
import { stopName } from "./RouteTimeline.tsx";
import { type OverviewLeg, type OverviewTodo, rideEnds, ridesOfTodo } from "./timeline.ts";

/**
 * How a Leg is travelled: its Leg Options, or, when it goes via Stopovers, those of each ride with the
 * Stopovers between them, after what was chosen for several rides together.
 */
export function LegRides({
  tripId,
  overview,
  leg,
  options,
  loading,
  conflicts,
  fixes,
  mutations,
  renderOption,
}: {
  tripId: string;
  overview: Overview;
  leg: OverviewLeg;
  options: readonly LegOption[];
  loading: boolean;
  /** The Conflicts of this Leg. */
  conflicts: readonly OverviewTodo[];
  fixes: TripFixes;
  mutations: RouteMutations;
  /** Shows a Leg Option in another way than the details do. */
  renderOption?: RenderOption;
}) {
  const ends = [stopName(overview, leg.fromStopId), stopName(overview, leg.toStopId)] as const;
  const route = ends.join(" → ");
  const { stopovers, rides } = leg;
  const fromPlace = legPlace(overview, leg.fromStopId, "from");
  const toPlace = legPlace(overview, leg.toStopId, "to");
  /** Where a ride starts or ends, to book it. */
  const placeAt = (key: string | null, end: "from" | "to"): LegPlace => {
    const stopover = stopovers.find((s) => s.key === key);
    if (!stopover) return end === "from" ? fromPlace : toPlace;
    return { name: stopover.name, timeZone: toPlace.timeZone, date: stopover.date };
  };

  const pathOf = (span: Span) => rideEnds(leg, span, ends).join(" → ");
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
      tripId={tripId}
      legId={leg.id}
      title={title}
      route={pathOf(span)}
      span={stopovers.length ? span : undefined}
      others={stopovers.length ? [wholeLeg, ...spans].map((s) => ({ span: s, route: pathOf(s) })) : []}
      options={optionsFor(span)}
      isConflict={conflicts.some((t) => ridesOfTodo(leg, t).some((ride) => covers(spans, span, ride)))}
      loading={loading}
      from={placeAt(span.from, "from")}
      to={placeAt(span.to, "to")}
      sharedText={sharedText(span)}
      fixes={fixes}
      mutations={mutations}
      renderOption={renderOption}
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
    <>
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
                  leg={leg}
                  stopover={stopover}
                  busy={fixes.busy(`direct:${stopover.key}`)}
                  onDirect={() => fixes.goDirect(leg.id, stopover, route)}
                />
              )}
            </Fragment>
          );
        })}
    </>
  );
}

/** Whether a ride is one of those in `span`. */
function covers(rides: readonly Span[], span: Span, ride: Span) {
  const at = rides.findIndex((r) => isSameSpan(r, ride));
  const first = rides.findIndex((r) => r.from === span.from);
  const last = rides.findIndex((r) => r.to === span.to);
  return first <= at && at <= last;
}
