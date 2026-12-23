import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { DetailHead, Details, Icon, separated } from "../../components/index.ts";
import { useTripFixes } from "../../data/fixes.ts";
import { legQuery, type RouteMutations } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { NotesEditor } from "../NotesEditor.tsx";
import { formatDate } from "./format.ts";
import type { OpenRoute } from "./GeneratedTodo.tsx";
import { GoVia } from "./GoVia.tsx";
import { LegRides } from "./LegRides.tsx";
import { LEG_NOTES_HINT } from "./legParts.ts";
import { stopName } from "./RouteTimeline.tsx";
import { clockWords, legClock, legRoute, todoOwner } from "./timeline.ts";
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
  const generated = overview.todos.filter((t) => {
    const owner = todoOwner(overview, t);
    return owner?.type === "leg" && owner.id === legId;
  });
  const travelDate = summary.selected?.segments[0]?.departDate ?? summary.stopovers[0]?.date;
  return (
    <Details>
      <DetailHead
        kind={separated(["Leg", travelDate && formatDate(travelDate)])}
        title={legRoute(summary, ends)}
        meta={clockWords(legClock(overview, summary)) || undefined}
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

      <LegRides
        tripId={tripId}
        overview={overview}
        leg={summary}
        options={leg.data?.options ?? []}
        loading={leg.isPending}
        conflicts={generated.filter((t) => t.kind === "conflict")}
        fixes={fixes}
        mutations={mutations}
      />

      {summary.fromStopId && summary.toStopId && (
        <GoVia
          key={summary.stopovers.length}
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
