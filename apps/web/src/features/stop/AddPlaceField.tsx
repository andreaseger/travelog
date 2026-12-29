// The ARIA combobox pattern with a grid, since each result has its own buttons: focus and keys
// stay in the text field, which points at the current row with aria-activedescendant.
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/interactive-supports-focus, jsx-a11y/click-events-have-key-events */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  Button,
  Icon,
  IconButton,
  CategoryIcon,
  separated,
  TextField,
  type LocalName,
} from "../../components/index.ts";
import type { Idea } from "../../data/board.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { placeSourceName, type PlaceSuggestion } from "../../data/places.ts";
import type { LatLng } from "../../map/index.ts";
import { dayName, dayOfMonth } from "../board/AddToDay.tsx";
import { categoryLabels, searchIdeas, shortDate, type BoardDay } from "../board/logic.ts";
import { usePlaceSearch } from "../board/usePlaceSearch.ts";
import styles from "./AddPlaceField.module.css";

/** What a new Idea is made from: a found place, a pasted map link, or only its name. */
export type NewIdea =
  | { kind: "place"; ref: string; session: string; name: string }
  | { kind: "link"; url: string }
  | { kind: "name"; name: string };

/** What the field needs to know about an Idea, on a Trip or in All Ideas. */
export type FoundIdea = Pick<Idea, "id" | "name" | "localName" | "notes" | "category" | "placeRef"> & {
  visits: readonly { date: string }[];
};

type Row<I> =
  | { key: string; kind: "idea"; idea: I }
  | { key: string; kind: "place"; place: PlaceSuggestion }
  | { key: string; kind: "link"; url: string }
  | { key: string; kind: "name"; name: string };

/** Own Ideas shown at most, so the new places stay in reach. */
const OWN_MAX = 6;

/**
 * The one field to find or add something, on a day and on all of a Stop: your own Ideas first,
 * then new places, then what you typed as it is. Each result goes onto the day shown in one go (or
 * offers the Stop's days), or stays an Idea. Enter does a row's first action, arrows pick the row.
 */
