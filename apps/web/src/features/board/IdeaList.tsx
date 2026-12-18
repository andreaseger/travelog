import { Link } from "@tanstack/react-router";
import {
  Button,
  EmptyState,
  FilterChip,
  ListRow,
  Pictogram,
  PlaceName,
  PriorityChip,
  StopCode,
  TextField,
  type IdeaCategory,
  type Priority,
} from "../../components/index.ts";
import type { DestinationDetail, Idea } from "../../data/board.ts";
import type { Overview } from "../../data/trip.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { AddToDayMenu, dayName } from "./AddToDay.tsx";
import {
  categoryLabels,
  filterCounts,
  filterIdeas,
  formatDuration,
  hasPlace,
  isFiltered,
  noFilter,
  priorityLabels,
  shortDate,
  toggle,
  type BoardDay,
  type IdeaFilter,
} from "./logic.ts";
import styles from "./Board.module.css";
import { Separated, separated } from "../../components/Separated.tsx";

/** The Stop number an Idea's Visits belong to (its first Visit), for the pictogram's colour. */
export function ideaStop(idea: Idea, overview: Overview): number | undefined {
  const first = idea.visits[0];
  if (!first) return undefined;
  const day = overview.days.find((d) => d.date === first.date);
  const stopId = day?.stopIds.at(-1);
  return overview.stops.find((s) => s.id === stopId)?.number;
}

/** Name and local script, the Stop dates and the Day Trips planned from here. */
export function BoardHeader({
  tripId,
  destination,
  overview,
}: {
  tripId: string;
  destination: DestinationDetail;
  overview: Overview;
}) {
  const stops = overview.stops.filter((s) => s.destinationId === destination.id);
  const base = overview.destinations.find((d) => d.id === destination.baseDestinationId);
  const dayOf = (date: string) => overview.days.find((d) => d.date === date)?.dayNumber;
  return (
    <header className={styles.header}>
      <div className={styles.titleLine}>
        {stops.map((s) => (
          <StopCode key={s.id} stop={s.number} size="m" />
        ))}
        <h1 className={styles.title}>
          {destination.name}
          {destination.localName && (
            <>
              {" "}
              <span lang={destination.lang ?? undefined} className={styles.local}>
                {destination.localName}
              </span>
            </>
          )}
        </h1>
      </div>
      {stops.map((s) => (
        <p key={s.id} className={styles.meta}>
          {separated([
            `Days ${dayOf(s.arriveDate)}–${dayOf(s.departDate)}`,
            `${shortDate(s.arriveDate)} – ${shortDate(s.departDate)}`,
            `${s.nights} ${s.nights === 1 ? "night" : "nights"}`,
          ])}
        </p>
      ))}
      {base && (
        <p className={styles.dayTrips}>
          Day Trip from{" "}
          <Link to="/trips/$tripId/board/$destinationId" params={{ tripId, destinationId: base.id }}>
            {base.name}
          </Link>
        </p>
      )}
      {destination.dayTrips.length > 0 && (
        <p className={styles.dayTrips}>
          Also from here:{" "}
          <Separated
            parts={destination.dayTrips.map((d) => (
              <Link
                key={d.id}
                to="/trips/$tripId/board/$destinationId"
                params={{ tripId, destinationId: d.id }}
              >
                {d.name}
              </Link>
            ))}
          />
        </p>
      )}
    </header>
  );
}

const priorities: Priority[] = ["must", "want", "maybe"];

/** Search box and filter chips with counts. */
export function IdeaFilters({
  ideas,
  filter,
  onChange,
  destinationName,
}: {
  ideas: readonly Idea[];
  filter: IdeaFilter;
  onChange: (filter: IdeaFilter) => void;
  destinationName: string;
}) {
  const counts = filterCounts(ideas, filter);
  const categories = Object.keys(categoryLabels).filter(
    (c) => counts.categories[c as IdeaCategory] || filter.categories.includes(c as IdeaCategory),
  ) as IdeaCategory[];
  return (
    <div className={styles.tools}>
      <TextField
        label={`Search Ideas in ${destinationName}`}
        type="search"
        icon="search"
        value={filter.query}
        onChange={(event) => onChange({ ...filter, query: event.target.value })}
      />
      <fieldset className={styles.chips} aria-label="Priority and schedule">
        {priorities.map((p) => (
          <FilterChip
            key={p}
            label={priorityLabels[p]}
            count={counts.priorities[p]}
            pressed={filter.priorities.includes(p)}
            onClick={() => onChange({ ...filter, priorities: toggle(filter.priorities, p) })}
          />
        ))}
        <FilterChip
          label="Unscheduled"
          icon="event_busy"
          count={counts.unscheduled}
          pressed={filter.unscheduled}
          onClick={() => onChange({ ...filter, unscheduled: !filter.unscheduled })}
        />
        <FilterChip
          label="No place"
          icon="location_off"
          count={counts.noPlace}
          pressed={filter.noPlace}
          onClick={() => onChange({ ...filter, noPlace: !filter.noPlace })}
        />
      </fieldset>
      {categories.length > 1 && (
        <fieldset className={styles.chips} aria-label="Category">
          {categories.map((c) => (
            <FilterChip
              key={c}
              label={categoryLabels[c]}
              icon={ideaCategoryIcons[c]}
              count={counts.categories[c] ?? 0}
              pressed={filter.categories.includes(c)}
              onClick={() => onChange({ ...filter, categories: toggle(filter.categories, c) })}
            />
          ))}
        </fieldset>
      )}
    </div>
  );
}

