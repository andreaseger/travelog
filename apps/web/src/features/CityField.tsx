// The ARIA combobox pattern: focus and keys stay in the text field, which points at the current
// option with aria-activedescendant. So the list can't be a native select, and the options are
// neither focusable nor keyed themselves.
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/interactive-supports-focus, jsx-a11y/click-events-have-key-events */
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { TextField } from "../components/Field.tsx";
import { type City, useCitySuggestions } from "../data/cities.ts";
import { useScriptFonts } from "../design/fonts.ts";
import { font } from "../design/tokens.ts";
import styles from "./CityField.module.css";

export type { City } from "../data/cities.ts";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/**
 * A place name with city suggestions: an ARIA combobox over a text field. Arrow keys move through
 * the list, Enter picks, Escape closes it. Picking a city calls `onPick` with it; typing anything
 * else keeps the text as it is and calls `onPick(null)`, so the form can drop what the pick filled
 * in. Offline, or for a name that isn't listed, it is a plain text field.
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
  const listId = useId();

  useEffect(() => {
    const timer = setTimeout(() => setTyped(text), 120);
    return () => clearTimeout(timer);
  }, [text]);
  const suggestions = useCitySuggestions(typed, open && !picked);
  const cities = (text.trim() && suggestions.data) || [];
  const expanded = open && !picked && cities.length > 0;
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
    onPick(city);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Keys that confirm an input method's composition (Japanese, Korean…) are not for the list.
    if (event.nativeEvent.isComposing) return;
    const last = cities.length - 1;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        if (cities.length === 0) return;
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
        if (expanded && active >= 0 && cities[active]) {
          event.preventDefault();
          pick(cities[active]);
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
        hint={hint}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(-1);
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
      <div
        id={listId}
        role="listbox"
        aria-label={`${label} suggestions`}
        className={styles.list}
        hidden={!expanded}
      >
        {cities.map((city, i) => {
          const twin = cities.some((other) => other !== city && other.name === city.name);
          const place = twin && city.region ? `${city.region}, ${city.country}` : city.country;
          return (
            <div
              key={`${city.name}|${city.lat}|${city.lng}`}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              className={styles.option}
              // Keep focus in the field; the click picks.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(city)}
            >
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
                <span>{place}</span>
                {city.population > 0 && (
                  <span className={styles.population}>{compact.format(city.population)}</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
      <output className={styles.status}>
        {expanded ? `${cities.length} ${cities.length === 1 ? "city" : "cities"} found` : ""}
      </output>
    </div>
  );
}
