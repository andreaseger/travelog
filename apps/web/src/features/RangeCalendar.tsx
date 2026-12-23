// The ARIA date grid pattern on divs, not a table: a table can't take role="grid", and a CSS grid
// lets the first day of a month start in its weekday's column without empty cells. Focus moves
// between the day cells (one is in the tab order); the grid itself is never focused.
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/interactive-supports-focus */
import { addDays } from "@travelog/domain/rules";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { IconButton } from "../components/Button.tsx";
import { stopTone } from "../design/tokens.ts";
import {
  addMonths,
  localeWeekStart,
  monthOf,
  monthWeeks,
  pickDate,
  previewEnd,
  rangeSummary,
  shiftMonths,
  weekday,
  type DateRange,
  type RangeUnit,
} from "./dateRange.ts";
import { formatDate } from "./route/format.ts";
import styles from "./RangeCalendar.module.css";

/** Nights spent somewhere else, such as another Stop: `end` is its departure, not a night. */
export type CalendarBand = { start: string; end: string; label: string; stop: number };

export type RangeCalendarProps = {
  /** Names the calendar, e.g. "Arrive and Depart". */
  label: string;
  value: DateRange;
  onChange: (range: DateRange) => void;
  unit: RangeUnit;
  /** What the two ends are called, read with the picked days: "Arrive", "Depart". */
  ends: { start: string; end: string };
  /** What to pick next: "Pick the day you arrive", "pick the day you leave". */
  prompts: { start: string; end: string };
  /** Submits the range as two hidden inputs with these names. */
  names?: { start: string; end: string };
  /** The month shown first; else the start's month, else today's. */
  defaultMonth?: string;
  /** Days outside these can't be picked. */
  min?: string;
  max?: string;
  /** The Trip's dates: days outside them are drawn hatched and named `outside`; `min` and `max` say whether they can be picked. */
  trip?: { start: string; end: string; outside: string };
  bands?: CalendarBand[];
  /** What the bands are, for the key under the calendar: "Nights at other Stops". */
  bandsLabel?: string;
  /** A line under the summary, e.g. the Trip's dates. */
  note?: ReactNode;
  error?: string | null;
};

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const monthTitle = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const titleOf = (month: string) => monthTitle.format(new Date(`${month}T00:00:00Z`));

/** Today on this device, as a plain date. */
function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Two months side by side need this much room; below it the calendar shows one. */
const TWO_MONTHS_MIN = 640;