function VisitBadges({ idea }: { idea: Idea }) {
  return (
    <span className={styles.badges}>
      {idea.visits.map((v) => (
        <span
          key={v.entryId}
          className={`${styles.badge} ${v.status === "done" ? styles.badgeDone : ""} ${v.status === "skipped" ? styles.badgeSkipped : ""}`}
          title={`${dayName(v)}${v.status === "planned" ? "" : ` · ${v.status}`}`}
          aria-label={`${dayName(v)}${v.status === "planned" ? "" : `, ${v.status}`}`}
        >
          {v.dayNumber === null ? shortDate(v.date) : `D${v.dayNumber}`}
        </span>
      ))}
    </span>
  );
}

export type IdeaRowsProps = {
  ideas: readonly Idea[];
  overview: Overview;
  lang: string | null;
  days: readonly BoardDay[];
  selectedId: string | null;
  hoveredId: string | null;
  filter: IdeaFilter;
  onFilterChange: (filter: IdeaFilter) => void;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onAddToDay: (idea: Idea, day: BoardDay) => void;
  onAddIdea: () => void;
};

/** The Idea rows: pictogram in the Stop colour once scheduled, name, duration, Visit badges, priority. */
export function IdeaRows({
  ideas,
  overview,
  lang,
  days,
  selectedId,
  hoveredId,
  filter,
  onFilterChange,
  onSelect,
  onHover,
  onAddToDay,
  onAddIdea,
}: IdeaRowsProps) {
  const shown = filterIdeas(ideas, filter);
  if (!ideas.length)
    return (
      <EmptyState
        icon="lightbulb"
        title="No Ideas here yet"
        actions={
          <Button icon="add" onClick={onAddIdea}>
            Add an Idea
          </Button>
        }
      >
        Collect what you might do here, long before choosing days.
      </EmptyState>
    );
  return (
    <div className={styles.section}>
      <div className={styles.filterSummary}>
        <span className={`${styles.muted} ${styles.small}`} aria-live="polite">
          {separated([
            isFiltered(filter) ? `${shown.length} of ${ideas.length} Ideas` : `${ideas.length} Ideas`,
            `${ideas.filter((i) => i.visits.length).length} scheduled`,
          ])}
        </span>
        {isFiltered(filter) && (
          <Button variant="quiet" onClick={() => onFilterChange(noFilter)}>
            Clear filters
          </Button>
        )}
      </div>
      <ul className={styles.rows} aria-label="Ideas">
        {shown.map((idea) => {
          const stop = ideaStop(idea, overview);
          return (
            <li key={idea.id} onPointerEnter={() => onHover(idea.id)} onPointerLeave={() => onHover(null)}>
              <ListRow
                className={hoveredId === idea.id ? styles.hovered : undefined}
                media={<Pictogram category={idea.category} stop={stop} />}
                title={
                  <PlaceName
                    name={idea.name}
                    local={idea.localName ? { text: idea.localName, lang: lang ?? "" } : undefined}
                  />
                }
                meta={separated([
                  formatDuration(idea.durationMin),
                  categoryLabels[idea.category],
                  !hasPlace(idea) && "No place",
                ])}
                selected={selectedId === idea.id}
                onSelect={() => onSelect(idea.id)}
                trailing={
                  <span className={styles.trailing}>
                    {idea.visits.length ? (
                      <VisitBadges idea={idea} />
                    ) : (
                      <AddToDayMenu idea={idea} days={days} onAdd={(day) => onAddToDay(idea, day)} />
                    )}
                    <PriorityChip priority={idea.priority} size="s" />
                  </span>
                }
              />
            </li>
          );
        })}
      </ul>
      {!shown.length && <p className={`${styles.muted} ${styles.small}`}>No Idea matches these filters.</p>}
    </div>
  );
}
