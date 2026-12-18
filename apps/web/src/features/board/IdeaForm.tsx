import { useState, type FormEvent } from "react";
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
import { useMapsKey, type LatLng } from "../../map/index.ts";
import { categoryLabels, priorityLabels } from "./logic.ts";
import styles from "./Board.module.css";

/**
 * Reserved for adding an Idea from Google: search Google Places or paste a Google Maps link. The
 * server endpoints for it come later, so it is shown disabled with the reason.
 */
function PlacesSlot() {
  const key = useMapsKey();
  const reason = key.isPending
    ? "Checking for a Google Maps key…"
    : key.data
      ? "Coming soon: Google Places search isn't connected yet."
      : "Needs a Google Maps key on the server. Add the Idea by hand or drop a pin.";
  return (
    <div className={styles.slot} data-slot="google-places">
      <TextField
        label="Search Google Places or paste a Google Maps link"
        icon="search"
        disabled
        placeholder="Sensō-ji, or https://maps.app.goo.gl/…"
        hint={reason}
      />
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
  onCancel: () => void;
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
  onCancel,
}: IdeaFormProps) {
  const [name, setName] = useState(idea?.name ?? "");
  const [localName, setLocalName] = useState(idea?.localName ?? "");
  const [category, setCategory] = useState<IdeaCategory>(idea?.category ?? "activity");
  const [priority, setPriority] = useState<Priority>(idea?.priority ?? "want");
  const [duration, setDuration] = useState(String(idea?.durationMin ?? 60));
  const [notes, setNotes] = useState(idea?.notes ?? "");
  const [links, setLinks] = useState((idea?.links ?? []).join("\n"));
  const [tried, setTried] = useState(false);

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

  return (
    <form
      className={styles.form}
      onSubmit={submit}
      noValidate
      aria-label={idea ? `Edit ${idea.name}` : "New Idea"}
    >
      {!idea && <PlacesSlot />}
      <TextField
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={tried ? errors.name : undefined}

        required
      />
      <TextField
        label="Local name (optional)"
        value={localName}
        onChange={(e) => setLocalName(e.target.value)}
      />
      <div className={styles.fieldRow}>
        <Select
          label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value as IdeaCategory)}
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
      <TextArea label="Notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <TextArea
        label="Links, one per line"
        rows={2}
        value={links}
        onChange={(e) => setLinks(e.target.value)}
        error={tried ? errors.links : undefined}
      />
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
