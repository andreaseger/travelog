import { isClosedOn } from "@travelog/domain/rules";
import { useState } from "react";
import {
  Button,
  CategoryIcon,
  FilterChip,
  IconButton,
  ListRow,
  PlaceName,
  PriorityText,
  SectionTitle,
  Separated,
  type IdeaCategory,
  type LocalName,
  type Priority,
} from "../../components/index.ts";
import type { Idea } from "../../data/board.ts";
import { IDEA_TYPE } from "../day/DayPane.tsx";
import { AddToDayButton, dayOfMonth } from "./AddToDay.tsx";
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

/** A list's heading and how many are in it, with the filters for `ideas` behind an icon. */
export function FilterHead({
  title,
  count,
  ideas,
  filter,
  onFilter,
}: {
  title: string;
  /** "3", or "1 of 3" while a filter is on. */
  count: string;
  ideas: readonly Idea[];
  filter: IdeaFilter;
  onFilter: (filter: IdeaFilter) => void;
}) {
  const [filtering, setFiltering] = useState(false);
  const active = activeFilters(filter);
  return (
    <>
      <div className={styles.sectionHead}>
        <SectionTitle as="h2">
          {title} <span className={styles.count}>{count}</span>
        </SectionTitle>
        {(ideas.length > 1 || active > 0) && (
          <IconButton
            icon="tune"
            label={active ? `Filter: ${active} on` : "Filter"}
            pressed={active > 0}
            aria-expanded={filtering}
            onClick={() => setFiltering((f) => !f)}
          />
        )}
      </div>
      {filtering && (
        <div className={styles.filters}>
          <IdeaFilters ideas={ideas} filter={filter} onChange={onFilter} />
          {active > 0 && (
            <Button variant="text" onClick={() => onFilter(noFilter)}>
              Clear filters
            </Button>
          )}
        </div>
      )}
    </>
  );
}

/** "Tue 14 Apr", "Tue 14 Apr, done": where it is planned. */
const plannedText = (idea: Idea) =>
  idea.visits.map((v) => (v.status === "planned" ? shortDate(v.date) : `${shortDate(v.date)}, ${v.status}`));

/** Rows shown before "Show all", so one full city doesn't bury what comes after it. */
const FIRST_ROWS = 20;

export type IdeaRowsProps = {
  /** Names the list: "Ideas without a day". */
  label: string;
  ideas: readonly Idea[];
  localOf: (idea: Idea) => LocalName | undefined;
  /** The day shown, which each row offers in one click; without one a row offers all of `days`. */
  day: string | undefined;
  days: readonly BoardDay[];
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onAdd: (idea: Idea, date: string) => void;
};

/** Ideas to plan: category, name, then priority, duration and the days they are planned on already. */
export function IdeaRows({
  label,
  ideas,
  localOf,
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
            media={<CategoryIcon category={idea.category} label={categoryLabels[idea.category]} />}
            title={<PlaceName name={idea.name} local={localOf(idea)} />}
            meta={
              <Separated
                parts={[
                  <PriorityText key="priority" priority={idea.priority} />,
                  hasPlace(idea) ? formatDuration(idea.durationMin) : "No place yet",
                  ...plannedText(idea),
                  !!idea.visited && `visited on ${idea.visited.tripName}`,
                  !!day && isClosedOn(idea.hours, day) && `closed on ${dayOfMonth(day)}`,
                ]}
              />
            }
            selected={selectedId === idea.id}
            onSelect={() => onSelect(idea.id)}
            trailing={
              <AddToDayButton idea={idea} day={day} days={days} onAdd={(date) => onAdd(idea, date)} />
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
      <div className={styles.showAll}>
        <Button variant="text" onClick={() => setAll(true)}>
          Show all {ideas.length}
        </Button>
      </div>
    </>
  );
}
