// The ARIA combobox pattern: focus and keys stay in the text field, which points at the current
// option with aria-activedescendant. So the list can't be a native select, and the options are
// neither focusable nor keyed themselves.
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/interactive-supports-focus, jsx-a11y/click-events-have-key-events */
import {
  useEffect,
  useEffectEvent,
  useId,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { TextField } from "../components/Field.tsx";
import {
  type City,
  type PlaceCity,
  pickPlaceCity,
  useCitySuggestions,
  usePlaceCities,
} from "../data/cities.ts";
import { placeSourceName, usePlacesEnabled } from "../data/places.ts";
import { useScriptFonts } from "../design/fonts.ts";
import { font } from "../design/tokens.ts";
import { cityRows, exactRow, type Known, type Row } from "./cityRows.ts";
import styles from "./CityField.module.css";

export type { City } from "../data/cities.ts";
export type { Known, Row } from "./cityRows.ts";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** An option: a known place, a city, a Google place, or the last one that takes the text as typed. */
type Option = Row | { create: string };

const optionKey = (option: Option) =>
  "known" in option
    ? `known|${option.known.id}`
    : "city" in option
      ? `city|${option.city.name}|${option.city.lat}|${option.city.lng}`
      : "place" in option
        ? `place|${option.place.ref}`
        : "create";

/**
 * A place name with city suggestions: an ARIA combobox over a text field. Arrow keys move through
 * the list, Enter picks, Escape closes it. Picking a city calls `onPick` with it; typing anything
 * else keeps the text as it is and calls `onPick(null)`, so the form can drop what the pick filled
 * in. When the list misses a place and a Google key is set, Google's suggestions follow the
 * listed cities, marked as Google's; picking one looks it up first (the pick then carries its
 * `placeRef`). Offline, or for a name nobody knows, it is a plain text field.
 *
 * With `known`, places the form already has (a Trip's Destinations) come first, under their own
 * heading and with the cities under "Cities"; on an empty field they are the whole list. With
 * `create`, a last option takes the text as typed, and so does Enter on text no option is named.
 */
export function CityField({
  label,
  name,
  defaultValue = "",
  placeholder,
  required,
  hint,
  autoFocus,
  onPick,
  known,
  create,
  onHighlight,
}: {
  label: string;
  /** The form field name; the text is submitted as typed or picked. */
  name: string;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  hint?: ReactNode;
  autoFocus?: boolean;
  onPick: (city: City | null) => void;
  known?: {
    heading: string;
    /** The known places for the text, best first; all of them, most useful first, for "". */
    find: (text: string) => Known[];
    onPick: (known: Known) => void;
  };
  create?: {
    /** The last option's text, e.g. `New Destination “Gyeongju”`. */
    label: (text: string) => string;
    onCreate: (text: string) => void;
  };
  /** The option the keyboard is on, or null: to preview it, e.g. as a pin on a map. */
  onHighlight?: (row: Row | null) => void;
}) {
  const [text, setText] = useState(defaultValue);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState<City | Known | null>(null);
  // Google's Autocomplete session: from the first keystroke to a Google pick, which ends it.
  const [session, setSession] = useState(() => crypto.randomUUID());
  const [loading, setLoading] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const listId = useId();
  const places = usePlacesEnabled();

  // The bundled list answers quickly; Google waits for a longer pause, to save its daily quota.
  const [slow, setSlow] = useState("");
  useEffect(() => {
    const quick = setTimeout(() => setTyped(text), 120);
    const pause = setTimeout(() => setSlow(text), 250);
    return () => {
      clearTimeout(quick);
      clearTimeout(pause);
    };
  }, [text]);
  const listening = open && !picked && !loading;
  const suggestions = useCitySuggestions(typed, listening);
  const google = usePlaceCities(slow, session, listening && places.enabled);
  const query = text.trim();
  const cities = (query && suggestions.data) || [];
  // Google's answer for what was typed before still fits while the text only grows.
  const fromGoogle =
    google.data && query.toLowerCase().startsWith(google.data.q.toLowerCase()) ? google.data : null;
  const rows = cityRows(known?.find(text) ?? [], cities, fromGoogle?.places ?? []);
  const options: Option[] = create && query ? [...rows, { create: query }] : rows;
  const note = fromGoogle?.note ?? null;
  const expanded = listening && (options.length > 0 || note !== null);
  const optionId = (i: number) => `${listId}-${i}`;
  // Local names in the list (and the one a pick fills in) need their Noto face.
  useScriptFonts(
    [...rows.map((r) => ("known" in r ? r.known : "city" in r ? r.city : null)), picked].flatMap((c) =>
      c?.lang && c.lang in font.localScript ? [c.lang as keyof typeof font.localScript] : [],
    ),
  );

  const highlighted = expanded && active >= 0 ? options[active] : undefined;
  const activeId = highlighted ? optionId(active) : undefined;
  const highlightedKey = highlighted ? optionKey(highlighted) : null;
  const emitHighlight = useEffectEvent(() =>
    onHighlight?.(highlighted && !("create" in highlighted) ? highlighted : null),
  );
  // By key: the options are new objects on every render, the option is the same.
  useEffect(() => emitHighlight(), [highlightedKey]);

  // The list scrolls: keep the keyboard's option in view.
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const settle = () => {
    setOpen(false);
    setActive(-1);
    setPickError(null);
  };

  const pick = (city: City) => {
    setText(city.name);
    setPicked(city);
    settle();
    onPick(city);
  };

  const pickPlace = async (place: PlaceCity) => {
    setText(place.name);
    settle();
    setLoading(place.ref);
    try {
      pick(await pickPlaceCity(place, session));
      setSession(crypto.randomUUID());
    } catch {
      // The name stays as typed text; the rest is filled in by hand.
      setPickError(`${place.name} didn't load. Fill in the rest by hand.`);
      onPick(null);
    } finally {
      setLoading(null);
    }
  };

  const choose = (option: Option) => {
    if ("create" in option) {
      settle();
      create?.onCreate(option.create);
    } else if ("known" in option) {
      setText(option.known.name);
      setPicked(option.known);
      settle();
      known?.onPick(option.known);
    } else if ("city" in option) pick(option.city);
    else void pickPlace(option.place);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Keys that confirm an input method's composition (Japanese, Korean…) are not for the list.
    if (event.nativeEvent.isComposing) return;
    const last = options.length - 1;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        if (options.length === 0) return;
        event.preventDefault();
        const down = event.key === "ArrowDown";
        if (!expanded) {
          setOpen(true);
          if (picked) return;
          setActive(down ? 0 : last);
          return;
        }
        setActive((i) => (down ? (i >= last ? 0 : i + 1) : i <= 0 ? last : i - 1));
        return;
      }
      case "Enter":
        if (expanded && active >= 0 && options[active]) {
          event.preventDefault();
          choose(options[active]);
          return;
        }
        // Text that is not a pick yet: never submit the form with it.
        if (create && query && !picked && !loading) {
          event.preventDefault();
          const exact = exactRow(rows, query);
          if (exact) choose(exact);
          // Something matches: show it, a second Enter picks it.
          else if (rows.length > 0) {
            setOpen(true);
            setActive(0);
          } else choose({ create: query });
        }
        return;
      case "Escape":
        if (expanded) {
          // Close the list, not the sheet or dialog around the form.
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          setActive(-1);
        }
        return;
    }
  };

  const renderOption = (option: Option, i: number) => {
    const props = {
      id: optionId(i),
      role: "option",
      "aria-selected": i === active,
      className: styles.option,
      // Keep focus in the field; the click picks.
      onMouseDown: (e: MouseEvent) => e.preventDefault(),
      onClick: () => choose(option),
    } as const;
    const key = optionKey(option);
    if ("create" in option) {
      return (
        <div key={key} {...props}>
          <span className={styles.name}>{create?.label(option.create)}</span>
        </div>
      );
    }
    if ("place" in option) {
      const { place } = option;
      return (
        <div key={key} {...props}>
          <span className={styles.name}>{place.name}</span>
          <span className={styles.meta}>
            <span>{place.place}</span>
            <span className={styles.source}>{placeSourceName(place.ref)}</span>
          </span>
        </div>
      );
    }
    const item = "known" in option ? option.known : option.city;
    let meta: ReactNode;
    if ("known" in option) meta = <span>{option.known.detail}</span>;
    else {
      const { city } = option;
      const twin = cities.some((other) => other !== city && other.name === city.name);
      meta = (
        <>
          <span>{twin && city.region ? `${city.region}, ${city.country}` : city.country}</span>
          {city.population > 0 && (
            <span className={styles.population}>{compact.format(city.population)}</span>
          )}
        </>
      );
    }
    return (
      <div key={key} {...props}>
        <span className={styles.name}>
          {item.name}
          {item.localName && (
            <>
              {" "}
              <span lang={item.lang ?? undefined} className={styles.local}>
                {item.localName}
              </span>
            </>
          )}
        </span>
        <span className={styles.meta}>{meta}</span>
      </div>
    );
  };

  const knownCount = rows.filter((r) => "known" in r).length;
  const group = (n: number, heading: string, from: number, to: number) =>
    from < to && (
      <div role="group" aria-labelledby={`${listId}-g${n}`}>
        <div role="presentation" id={`${listId}-g${n}`} className={styles.heading}>
          {heading}
        </div>
        {options.slice(from, to).map((option, i) => renderOption(option, from + i))}
      </div>
    );

  return (
    <div className={styles.wrap}>
      <TextField
        label={label}
        name={name}
        value={text}
        placeholder={placeholder}
        required={required}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens to this one field
        autoFocus={autoFocus}
        // React focuses on mount, but a modal sheet opening after that focuses its first control,
        // unless an element has the attribute itself.
        ref={autoFocus ? (input: HTMLInputElement | null) => input?.setAttribute("autofocus", "") : undefined}
        hint={pickError ?? (loading ? "Looking it up…" : hint)}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-busy={loading !== null}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(-1);
          setPickError(null);
          if (picked) {
            setPicked(null);
            onPick(null);
          }
        }}
        // Known places are offered before anything is typed.
        onFocus={() => known && setOpen(true)}
        onClick={() => known && setOpen(true)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
      />
      <div className={styles.list} hidden={!expanded}>
        <div id={listId} role="listbox" aria-label={`${label} suggestions`}>
          {known ? (
            <>
              {group(0, known.heading, 0, knownCount)}
              {group(1, "Cities", knownCount, rows.length)}
              {options.slice(rows.length).map((option, i) => renderOption(option, rows.length + i))}
            </>
          ) : (
            options.map(renderOption)
          )}
        </div>
        {note && <p className={styles.note}>{note}</p>}
      </div>
      <output className={styles.status}>
        {expanded ? `${rows.length} ${rows.length === 1 ? "place" : "places"} found` : ""}
      </output>
    </div>
  );
}
