import type { LocalNow } from "../tripClock.ts";
import {
  Button,
  CategoryIcon,
  FilterChip,
  Icon,
  ListRow,
  PlaceName,
  priorityText,
  separated,
  type IdeaCategory,
} from "../../components/index.ts";
import type { Idea } from "../../data/board.ts";
import { useWaitingIds } from "../../data/offline.ts";
import { categoryLabel, type DayContext } from "../day/context.ts";
import { formatDistance, weekdayOf } from "../day/plan.ts";
import { openText } from "../OpeningHours.tsx";
import type { Spot } from "./nearby.ts";
import styles from "./Days.module.css";

const dayOf = (date: string) => `${weekdayOf(date)} ${+date.slice(8, 10)}`;

/** What else is around, by distance, each with one tap to put it on the day. */
export function NearbyList({
  spots,
  shown,
  ctx,
  now,
  day,
  category,
  onCategory,
  around,
  onAround,
  nearestTo,
  onSelect,
  onPlan,
}: {
  spots: readonly Spot[];
  /** Those of the category picked. */
  shown: readonly Spot[];
  ctx: DayContext;
  now: LocalNow;
  /** The day shown, on a button: "Today", "Thu 23". */
  day: string;
  category: IdeaCategory | null;
  onCategory: (category: IdeaCategory | null) => void;
  /** The place it looks around, picked by hand. */
  around: Idea | undefined;
  /** Goes back to looking around the day. */
  onAround: () => void;
  /** What the distances count from, in words. */
  nearestTo: string | undefined;
  onSelect: (ideaId: string) => void;
  onPlan: (spot: Spot) => void;
}) {
  const waiting = useWaitingIds();
  const { date, destination } = ctx;
  const counts = new Map<IdeaCategory, number>();
  // What is done is there to look up, not to go to.
  for (const { idea, done } of spots)
    if (!done) counts.set(idea.category, (counts.get(idea.category) ?? 0) + 1);
  const row = (spot: Spot) => {
    const { idea, visit, done, meters, from } = spot;
    const isNearDay = nearestTo !== from?.name;
    return (
      <ListRow
        key={idea.id}
        media={<CategoryIcon category={idea.category} />}
        title={<PlaceName name={idea.name} local={ctx.localOf(idea)} />}
        meta={separated([
          meters !== null && `${formatDistance(meters)}${isNearDay ? ` from ${from!.name}` : ""}`,
          !done && !visit && priorityText[idea.priority],
          done && `done ${dayOf(done)}`,
          visit && `on ${dayOf(visit.date)}`,
          !done && openText(idea.hours, date, now),
          visit && waiting.has(visit.entryId) && "waiting",
        ])}
        trailing={
          done ? (
            <Icon name="check" size={22} label="Done" className={styles.done} />
          ) : (
            <Button
              variant="text"
              icon={visit ? "event_repeat" : "add"}
              aria-label={`${visit ? "Move" : "Add"} ${idea.name} to ${day}`}
              onClick={() => onPlan(spot)}
            >
              {day}
            </Button>
          )
        }
        onSelect={() => onSelect(idea.id)}
        tone={done ? "muted" : "default"}
      />
    );
  };
  return (
    <section className={styles.nearby} aria-label="Nearby">
      {(around || counts.size > 1) && (
        <fieldset className={styles.filters} aria-label="Show only" data-no-swipe="">
          {around && (
            <button
              type="button"
              className={styles.around}
              aria-label={`Near ${around.name}. Show what is near the day instead`}
              onClick={onAround}
            >
              Near {around.name}
              <Icon name="close" size={18} />
            </button>
          )}
          {counts.size > 1 &&
            [...counts]
              .sort((a, b) => b[1] - a[1])
              .map(([id, count]) => (
                <FilterChip
                  key={id}
                  label={categoryLabel(id)}
                  count={count}
                  pressed={category === id}
                  onClick={() => onCategory(category === id ? null : id)}
                />
              ))}
        </fieldset>
      )}
      <div>{shown.map(row)}</div>
      <p className={styles.muted}>
        {spots.length === 0
          ? destination
            ? `No other Ideas around ${around?.name ?? destination.name}. Add a place with +.`
            : "No Destination on this day."
          : nearestTo && `Nearest to ${nearestTo} first`}
      </p>
    </section>
  );
}
