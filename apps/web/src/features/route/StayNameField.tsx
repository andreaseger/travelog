// The ARIA combobox pattern, as in CityField: focus and keys stay in the text field, which points
// at the current option with aria-activedescendant.
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/interactive-supports-focus, jsx-a11y/click-events-have-key-events */
import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Button } from "../../components/Button.tsx";
import { TextField } from "../../components/Field.tsx";
import {
  STAY_SEARCH_MIN,
  placeSourceName,
  usePlacesEnabled,
  useStayPlaces,
  type PlaceSuggestion,
} from "../../data/places.ts";
import combo from "../CityField.module.css";
import styles from "./Stay.module.css";

/** A place picked for the Stay: its ref is stored, `where` is the source's address and only shown. */
export type StayPlace = { ref: string; where: string | null };

/**
 * A Stay's name, which is also a search for hotels and other lodging near the Destination when
 * the server has a place search. Picking a suggestion takes its name (the user's from then on, ADR
 * 0002) and links the place, whose pin the server looks up on saving; typing never drops the link,
 * only Unlink does. Any name can be typed, and without a search it is a plain text field.
 */
export function StayNameField({
  value,
  onChange,
  place,
  onPlace,
  search,
}: {
  value: string;
  onChange: (name: string) => void;
  /** The linked place, or null. */
  place: StayPlace | null;
  onPlace: (place: StayPlace | null) => void;
  /** Where to look: the Destination of the Stop; and the Autocomplete session. */
  search: { tripId: string; destinationId: string; session: string } | null;
}) {
  const places = usePlacesEnabled();
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();

  // Google is asked after a pause in typing, to save its daily quota.
  useEffect(() => {
    const pause = setTimeout(() => setTyped(value.trim()), 300);
    return () => clearTimeout(pause);
  }, [value]);
  const searching = !!search && places.enabled && open;
  const suggestions = useStayPlaces(
    search?.tripId ?? "",
    search?.destinationId ?? "",
    typed,
    search?.session ?? "",
    searching,
  );
  const options = (searching && value.trim().length >= STAY_SEARCH_MIN && suggestions.data) || [];
  const expanded = options.length > 0;
  const optionId = (i: number) => `${listId}-${i}`;
  const activeId = expanded && active >= 0 ? optionId(active) : undefined;

  const choose = (suggestion: PlaceSuggestion) => {
    onChange(suggestion.mainText);
    onPlace({ ref: suggestion.ref, where: suggestion.secondaryText });
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Keys that confirm an input method's composition (Japanese, Korean…) are not for the list.
    if (event.nativeEvent.isComposing || !expanded) return;
    const last = options.length - 1;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const down = event.key === "ArrowDown";
      setActive((i) => (down ? (i >= last ? 0 : i + 1) : i <= 0 ? last : i - 1));
    } else if (event.key === "Enter" && active >= 0 && options[active]) {
      event.preventDefault();
      choose(options[active]);
    } else if (event.key === "Escape") {
      // Close the list, not the sheet or dialog around the form.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  };

  const hint =
    search && places.enabled
      ? `Type ${STAY_SEARCH_MIN} letters to search hotels on Google Maps, or any name.`
      : undefined;
  const error = searching && suggestions.isError ? suggestions.error.message : undefined;

  return (
    <div className={styles.nameField}>
      <div className={combo.wrap}>
        <TextField
          label="Name"
          name="name"
          required
          value={value}
          hint={hint}
          error={error}
          icon={search && places.enabled ? "search" : undefined}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={activeId}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
        />
        <div className={combo.list} hidden={!expanded}>
          <div id={listId} role="listbox" aria-label="Places to stay">
            {options.map((s, i) => (
              <div
                key={s.ref}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className={combo.option}
                // Keep focus in the field; the click picks.
                onMouseDown={(e: MouseEvent) => e.preventDefault()}
                onClick={() => choose(s)}
              >
                <span className={combo.name}>{s.mainText}</span>
                <span className={combo.meta}>
                  <span>{s.secondaryText}</span>
                  <span className={combo.source}>{placeSourceName(s.ref)}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <output className={combo.status}>
          {expanded ? `${options.length} ${options.length === 1 ? "place" : "places"} found` : ""}
        </output>
      </div>
      {place && (
        <p className={styles.linked}>
          <span>
            Linked to {placeSourceName(place.ref)}
            {place.where ? `: ${place.where}` : ""}. Its pin comes from there; the name is yours.
          </span>
          <Button variant="quiet" icon="link_off" onClick={() => onPlace(null)}>
            Unlink
          </Button>
        </p>
      )}
    </div>
  );
}
