import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useDayPlan } from "../../data/day.ts";
import { MapView } from "../../map/index.ts";
import { mapFallback } from "../route/RouteMap.tsx";
import { dayLink, stopLink } from "../stop/links.ts";
import { ScopeRow } from "../stop/ScopeRow.tsx";
import { TripFrame } from "../TripFrame.tsx";
import type { DayContext } from "./context.ts";
import { DayPane } from "./DayPane.tsx";
import { isEntry, nowMinutes, pickNextUp } from "./plan.ts";
import { planMapData } from "./planMap.ts";
import { useDayActions } from "./useDayActions.tsx";
import { VisitDetail } from "./VisitDetail.tsx";
import board from "../board/Board.module.css";

/**
 * A day outside every Stop on bigger screens: at Home before the first or after the last Stop, or
 * a gap in the route. It has a Day Plan (a flight home, Visits left behind) but no Ideas of its own.
 */
export function HomeDay({ ctx }: { ctx: DayContext }) {
  const { tripId, date, overview } = ctx;
  const navigate = useNavigate();
  const query = useDayPlan(tripId, date);
  const plan = query.data;
  const actions = useDayActions(ctx, plan);
  const [picked, setPicked] = useState<{ date: string; key: string; hop?: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const visit = plan?.items.filter(isEntry).find((i) => picked?.date === date && i.key === picked.key);
  const nextUp = plan && date === ctx.today ? pickNextUp(plan.items, nowMinutes(ctx.timeZone)) : null;
  const { markers, lines } = planMapData(plan?.items ?? [], () => ctx.stopNumber, nextUp?.key);

  return (
    <TripFrame
      tripId={tripId}
      view="stop"
      crumbs={[{ label: ctx.dayName(date).split(" · ")[0]! }]}
      subBar={
        <ScopeRow
          overview={overview}
          days={ctx.stopDays}
          today={ctx.today}
          day={date}
          onScope={(day) => day && void navigate(dayLink(tripId, overview, day))}
          onStop={(id) => void navigate(stopLink(tripId, overview, id))}
          dragging={dragging}
        />
      }
      listLabel="Day"
      list={
        <div className={board.pane}>
          <DayPane
            ctx={ctx}
            query={query}
            actions={actions}
            nextUpKey={nextUp?.key}
            selectedId={visit?.key ?? null}
            onSelect={(key, hop) => setPicked(visit?.key === key && !hop ? null : { date, key, hop })}
            onDragChange={setDragging}
          />
          {actions.overlays}
        </div>
      }
      map={
        <MapView
          label={`Map of ${ctx.dayName(date)}`}
          markers={markers}
          lines={lines}
          fitKey={date}
          fallback={mapFallback(overview)}
          selectedId={visit?.key ?? null}
          onMarkerClick={(id) => !id.startsWith("stay:") && setPicked({ date, key: id })}
        />
      }
      detail={
        plan &&
        visit?.entry.idea && (
          <VisitDetail
            key={visit.key}
            item={visit}
            plan={plan}
            ctx={ctx}
            actions={actions}
            focusHop={picked?.hop}
            onClose={() => setPicked(null)}
          />
        )
      }
    />
  );
}
