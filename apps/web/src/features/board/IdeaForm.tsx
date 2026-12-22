import { useEffect, useState, type FormEvent } from "react";
import {
  Button,
  Icon,
  Select,
  TextArea,
  TextField,
  type IdeaCategory,
  type Priority,
} from "../../components/index.ts";
import type { Idea, IdeaInput } from "../../data/board.ts";
import {
  pickPlace,
  useAutocomplete,
  usePlacesEnabled,
  type IdeaFromPlaceInput,
  type PickedPlace,
  type PlaceSuggestion,
} from "../../data/places.ts";
import type { LatLng } from "../../map/index.ts";
import { categoryLabels, priorityLabels } from "./logic.ts";
import styles from "./Board.module.css";

/** The Destination the Idea is for: search is biased to its spot, the local name is in its language. */
export type PlaceContext = { near: LatLng | null; lang: string | null };

/**
 * Adding an Idea from a place: search (open data, Google for what that misses) or paste a Google
 * Maps link. A picked place fills the form below so it can be adjusted before adding.
 */
function PlaceSearch({
  context,
  picked,
  busy,
  onPick,
  onClear,
  onLink,
}: {
  context: PlaceContext;
  picked: boolean;
  busy?: boolean;
  onPick: (place: PickedPlace) => void;
  onClear: () => void;
  onLink: (url: string) => void;
}) {
  const places = usePlacesEnabled();
  const { google } = places;
  const [text, setText] = useState("");
  const [typed, setTyped] = useState("");
  // One Autocomplete session per search: from the first keystroke to the pick.
  const [session, setSession] = useState(() => crypto.randomUUID());
  const [picking, setPicking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The search for which the person asked Google instead; typing on starts afresh.
  const [googleFor, setGoogleFor] = useState<string | null>(null);
  const link = isWebLink(text.trim()) ? text.trim() : null;

  useEffect(() => {
    const timer = setTimeout(() => setTyped(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const suggestions = useAutocomplete(
    typed,
    session,
    context.near,
    places.enabled && !link && !picked,
    googleFor === typed ? "google" : "auto",
  );

  const pick = async (suggestion: PlaceSuggestion) => {
    setPicking(suggestion.ref);
    setError(null);
    try {
      onPick(await pickPlace(suggestion.ref, session, context.lang));
      setText(suggestion.mainText);
      setSession(crypto.randomUUID());
    } catch (e) {
      setError(e instanceof Error ? e.message : "The place didn't load. Try again.");
    } finally {
      setPicking(null);
    }
  };

  const hint = places.pending
    ? "Checking for place search…"
    : places.enabled
      ? "Pick a place to fill in the form, or paste a link."
      : "Place search is off on this server. Pasting a Google Maps link works.";
  const list = suggestions.data ?? [];
  return (
    <div className={styles.slot} data-slot="places">
      <TextField
        label={places.enabled ? "Search places or paste a Google Maps link" : "Paste a Google Maps link"}
        icon={places.enabled ? "search" : "link"}
        autoComplete="off"
        enterKeyHint="search"
        placeholder={
          places.enabled ? "Search places, or paste a Google Maps link" : "Paste a Google Maps link"
        }
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (picked) onClear();
        }}
        hint={picked ? "Filled in from the place: change anything before adding." : hint}
        error={error ?? (suggestions.isError ? suggestions.error.message : undefined)}
      />
      {link && (
        <Button icon="add_location_alt" busy={busy} onClick={() => onLink(link)}>
          Add from this link
        </Button>
      )}
      {!link && !picked && list.length > 0 && (
        <ul className={styles.suggestions} aria-label="Places found">
          {list.map((s) => (
            <li key={s.ref}>
              <button
                type="button"
                className={styles.suggestion}
                aria-busy={picking === s.ref || undefined}
                disabled={!!picking}
                onClick={() => void pick(s)}
              >
                <Icon name={picking === s.ref ? "progress_activity" : "location_on"} size={20} />
                <span>
                  <strong>{s.mainText}</strong>
                  {s.secondaryText && <span className={styles.muted}> {s.secondaryText}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!link &&
        !picked &&
        places.enabled &&
        typed.length >= 2 &&
        suggestions.isSuccess &&
        list.length === 0 && (
          <p className={`${styles.small} ${styles.muted}`}>No places found for “{typed}”.</p>
        )}
      {google && !link && !picked && typed.length >= 3 && suggestions.isSuccess && googleFor !== typed && (
        <Button variant="quiet" icon="search" onClick={() => setGoogleFor(typed)}>
          Search Google instead
        </Button>
      )}
    </div>
  );
}

const fromLines = (text: string) =>
  text
    .split(/\s*\n\s*/)
    .map((l) => l.trim())
    .filter(Boolean);

function isWebLink(text: string) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export type IdeaFormProps = {
  /** The Idea to edit, or nothing for a new one. */
  idea?: Idea;
  /** The location: the Idea's, a dropped pin, or none (a non-place Idea). */
  pin: LatLng | null;
  onClearPin: () => void;
  /** Desktop: starts pin mode, so the next click on the map sets the location. */
  onPickOnMap?: () => void;
  picking?: boolean;
  busy?: boolean;
  /** Shown above the actions when saving failed. */
  error?: string;
  onSave: (input: IdeaInput) => void;
  /** New Ideas: where place search looks and which language the local name is in. */
  placeContext?: PlaceContext;
  /** Saves a new Idea from a picked place or a pasted link. */
  onSaveFromPlace?: (input: IdeaFromPlaceInput) => void;
  /** A picked place moves the pin to it. */
  onPin?: (at: LatLng | null) => void;
  onCancel: () => void;
  /** Out and about: only what's needed, the other fields folded away. */
  quick?: boolean;
};

/** Adding an Idea by hand (or from a dropped pin), and editing one. */
export function IdeaForm({
  idea,
  pin,
  onClearPin,
  onPickOnMap,
  picking,
  busy,
  error,
  onSave,
  placeContext,
  onSaveFromPlace,
  onPin,
  onCancel,
  quick,
}: IdeaFormProps) {
  const [name, setName] = useState(idea?.name ?? "");
  const [localName, setLocalName] = useState(idea?.localName ?? "");
  const [category, setCategory] = useState<IdeaCategory>(idea?.category ?? "activity");
  const [priority, setPriority] = useState<Priority>(idea?.priority ?? "want");
  const [duration, setDuration] = useState(String(idea?.durationMin ?? 60));
  const [notes, setNotes] = useState(idea?.notes ?? "");
  const [links, setLinks] = useState((idea?.links ?? []).join("\n"));
  const [tried, setTried] = useState(false);
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [placeRef, setPlaceRef] = useState<string | null>(null);

  const minutes = Number(duration);
  const linkList = fromLines(links);
  const errors = {
    name: name.trim() ? undefined : "Give the Idea a name",
    duration:
      Number.isInteger(minutes) && minutes >= 0 && minutes <= 24 * 60
        ? undefined
        : "Enter minutes, from 0 to 1440",
    links: linkList.every(isWebLink) ? undefined : "Each line must be a web link starting with https://",
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (errors.name || errors.duration || errors.links) return;
    if (placeRef && onSaveFromPlace)
      return onSaveFromPlace({
        ref: placeRef,
        name: name.trim(),
        localName: localName.trim() || null,
        category,
        priority,
        durationMin: minutes,
        notes,
        links: linkList,
      });
    onSave({
      name: name.trim(),
      localName: localName.trim() || null,
      category,
      priority,
      durationMin: minutes,
      notes,
      links: linkList,
      lat: pin?.lat ?? null,
      lng: pin?.lng ?? null,
    });
  };

  const localField = (
    <TextField
      label="Local name (optional)"
      value={localName}
      onChange={(e) => setLocalName(e.target.value)}
    />
  );
  const durationField = (
    <TextField
      label="Duration"
      type="number"
      inputMode="numeric"
      min={0}
      max={1440}
      step={15}
      mono
      suffix="min"
      value={duration}
      onChange={(e) => setDuration(e.target.value)}
      error={tried ? errors.duration : undefined}
    />
  );
  const notesFields = (
    <>
      <TextArea label="Notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <TextArea
        label="Links, one per line"
        rows={2}
        value={links}
        onChange={(e) => setLinks(e.target.value)}
        error={tried ? errors.links : undefined}
      />
    </>
  );

  return (
    <form
      className={styles.form}
      onSubmit={submit}
      noValidate
      aria-label={idea ? `Edit ${idea.name}` : "New Idea"}
    >
      {!idea && placeContext && onSaveFromPlace && (
        <PlaceSearch
          context={placeContext}
          picked={!!placeRef}
          busy={busy}
          onPick={(place) => {
            setPlaceRef(place.ref);
            setName(place.name);
            setLocalName(place.localName ?? "");
            setCategory(place.category);
            onPin?.(place.location);
          }}
          onClear={() => setPlaceRef(null)}
          onLink={(url) => {
            setTried(true);
            if (errors.duration || errors.links) return;
            // The server names the Idea from the link unless one was typed.
            onSaveFromPlace({
              url,
              name: name.trim() || undefined,
              localName: localName.trim() || undefined,
              category: categoryTouched ? category : undefined,
              priority,
              durationMin: minutes,
              notes,
              links: linkList,
            });
          }}
        />
      )}
      <TextField
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={tried ? errors.name : undefined}

        required
      />
      {!quick && localField}
      <div className={styles.fieldRow}>
        <Select
          label="Category"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value as IdeaCategory);
            setCategoryTouched(true);
          }}
        >
          {Object.entries(categoryLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
          {Object.entries(priorityLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {!quick && durationField}
      <div className={styles.section}>
        <span className={styles.hint}>
          <Icon name="location_on" size={20} />
          {pin ? (
            <span className={styles.mono}>
              {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
            </span>
          ) : (
            <span className={styles.muted}>No place yet</span>
          )}
        </span>
        <div className={styles.pinLine}>
          {onPickOnMap && (
            <Button variant="quiet" icon="add_location_alt" aria-pressed={picking} onClick={onPickOnMap}>
              {picking ? "Click the map…" : pin ? "Move the pin" : "Drop a pin on the map"}
            </Button>
          )}
          {pin && (
            <Button variant="quiet" icon="location_off" onClick={onClearPin}>
              Remove the place
            </Button>
          )}
        </div>
      </div>
      {quick ? (
        <details className={styles.more}>
          <summary>Local name, duration, notes, links</summary>
          {localField}
          {durationField}
          {notesFields}
        </details>
      ) : (
        notesFields
      )}
      {error && (
        <p className={styles.hint} role="alert">
          <Icon name="warning" filled size={20} />
          {error}
        </p>
      )}
      <div className={styles.formActions}>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" type="submit" busy={busy}>
          {idea ? "Save" : "Add Idea"}
        </Button>
      </div>
    </form>
  );
}
