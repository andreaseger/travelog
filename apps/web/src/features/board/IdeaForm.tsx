import { useState, type FormEvent } from "react";
import {
  Button,
  Icon,
  MarkShape,
  Select,
  TextArea,
  TextField,
  type IdeaCategory,
  type Priority,
} from "../../components/index.ts";
import type { Idea, IdeaChange } from "../../data/board.ts";
import {
  pickPlace,
  type IdeaFromPlaceInput,
  type PickedPlace,
  type PlaceSuggestion,
} from "../../data/places.ts";
import type { LatLng } from "../../map/index.ts";
import { categoryLabels, priorityLabels } from "./logic.ts";
import { isWebLink, usePlaceSearch } from "./usePlaceSearch.ts";
import { HideLocalName } from "../HideLocalName.tsx";
import route from "../route/Route.module.css";
import styles from "./Board.module.css";

/** The Destination the Idea is for: search is biased to its spot, the local name is in its language. */
export type PlaceContext = { near: LatLng | null; lang: string | null };

/**
 * Adding an Idea from a place: search (open data, Google for what that misses) or paste a Google
 * Maps link. A picked place fills the form below so it can be adjusted before adding.
 */
function PlaceSearch({
  context,
  start,
  picked,
  busy,
  onPick,
  onClear,
  onLink,
}: {
  context: PlaceContext;
  /** What was typed before the form opened. */
  start?: string;
  picked: boolean;
  busy?: boolean;
  onPick: (place: PickedPlace) => void;
  onClear: () => void;
  onLink: (url: string) => void;
}) {
  const search = usePlaceSearch(context.near, { start, active: !picked });
  const { places, text, typed, link, suggestions } = search;
  const [picking, setPicking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (suggestion: PlaceSuggestion) => {
    setPicking(suggestion.ref);
    setError(null);
    try {
      onPick(await pickPlace(suggestion.ref, search.session, context.lang));
      search.setText(suggestion.mainText);
      search.endSession();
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
          search.setText(e.target.value);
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
      {search.canAskGoogle && (
        <Button variant="text" icon="search" onClick={search.askGoogle}>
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

type FormIdea = Pick<
  Idea,
  "name" | "localName" | "localNameHidden" | "category" | "durationMin" | "notes" | "links"
> &
  Partial<Pick<Idea, "priority" | "ownNotes" | "ownDurationMin">>;

/** What the form has filled in; notes and duration are left out when the Trip's own ones are set instead. */
export type IdeaFormInput = IdeaChange & { name: string };

export type IdeaFormProps = {
  /** The Idea to edit, or nothing for a new one. */
  idea?: FormIdea;
  /** In All Ideas: nothing that a Trip says for itself, like the priority. */
  shared?: boolean;
  /** The location: the Idea's, a dropped pin, or none (a non-place Idea). */
  pin: LatLng | null;
  onClearPin: () => void;
  /** Desktop: starts pin mode, so the next click on the map sets the location. */
  onPickOnMap?: () => void;
  picking?: boolean;
  busy?: boolean;
  /** Shown above the actions when saving failed. */
  error?: string;
  onSave: (input: IdeaFormInput, ideaOnly: boolean) => void;
  /** New Ideas: what was typed before the form opened, a name or a pasted link. */
  start?: string;
  /** New Ideas on a day ("Fri 10"): saving also schedules it there, unless "Idea only" is chosen. */
  day?: string;
  /** New Ideas: where place search looks and which language the local name is in. */
  placeContext?: PlaceContext;
  /** Saves a new Idea from a picked place or a pasted link. */
  onSaveFromPlace?: (input: IdeaFromPlaceInput, ideaOnly: boolean) => void;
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
  start = "",
  day,
  shared,
}: IdeaFormProps) {
  const hadOwn = (idea?.ownNotes ?? idea?.ownDurationMin ?? null) !== null;
  const [own, setOwn] = useState(hadOwn);
  const [name, setName] = useState(idea?.name ?? (isWebLink(start) ? "" : start));
  const [localName, setLocalName] = useState(idea?.localName ?? "");
  const [localHidden, setLocalHidden] = useState(idea?.localNameHidden ?? false);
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

  const durationTyped = duration !== String(idea?.durationMin ?? 60);
  /** What the Trip has of its own already, or was changed; the other one stays shared. */
  const keepsOwn = {
    ...((!hadOwn || idea?.ownNotes != null || notes !== idea?.notes) && { ownNotes: notes }),
    ...((!hadOwn || idea?.ownDurationMin != null || durationTyped) && { ownDurationMin: minutes }),
  };

  const save = (ideaOnly: boolean) => {
    setTried(true);
    if (errors.name || errors.duration || errors.links) return;
    if (placeRef && onSaveFromPlace)
      return onSaveFromPlace(
        {
          ref: placeRef,
          name: name.trim(),
          localName: localName.trim() || null,
          category,
          priority,
          // A place that is known already keeps its duration.
          durationMin: durationTyped ? minutes : undefined,
          notes,
          links: linkList,
        },
        ideaOnly,
      );
    onSave(
      {
        name: name.trim(),
        localName: localName.trim() || null,
        ...(idea && { localNameHidden: localHidden }),
        category,
        ...(!shared && { priority }),
        ...(own
          ? keepsOwn
          : hadOwn
            ? { ownNotes: null, ownDurationMin: null }
            : { notes, durationMin: minutes }),
        links: linkList,
        lat: pin?.lat ?? null,
        lng: pin?.lng ?? null,
      },
      ideaOnly,
    );
  };

  const localField = (
    <>
      <TextField
        label="Local name (optional)"
        value={localName}
        onChange={(e) => setLocalName(e.target.value)}
      />
      {idea && localName.trim() && <HideLocalName hidden={localHidden} onChange={setLocalHidden} />}
    </>
  );
  // Back to what all Trips share, which this Trip doesn't have at hand.
  const dropsOwn = hadOwn && !own;
  const durationField = !dropsOwn && (
    <TextField
      label="Duration"
      type="number"
      inputMode="numeric"
      min={0}
      max={1440}
      step={15}
      suffix="min"
      value={duration}
      onChange={(e) => setDuration(e.target.value)}
      error={tried ? errors.duration : undefined}
    />
  );
  const notesFields = (
    <>
      {!dropsOwn && (
        <TextArea label="Notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      )}
      {idea && !shared && (
        <label className={route.check}>
          <input type="checkbox" checked={own} onChange={(event) => setOwn(event.target.checked)} />
          <span>
            Notes and duration only for this Trip
            <small>
              {own
                ? "Other Trips keep the shared ones."
                : dropsOwn
                  ? "Saving goes back to the shared ones."
                  : "What you change here shows on every Trip."}
            </small>
          </span>
        </label>
      )}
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
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save(!day);
      }}
      noValidate
      aria-label={idea ? `Edit ${idea.name}` : "New Idea"}
    >
      {!idea && placeContext && onSaveFromPlace && (
        <PlaceSearch
          context={placeContext}
          start={isWebLink(start) ? start : ""}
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
            onSaveFromPlace(
              {
                url,
                name: name.trim() || undefined,
                localName: localName.trim() || undefined,
                category: categoryTouched ? category : undefined,
                priority,
                // A place that is known already keeps its duration.
                durationMin: durationTyped ? minutes : undefined,
                notes,
                links: linkList,
              },
              !day,
            );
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
        {!shared && (
          <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {Object.entries(priorityLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        )}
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
            <Button variant="text" icon="add_location_alt" aria-pressed={picking} onClick={onPickOnMap}>
              {picking ? "Click the map…" : pin ? "Move the pin" : "Drop a pin on the map"}
            </Button>
          )}
          {pin && (
            <Button variant="text" icon="location_off" onClick={onClearPin}>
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
        <p className={styles.formError} role="alert">
          <MarkShape status="conflict" size={11} />
          {error}
        </p>
      )}
      <div className={styles.formActions}>
        <Button variant="primary" type="submit" busy={busy}>
          {idea ? "Save" : day ? `Add to ${day}` : "Add Idea"}
        </Button>
        {day && (
          <Button onClick={() => save(true)} busy={busy}>
            Idea only
          </Button>
        )}
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
