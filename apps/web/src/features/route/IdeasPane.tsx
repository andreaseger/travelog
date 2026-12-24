import { useState } from "react";
import { Button, EmptyState, Loading, Menu, SectionTitle, type MenuItem } from "../../components/index.ts";
import { useDestination, type Idea } from "../../data/board.ts";
import type { Overview } from "../../data/trip.ts";
import type { LatLng } from "../../map/index.ts";
import { DeleteDestination, DestinationNotes, DestinationTodos } from "../board/BoardSections.tsx";
import { IdeaFold } from "../board/IdeaFold.tsx";
import { FilterHead, IdeaRows } from "../board/IdeaList.tsx";
import { byPriority, filterIdeas, noFilter, type IdeaFilter } from "../board/logic.ts";
import type { IdeaPanel } from "../board/useIdeaPanel.tsx";
import type { useReplan } from "../day/useReplan.ts";
import { ideaLocalName } from "../localName.ts";
import { daysNear, destinationOfStop, whereIs, type Nearness } from "../nearness.ts";
import { SuggestIdeas } from "../suggestions/SuggestIdeas.tsx";
import { AddPlaceField } from "../stop/AddPlaceField.tsx";
import { ideaSections, placeText, planFrom, stopPosition, type AreaGroup } from "./ideaAreas.ts";
import stopStyles from "../stop/Stop.module.css";

/** Areas opened by themselves while no Stop covers them, as long as they are this small. */
const OPEN_IDEAS = 4;

/**
 * Every Idea of the Trip by area, on the Route level: first the areas no Stop reaches, which still
 * need a decision, then what is near a Stop, then the Stops' own Ideas, folded. This is where a Trip
 * without a route starts.
 */
