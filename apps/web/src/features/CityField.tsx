// The ARIA combobox pattern: focus and keys stay in the text field, which points at the current
// option with aria-activedescendant. So the list can't be a native select, and the options are
// neither focusable nor keyed themselves.
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/interactive-supports-focus, jsx-a11y/click-events-have-key-events */
import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { TextField } from "../components/Field.tsx";
import {
  type City,
  type PlaceCity,
  pickPlaceCity,
  useCitySuggestions,
  useGoogleCities,
} from "../data/cities.ts";
import { usePlacesEnabled } from "../data/places.ts";
import { useScriptFonts } from "../design/fonts.ts";
import { font } from "../design/tokens.ts";
import styles from "./CityField.module.css";

export type { City } from "../data/cities.ts";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** An option: a city from the bundled list, or a place Google suggested. */
type Row = { city: City; place?: never } | { place: PlaceCity; city?: never };

/**
 * A place name with city suggestions: an ARIA combobox over a text field. Arrow keys move through
 * the list, Enter picks, Escape closes it. Picking a city calls `onPick` with it; typing anything
 * else keeps the text as it is and calls `onPick(null)`, so the form can drop what the pick filled
 * in. When the list misses a place and a Google key is set, Google's suggestions follow the
 * listed cities, marked as Google's; picking one looks it up first (the pick then carries its
 * `placeRef`). Offline, or for a name nobody knows, it is a plain text field.
 */
export function CityField({
  label,
  name,
  defaultValue = "",
  placeholder,
  required,
  hint,
  onPick,
}: {
  label: string;
  /** The form field name; the text is submitted as typed or picked. */
  name: string;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  hint?: ReactNode;
  onPick: (city: City | null) => void;
}) {
  const [text, setText] = useState(defaultValue);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState<City | null>(null);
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
  const google = useGoogleCities(slow, session, listening && places.enabled);
  const cities = (text.trim() && suggestions.data) || [];
  // Google's answer for what was typed before still fits while the text only grows.
  const fromGoogle =
    google.data && text.trim().toLowerCase().startsWith(google.data.q.toLowerCase()) ? google.data : null;
  const rows: Row[] = [
    ...cities.map((city) => ({ city })),
    ...(fromGoogle?.places ?? [])
      // A town the list has already (Google's Hakone, the list's Hakone) is shown once.
      .filter((p) => !cities.some((c) => c.name === p.name && c.countryCode === p.countryCode))
      .map((place) => ({ place })),
  ];
  const note = fromGoogle?.note ?? null;
  const expanded = listening && (rows.length > 0 || note !== null);
  const optionId = (i: number) => `${listId}-${i}`;
  // Local names in the list (and the one a pick fills in) need their Noto face.
  useScriptFonts(
    [...cities, ...(picked ? [picked] : [])].flatMap((c) =>
      c.lang && c.lang in font.localScript ? [c.lang as keyof typeof font.localScript] : [],
    ),
  );

  const pick = (city: City) => {
    setText(city.name);
    setPicked(city);
    setOpen(false);
    setActive(-1);
    setPickError(null);
    onPick(city);
  };

  const pickPlace = async (place: PlaceCity) => {
    setText(place.name);
    setOpen(false);
    setActive(-1);
    setPickError(null);
    setLoading(place.ref);
    try {
      pick(await pickPlaceCity(place, session));
      setSession(crypto.randomUUID());
    } catch {
      // The name stays as typed text; the rest is filled in by hand.
      setPickError(`${place.name} didn't load from Google. Fill in the rest by hand.`);
      onPick(null);
    } finally {
      setLoading(null);
    }
  };

  const choose = (row: Row) => (row.city ? pick(row.city) : void pickPlace(row.place));

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Keys that confirm an input method's composition (Japanese, Korean…) are not for the list.
    if (event.nativeEvent.isComposing) return;
    const last = rows.length - 1;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        if (rows.length === 0) return;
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
        if (expanded && active >= 0 && rows[active]) {
          event.preventDefault();
          choose(rows[active]);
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

  return (
    <div className={styles.wrap}>
      <TextField
        label={label}
        name={name}
        value={text}
        placeholder={placeholder}
        required={required}
        hint={pickError ?? (loading ? "Looking it up on Google…" : hint)}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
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
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
      />
      <div className={styles.list} hidden={!expanded}>
        <div id={listId} role="listbox" aria-label={`${label} suggestions`}>
          {rows.map((row, i) => {
            const option = {
              id: optionId(i),
              role: "option",
              "aria-selected": i === active,
              className: styles.option,
              // Keep focus in the field; the click picks.
              onMouseDown: (e: MouseEvent) => e.preventDefault(),
              onClick: () => choose(row),
            } as const;
            if (row.place) {
              const { place } = row;
              return (
                <div key={place.ref} {...option}>
                  <span className={styles.name}>{place.name}</span>
                  <span className={styles.meta}>
                    <span>{place.place}</span>
                    <span className={styles.source}>Google Maps</span>
                  </span>
                </div>
              );
            }
            const { city } = row;
            const twin = cities.some((other) => other !== city && other.name === city.name);
            const where = twin && city.region ? `${city.region}, ${city.country}` : city.country;
            return (
              <div key={`${city.name}|${city.lat}|${city.lng}`} {...option}>
                <span className={styles.name}>
                  {city.name}
                  {city.localName && (
                    <>
                      {" "}
                      <span lang={city.lang ?? undefined} className={styles.local}>
                        {city.localName}
                      </span>
                    </>
                  )}
                </span>
                <span className={styles.meta}>
                  <span>{where}</span>
                  {city.population > 0 && (
                    <span className={styles.population}>{compact.format(city.population)}</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
        {note && <p className={styles.note}>{note}</p>}
      </div>
      <output className={styles.status}>
        {expanded ? `${rows.length} ${rows.length === 1 ? "place" : "places"} found` : ""}
      </output>
    </div>
  );
}