export function AddPlaceField<I extends FoundIdea = Idea>({
  label,
  ideas,
  where,
  localOf,
  days,
  day,
  near,
  onAddIdea,
  onAddNew,
  onShow,
  onForm,
}: {
  label: string;
  /** Every Idea of the Trip, the closest first; the first matches are shown. */
  ideas: readonly I[];
  /** Where an Idea is: "In Osaka", "Nara, 30 km away". */
  where: (idea: I) => string | null;
  /** Its local name, if the Trip shows it. */
  localOf: (idea: I) => LocalName | undefined;
  /** The days a result can go on. */
  days: readonly BoardDay[];
  /** The day shown; undefined on all of the Stop. */
  day: string | undefined;
  near: LatLng | null;
  onAddIdea?: (idea: I, date: string) => void;
  /** Creates an Idea and, with a date, schedules it. Resolves to whether that worked. */
  onAddNew: (idea: NewIdea, date?: string) => Promise<boolean>;
  onShow: (idea: I) => void;
  /** Opens the full form with what was typed so far. */
  onForm: (start: string) => void;
}) {
  const online = useIsOnline();
  const search = usePlaceSearch(near);
  const { text, link, suggestions, places } = search;
  const query = text.trim();
  const [open, setOpen] = useState(false);
  const [moved, setMoved] = useState<number | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const gridId = useId();
  const dates = new Set(days.map((d) => d.date));

  const own = query && !link ? searchIdeas(ideas, query).slice(0, OWN_MAX) : [];
  const ownRefs = new Set(ideas.map((i) => i.placeRef));
  const found =
    query.length >= 2 && !link && online ? (suggestions.data ?? []).filter((p) => !ownRefs.has(p.ref)) : [];
  const rows: Row<I>[] = link
    ? [{ key: "link", kind: "link", url: link }]
    : [
        ...own.map((idea) => ({ key: idea.id, kind: "idea" as const, idea })),
        ...found.map((place) => ({ key: place.ref, kind: "place" as const, place })),
        ...(query && online && !own.some((i) => i.name.toLowerCase() === query.toLowerCase())
          ? [{ key: "name", kind: "name" as const, name: query }]
          : []),
      ];
  const expanded = open && query !== "";
  // Enter takes the first match. While a search runs, only an own Idea is one: the places listed
  // are still those for what was typed before.
  const first = rows[0] && (rows[0].kind === "idea" || !search.searching) ? 0 : -1;
  const active = moved !== null && moved < rows.length ? moved : first;
  const rowId = (i: number) => `${gridId}-${i}`;

  useEffect(() => {
    if (choosing) choices.current?.querySelector("button")?.focus();
  }, [choosing]);

  const reset = () => {
    search.setText("");
    search.endSession();
    setMoved(null);
    setChoosing(null);
    input.current?.focus();
  };
  const close = () => {
    setOpen(false);
    setMoved(null);
    setChoosing(null);
  };

  /** The day an own Idea is on already: the one shown if it is there, else its first here. */
  const plannedOn = (idea: I) =>
    (idea.visits.find((v) => v.date === day) ?? idea.visits.find((v) => !days.length || dates.has(v.date)))
      ?.date;

  const add = async (row: Row<I>, date?: string) => {
    if (busy) return;
    if (row.kind === "idea") {
      if (date) onAddIdea?.(row.idea, date);
      return reset();
    }
    setBusy(row.key);
    const made = await onAddNew(
      row.kind === "place"
        ? { kind: "place", ref: row.place.ref, session: search.session, name: row.place.mainText }
        : row.kind === "link"
          ? { kind: "link", url: row.url }
          : { kind: "name", name: row.name },
      date,
    );
    setBusy(null);
    if (made) reset();
  };
  /** A row's first action, also on Enter. */
  const act = (row: Row<I>) => {
    if (row.kind === "idea" && plannedOn(row.idea)) {
      close();
      onShow(row.idea);
    } else if (day) void add(row, day);
    else if (days.length) setChoosing(row.key);
    else if (row.kind === "idea") onShow(row.idea);
    else void add(row);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Keys that confirm an input method's composition (Japanese, Korean…) are not for the list.
    if (event.nativeEvent.isComposing || !expanded) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setChoosing(null);
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (rows.length) setMoved((Math.max(active, step > 0 ? -1 : 0) + step + rows.length) % rows.length);
    } else if (event.key === "Enter" && rows[active]) {
      event.preventDefault();
      act(rows[active]);
    }
  };

  const describe = (row: Row<I>) => {
    if (row.kind === "idea") {
      const { idea } = row;
      return {
        media: <CategoryIcon category={idea.category} />,
        name: idea.name,
        meta: separated(["Your Idea", where(idea), categoryLabels[idea.category], localOf(idea)?.text]),
      };
    }
    if (row.kind === "place")
      return {
        media: <Icon name="location_on" size={20} />,
        name: row.place.mainText,
        meta: separated([row.place.secondaryText, placeSourceName(row.place.ref)]),
      };
    return row.kind === "link"
      ? { media: <Icon name="link" size={20} />, name: "Place from this link", meta: row.url }
      : {
          media: <Icon name="lightbulb" size={20} />,
          name: `“${row.name}”`,
          meta: "An Idea without a place",
        };
  };

  const note = !online
    ? "Offline: only your own Ideas can be found and planned."
    : suggestions.isError && !link
      ? suggestions.error.message
      : search.searching
        ? "Searching places…"
        : !places.enabled && !places.pending && !link
          ? "Place search is off on this server. A pasted Google Maps link works."
          : !link && query.length >= 2 && suggestions.isSuccess && !found.length
            ? `No new places found for “${query}”.`
            : null;

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape and focus leaving, for all inside
    <div
      ref={wrapper}
      className={styles.wrap}
      onBlur={(event) => {
        if (!wrapper.current?.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !expanded) return;
        // Close the list, not a sheet or dialog around it.
        event.preventDefault();
        event.stopPropagation();
        if (choosing) setChoosing(null);
        else close();
        input.current?.focus();
      }}
    >
      <div className={styles.line}>
        <TextField
          ref={input}
          className={styles.field}
          label={label}
          placeholder={label}
          icon="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-haspopup="grid"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={gridId}
          aria-activedescendant={expanded && active >= 0 ? rowId(active) : undefined}
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            search.setText(event.target.value);
            setOpen(true);
            setMoved(null);
            setChoosing(null);
          }}
          onKeyDown={onKeyDown}
        />
        <IconButton icon="edit_note" label="New Idea" className={styles.form} onClick={() => onForm(query)} />
      </div>
      {expanded && (
        <div className={styles.results}>
          <div id={gridId} role="grid" aria-label="Found">
            {rows.map((row, i) => {
              const { media, name, meta } = describe(row);
              const planned = row.kind === "idea" ? plannedOn(row.idea) : undefined;
              const chosen = choosing === row.key;
              return (
                <div
                  key={row.key}
                  id={rowId(i)}
                  role="row"
                  aria-selected={i === active}
                  className={styles.row}
                  onPointerMove={() => i !== active && setMoved(i)}
                >
                  <div role="gridcell" className={styles.what}>
                    {media}
                    <span className={styles.text}>
                      {row.kind === "idea" ? (
                        <button
                          type="button"
                          className={styles.name}
                          onClick={() => {
                            close();
                            onShow(row.idea);
                          }}
                        >
                          {name}
                        </button>
                      ) : (
                        <span className={styles.name}>{name}</span>
                      )}
                      <span className={styles.meta}>{meta}</span>
                    </span>
                  </div>
                  <div role="gridcell" className={styles.actions}>
                    {planned ? (
                      <span className={styles.on}>on {dayOfMonth(planned)}</span>
                    ) : (
                      (day || days.length > 0) && (
                        <Button
                          variant="text"
                          icon="add"
                          busy={busy === row.key}
                          aria-expanded={day ? undefined : chosen}
                          aria-label={day ? `Add ${name} to ${shortDate(day)}` : `Add ${name} to a day`}
                          onClick={() => (day ? void add(row, day) : setChoosing(chosen ? null : row.key))}
                        >
                          {day ? dayOfMonth(day) : "Day"}
                        </Button>
                      )
                    )}
                    {row.kind !== "idea" && (
                      <Button
                        variant="text"
                        aria-label={`Add ${name} as an Idea only`}
                        onClick={() => void add(row)}
                      >
                        {day || days.length ? "Idea only" : "Add"}
                      </Button>
                    )}
                  </div>
                  {chosen && (
                    <div role="gridcell" ref={choices} className={styles.days} aria-label="Pick a day">
                      {days.map((d) => (
                        <Button
                          key={d.date}
                          aria-label={`Add ${name} to ${dayName(d)}`}
                          onClick={() => void add(row, d.date)}
                        >
                          {dayOfMonth(d.date)}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className={styles.foot}>
            {note && <output className={styles.note}>{note}</output>}
            {search.canAskGoogle && (
              <Button variant="text" icon="search" onClick={search.askGoogle}>
                Search Google instead
              </Button>
            )}
            {online && (
              <Button variant="text" icon="edit_note" onClick={() => onForm(query)}>
                Add with a pin, category or notes
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
