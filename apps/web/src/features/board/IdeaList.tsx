import { useState, type ReactNode } from "react";
import {
  Button,
  FilterChip,
  ListRow,
  Pictogram,
  PlaceName,
  PriorityChip,
  separated,
  type IdeaCategory,
  type Priority,
} from "../../components/index.ts";
import type { Idea } from "../../data/board.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { IDEA_TYPE } from "../day/DayPane.tsx";
import { AddToDayButton, dayName } from "./AddToDay.tsx";
import {
  activeFilters,
  categoryLabels,
  filterCounts,
  formatDuration,
  hasPlace,
  noFilter,
  priorityLabels,
  shortDate,
  toggle,
  type BoardDay,
  type IdeaFilter,
} from "./logic.ts";
import styles from "./Board.module.css";

const priorities: Priority[] = ["must", "want", "maybe"];

/** The filter chips with counts. */
export function IdeaFilters({
  ideas,
  filter,
  onChange,
}: {
  ideas: readonly Idea[];
  filter: IdeaFilter;
  onChange: (filter: IdeaFilter) => void;
}) {
  const counts = filterCounts(ideas, filter);
  const categories = Object.keys(categoryLabels).filter(
    (c) => counts.categories[c as IdeaCategory] || filter.categories.includes(c as IdeaCategory),
  ) as IdeaCategory[];
  return (
    <div className={styles.tools}>
      <fieldset className={styles.chips} aria-label="Priority">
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

/** A list's heading, with the filters for `ideas` behind one button. */
export function FilterHead({
  ideas,
  filter,
  onFilter,
  children,
}: {
  ideas: readonly Idea[];
  filter: IdeaFilter;
  onFilter: (filter: IdeaFilter) => void;
  children: ReactNode;
}) {
  const [filtering, setFiltering] = useState(false);
  const active = activeFilters(filter);
  return (
    <>
      <div className={styles.sectionHead}>
        {children}
        {(ideas.length > 1 || active > 0) && (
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
          <IdeaFilters ideas={ideas} filter={filter} onChange={onFilter} />
          {active > 0 && (
            <div>
              <Button variant="quiet" onClick={() => onFilter(noFilter)}>
                Clear filters
              </Button>
            </div>
          )}
        </>
      )}
    </>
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

/** Rows shown before "Show all", so one full city doesn't bury what comes after it. */
const FIRST_ROWS = 20;

export type IdeaRowsProps = {
  /** Names the list: "Ideas without a day". */
  label: string;
  ideas: readonly Idea[];
  langOf: (idea: Idea) => string | undefined;
  /** The day shown, which each row offers in one click; without one a row offers all of `days`. */
  day: string | undefined;
  days: readonly BoardDay[];
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onAdd: (idea: Idea, date: string) => void;
};

/** Ideas to plan: pictogram, name, duration and category, where they are planned already, priority. */
export function IdeaRows({
  label,
  ideas,
  langOf,
  day,
  days,
  selectedId,
  hoveredId,
  onSelect,
  onHover,
  onAdd,
}: IdeaRowsProps) {
  const [all, setAll] = useState(false);
  // A few more are no reason to hide them.
  const short = !all && ideas.length > FIRST_ROWS + 5;
  const rows = (
    <ul className={styles.rows} aria-label={label}>
      {(short ? ideas.slice(0, FIRST_ROWS) : ideas).map((idea) => (
        // Dragging onto the Day Plan is the pointer shortcut; the button is the way in for keyboards.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
        <li
          key={idea.id}
          draggable={!!day}
          className={day ? styles.draggable : undefined}
          onDragStart={(event) => {
            event.dataTransfer.setData(IDEA_TYPE, idea.id);
            event.dataTransfer.effectAllowed = "copy";
          }}
          onPointerEnter={() => onHover(idea.id)}
          onPointerLeave={() => onHover(null)}
        >
          <ListRow
            className={hoveredId === idea.id ? styles.hovered : undefined}
            media={<Pictogram category={idea.category} />}
            title={
              <PlaceName
                name={idea.name}
                local={idea.localName ? { text: idea.localName, lang: langOf(idea) ?? "" } : undefined}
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
                {idea.visits.length > 0 && <VisitBadges idea={idea} />}
                <PriorityChip priority={idea.priority} size="s" />
                <AddToDayButton idea={idea} day={day} days={days} onAdd={(date) => onAdd(idea, date)} />
              </span>
            }
          />
        </li>
      ))}
    </ul>
  );
  if (!short) return rows;
  return (
    <>
      {rows}
      <div>
        <Button variant="quiet" icon="expand_more" onClick={() => setAll(true)}>
          Show all {ideas.length}
        </Button>
      </div>
    </>
  );
}