export function IdeasPane({
  tripId,
  overview,
  ideas,
  areas,
  status,
  panel,
  replan,
  near,
  selectedId,
  hoveredId,
  onHover,
  onMakeStop,
  onPlanFrom,
}: {
  tripId: string;
  overview: Overview;
  ideas: readonly Idea[];
  areas: Nearness["areas"];
  status: "ready" | "loading" | "missing";
  panel: IdeaPanel;
  replan: ReturnType<typeof useReplan>;
  /** Where the search looks first; null for everywhere. */
  near: LatLng | null;
  selectedId: string | null;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  /** Opens the New Stop form at a position, for an area if given. */
  onMakeStop: (position: number, area?: string) => void;
  onPlanFrom: (stopId: string) => void;
}) {
  const [filter, setFilter] = useState<IdeaFilter>(noFilter);
  const sections = ideaSections(overview, ideas, areas);
  const hasStops = overview.stops.length > 0;
  const shown = (list: readonly Idea[]) => byPriority(filterIdeas(list, filter));
  const filtering = filter !== noFilter && filterIdeas(ideas, filter).length < ideas.length;

  const rows = (label: string, list: readonly Idea[], days: Overview["days"]) => (
    <IdeaRows
      label={label}
      ideas={list}
      localOf={(idea) => ideaLocalName(overview, idea)}
      day={undefined}
      days={days}
      selectedId={panel.editing ? null : selectedId}
      hoveredId={hoveredId}
      onSelect={(id) => (selectedId === id && !panel.editing ? panel.close() : panel.open(id))}
      onHover={onHover}
      onAdd={(idea, date) => replan.planFor(idea, null, date)}
    />
  );
  const folds = (groups: readonly AreaGroup[], open: (group: AreaGroup) => boolean) =>
    groups.flatMap((group) => {
      const { area, place, ideas: all } = group;
      const list = shown(all);
      if (!list.length && filtering) return [];
      const own = place.kind === "in" ? overview.stops.find((s) => s.id === place.stopId) : undefined;
      const from = overview.stops.find((s) => s.id === planFrom(place));
      const fromName = from && destinationOfStop(overview, from).name;
      const city = all[0]?.city?.name;
      const text = placeText(overview, place) ?? (city !== area.name ? city : undefined);
      const unvisited =
        area.destinationId !== null && !overview.stops.some((s) => s.destinationId === area.destinationId);
      const makeStop = () => onMakeStop(stopPosition(overview, place), area.key);
      // The next step while there is no route; later something you do now and then.
      const asButton = !hasStops && place.kind !== "in";
      const menu: MenuItem[] =
        hasStops && place.kind !== "in"
          ? [{ id: "stop", label: "Make it a Stop", icon: "add_location_alt", onSelect: makeStop }]
          : [];
      return (
        <IdeaFold
          key={area.key}
          title={area.name}
          stop={own?.number}
          meta={own && fromName === area.name ? undefined : text}
          ideas={list}
          defaultOpen={open(group)}
          menu={menu.length > 0 && <Menu label={`More for ${area.name}`} items={menu} />}
          actions={
            (asButton || from) && (
              <>
                {asButton && (
                  <Button icon="add_location_alt" aria-label={`Make ${area.name} a Stop`} onClick={makeStop}>
                    Make it a Stop
                  </Button>
                )}
                {from && (
                  <Button
                    variant="text"
                    icon="arrow_forward"
                    aria-label={`Plan ${area.name} from ${fromName}`}
                    onClick={() => onPlanFrom(from.id)}
                  >
                    Plan from {fromName}
                  </Button>
                )}
              </>
            )
          }
        >
          {list.length > 0 && rows(`Ideas in ${area.name}`, list, daysNear(overview, area))}
          {unvisited && (
            <Unvisited tripId={tripId} overview={overview} id={area.destinationId!} ideas={all} />
          )}
        </IdeaFold>
      );
    });
  const section = (title: string, content: React.ReactNode[], note?: string) =>
    content.length > 0 && (
      <section className={stopStyles.section} aria-label={title}>
        <div className={stopStyles.sectionHead}>
          <SectionTitle as="h2">{title}</SectionTitle>
        </div>
        {note && <p className={stopStyles.empty}>{note}</p>}
        {content}
      </section>
    );

  // One named after its only Idea says it all closed.
  const small = ({ area, ideas }: AreaGroup) =>
    ideas.length > 0 && ideas.length <= OPEN_IDEAS && ideas[0]!.name !== area.name;
  const placeless = shown(sections.placeless);
  const nothing = !ideas.length && !sections.open.length;
  return (
    <div className={stopStyles.pane}>
      <div className={stopStyles.field}>
        <AddPlaceField
          localOf={(idea) => ideaLocalName(overview, idea)}
          label="Find or add a place"
          ideas={ideas}
          where={(idea) => whereIs(idea, areas)}
          days={[]}
          day={undefined}
          near={near}
          onAddIdea={() => {}}
          onAddNew={panel.addNew}
          onShow={(idea) => panel.open(idea.id)}
          onForm={(start) => panel.openNew(start)}
        />
      </div>
      {status !== "ready" ? (
        status === "loading" ? (
          <Loading label="Loading the Ideas…" />
        ) : (
          <p className={stopStyles.empty}>
            The Ideas weren't saved for offline use. They load when you're back online.
          </p>
        )
      ) : nothing ? (
        <EmptyState
          title={hasStops ? "No Ideas yet" : "Where would you like to go?"}
          actions={
            !hasStops && (
              <Button variant="primary" icon="add" onClick={() => onMakeStop(0)}>
                Add the first Stop
              </Button>
            )
          }
        >
          {hasStops
            ? "Collect places anywhere on your way. Each Stop shows the ones around it."
            : "Collect places here before you know the route: they show on the map, and an area becomes a Stop when you're ready. Or start with a Stop."}
        </EmptyState>
      ) : (
        <>
          <FilterHead
            title="Ideas"
            count={
              filtering ? `${filterIdeas(ideas, filter).length} of ${ideas.length}` : String(ideas.length)
            }
            ideas={ideas}
            filter={filter}
            onFilter={setFilter}
          />
          {filtering && !filterIdeas(ideas, filter).length && (
            <p className={stopStyles.empty}>No Idea matches the filter.</p>
          )}
          {!hasStops && (
            <div className={stopStyles.field}>
              <Button variant="primary" icon="add" onClick={() => onMakeStop(0)}>
                Add the first Stop
              </Button>
            </div>
          )}
          {section(hasStops ? "Not near a Stop" : "By area", folds(sections.open, small))}
          {section(
            "Near a Stop",
            folds(sections.near, () => false),
          )}
          {section(
            "In your Stops",
            folds(sections.inStops, () => false),
          )}
          {section(
            "Without a place",
            placeless.length
              ? [
                  <div key="rows">
                    {rows("Ideas without a place", placeless, hasStops ? overview.days : [])}
                  </div>,
                ]
              : [],
          )}
        </>
      )}
    </div>
  );
}

/** What a Destination without a Stop has besides Ideas; a Stop's own is in the Stop view. */
function Unvisited({
  tripId,
  overview,
  id,
  ideas,
}: {
  tripId: string;
  overview: Overview;
  id: string;
  ideas: readonly Idea[];
}) {
  const destination = useDestination(tripId, id).data;
  if (!destination) return null;
  return (
    <>
      <SuggestIdeas tripId={tripId} destination={destination} />
      <DestinationNotes tripId={tripId} destination={destination} />
      <DestinationTodos tripId={tripId} destination={destination} ideas={ideas} />
      <DeleteDestination tripId={tripId} destination={destination} overview={overview} />
    </>
  );
}