function useMonthCount(ref: RefObject<HTMLElement | null>) {
  const [count, setCount] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCount(el.clientWidth >= TWO_MONTHS_MIN ? 2 : 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return count;
}

/**
 * One inline calendar for a date range: the first pick sets the start, the second the end, and
 * hovering or focusing a later day previews it. A grid in the ARIA date-picker pattern: arrows move
 * by day, Page Up and Page Down by month (with Shift by year), Home and End to the week's ends,
 * Enter or Space picks.
 */
export function RangeCalendar({
  label,
  value,
  onChange,
  unit,
  ends,
  prompts,
  names,
  defaultMonth,
  min,
  max,
  trip,
  bands = [],
  bandsLabel = "Nights at other Stops",
  note,
  error,
}: RangeCalendarProps) {
  const id = useId();
  const rootRef = useRef<HTMLFieldSetElement>(null);
  const months = useMonthCount(rootRef);
  const [todayDate] = useState(today);
  const [weekStart] = useState(() => localeWeekStart());
  const [view, setView] = useState(() => monthOf(defaultMonth ?? value.start ?? todayDate));
  const [focusDate, setFocusDate] = useState(() => value.start ?? defaultMonth ?? todayDate);
  const [hover, setHover] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const moveFocus = useRef(false);

  const shown = Array.from({ length: months }, (_, i) => addMonths(view, i));
  const lastShown = addDays(addMonths(view, months), -1);
  const visible = (date: string) => date >= view && date <= lastShown;
  const allowed = (date: string) => (!min || date >= min) && (!max || date <= max);
  const tabbable = [focusDate, value.start, value.end, todayDate].find(
    (d): d is string => !!d && visible(d) && allowed(d),
  );

  const preview = previewEnd(value, hover ?? (focused ? focusDate : null), unit);
  const rangeEnd = value.end ?? preview;

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    rootRef.current?.querySelector<HTMLElement>(`[data-date="${focusDate}"]`)?.focus();
  }, [focusDate, view]);

  const pick = (date: string) => {
    if (!allowed(date)) return;
    setFocusDate(date);
    setHover(null);
    onChange(pickDate(value, date, unit));
  };

  const goTo = (date: string) => {
    let target = date;
    if (min && target < min) target = min;
    if (max && target > max) target = max;
    if (target < view) setView(monthOf(target));
    else if (target > lastShown) setView(addMonths(target, 1 - months));
    moveFocus.current = true;
    setFocusDate(target);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, date: string) => {
    const offset = (weekday(date) - weekStart + 7) % 7;
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(date, -1),
      ArrowRight: () => addDays(date, 1),
      ArrowUp: () => addDays(date, -7),
      ArrowDown: () => addDays(date, 7),
      PageUp: () => shiftMonths(date, event.shiftKey ? -12 : -1),
      PageDown: () => shiftMonths(date, event.shiftKey ? 12 : 1),
      Home: () => addDays(date, -offset),
      End: () => addDays(date, 6 - offset),
    };
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      pick(date);
    } else if (moves[event.key]) {
      event.preventDefault();
      setHover(null);
      goTo(moves[event.key]!());
    }
  };

  const outsideTrip = (date: string) => !!trip && (date < trip.start || date > trip.end);
  const nightsAt = (date: string) => bands.filter((b) => date >= b.start && date < b.end);

  const describe = (date: string) => {
    const parts = [`${formatDate(date)} ${date.slice(0, 4)}`];
    if (date === todayDate) parts.push("today");
    if (date === value.start) parts.push(ends.start);
    if (date === value.end) parts.push(ends.end);
    for (const band of nightsAt(date)) parts.push(`${band.label} night`);
    if (outsideTrip(date)) parts.push(trip!.outside);
    return parts.join(", ");
  };

  const summary = rangeSummary(value, unit, prompts);
  const showsOutside = !!trip && (view < trip.start || lastShown > trip.end);
  const shownBands = bands.filter((b) => b.start <= lastShown && b.end > view);

  return (
    <fieldset ref={rootRef} className={styles.root} aria-describedby={`${id}-summary`}>
      <legend className={styles.label}>{label}</legend>
      <div className={styles.box} data-invalid={error ? "" : undefined}>
        <div className={styles.months} style={{ gridTemplateColumns: `repeat(${months}, minmax(0, 1fr))` }}>
          {shown.map((month, index) => (
            <div key={month} className={styles.month}>
              <div className={styles.head}>
                {index === 0 ? (
                  <IconButton
                    icon="chevron_left"
                    label="Previous month"
                    tooltip={false}
                    disabledReason={min && view <= monthOf(min) ? "Nothing earlier to pick" : undefined}
                    onClick={() => setView(addMonths(view, -1))}
                  />
                ) : (
                  <span className={styles.navSpace} />
                )}
                <h3 id={`${id}-${month}`} className={styles.title} aria-live="polite">
                  {titleOf(month)}
                </h3>
                {index === months - 1 ? (
                  <IconButton
                    icon="chevron_right"
                    label="Next month"
                    tooltip={false}
                    disabledReason={max && lastShown >= max ? "Nothing later to pick" : undefined}
                    onClick={() => setView(addMonths(view, 1))}
                  />
                ) : (
                  <span className={styles.navSpace} />
                )}
              </div>
              <div
                role="grid"
                aria-labelledby={`${id}-${month}`}
                aria-multiselectable="true"
                aria-colcount={7}
                className={styles.grid}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
              >
                <div role="row" className={styles.week}>
                  {Array.from({ length: 7 }, (_, i) => weekdayNames[(weekStart + i) % 7]!).map(
                    (name, col) => (
                      <span
                        key={name}
                        role="columnheader"
                        aria-colindex={col + 1}
                        aria-label={name}
                        className={styles.weekday}
                      >
                        {name.slice(0, 2)}
                      </span>
                    ),
                  )}
                </div>
                {monthWeeks(month, weekStart).map((week, row) => (
                  // Days of the neighbouring months are left out; the first day starts in its column.
                  <div key={row} role="row" className={styles.week}>
                    {week.map((date, col) => {
                      if (!date) return null;
                      const inRange = !!value.start && !!rangeEnd && date >= value.start && date <= rangeEnd;
                      const nights = nightsAt(date);
                      const disabled = !allowed(date);
                      return (
                        <div
                          key={date}
                          role="gridcell"
                          aria-colindex={col + 1}
                          style={{ gridColumnStart: col + 1 }}
                          data-date={date}
                          className={styles.day}
                          tabIndex={date === tabbable ? 0 : -1}
                          aria-selected={inRange && !!value.end}
                          aria-disabled={disabled || undefined}
                          aria-label={describe(date)}
                          title={nights.length ? nights.map((b) => b.label).join(", ") : undefined}
                          data-start={date === value.start ? "" : undefined}
                          data-end={date === rangeEnd ? "" : undefined}
                          data-range={inRange ? "" : undefined}
                          data-preview={inRange && !value.end ? "" : undefined}
                          data-today={date === todayDate ? "" : undefined}
                          data-outside={outsideTrip(date) ? "" : undefined}
                          onClick={() => pick(date)}
                          onMouseEnter={() => setHover(disabled ? null : date)}
                          onFocus={() => setFocusDate(date)}
                          onKeyDown={(e) => onKeyDown(e, date)}
                        >
                          <span className={styles.number}>{+date.slice(8, 10)}</span>
                          {nights.length > 0 && (
                            <span className={styles.bands} aria-hidden="true">
                              {nights.map((b) => (
                                <span key={b.label + b.start} data-stop={stopTone(b.stop)} />
                              ))}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        {(showsOutside || shownBands.length > 0) && (
          <ul className={styles.legend} aria-label="Key">
            {shownBands.length > 0 && (
              <li>
                <span className={styles.bandKey} aria-hidden="true">
                  {shownBands.slice(0, 3).map((b) => (
                    <span key={b.label + b.start} data-stop={stopTone(b.stop)} />
                  ))}
                </span>
                {bandsLabel}
              </li>
            )}
            {showsOutside && (
              <li>
                <span className={styles.outsideKey} aria-hidden="true" />
                {trip!.outside}
              </li>
            )}
          </ul>
        )}
      </div>
      <p id={`${id}-summary`} className={styles.summary} aria-live="polite">
        {summary}
      </p>
      {note && <p className={styles.note}>{note}</p>}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {names && (
        <>
          <input type="hidden" name={names.start} value={value.start ?? ""} />
          <input type="hidden" name={names.end} value={value.end ?? ""} />
        </>
      )}
    </fieldset>
  );
}
