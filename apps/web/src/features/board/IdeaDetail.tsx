import { useState } from "react";
import {
  Button,
  Dialog,
  Icon,
  IconButton,
  LabelTab,
  Pictogram,
  PlaceName,
  PriorityChip,
} from "../../components/index.ts";
import type { Idea, Visit } from "../../data/board.ts";
import { usePlaceDetails, usePlacesEnabled } from "../../data/places.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { AddToDayGrid, dayName } from "./AddToDay.tsx";
import { categoryLabels, formatDuration, googleMapsUrl, type BoardDay } from "./logic.ts";
import styles from "./Board.module.css";

export type IdeaDetailProps = {
  idea: Idea;
  stop?: number;
  lang: string | null;
  days: readonly BoardDay[];
  onAdd: (day: BoardDay) => void;
  onRemove: (visit: Visit) => void;
  onEdit: () => void;
  onDelete: () => void;
  /** Desktop: the pane's own close button. The phone sheet has its own. */
  onClose?: () => void;
};

/** Google lists opening hours from Monday. */
const todayIndex = () => (new Date().getDay() + 6) % 7;

/** Opening hours, fetched live from Google for an Idea with a place; never stored. */
function LiveHours({ idea }: { idea: Idea }) {
  const places = usePlacesEnabled();
  const details = usePlaceDetails(idea.placeRef);
  if (!idea.placeRef) return <dd className={styles.muted}>Not a Google place, so no hours</dd>;
  if (!places.enabled)
    return <dd className={styles.muted}>Shown live from Google when the server has a place key</dd>;
  if (details.isPending) return <dd className={styles.muted}>Loading from Google…</dd>;
  if (details.isError)
    return <dd className={styles.muted}>Couldn't load from Google: {details.error.message}</dd>;
  const lines = details.data.openingHours?.weekdayDescriptions ?? [];
  if (!lines.length) return <dd className={styles.muted}>Google has no opening hours for this place</dd>;
  const today = todayIndex();
  return (
    <dd>
      <ul className={styles.hours} aria-label="Opening hours from Google">
        {lines.map((line, i) => (
          <li key={line} aria-current={i === today ? "date" : undefined}>
            {line}
          </li>
        ))}
      </ul>
    </dd>
  );
}

/** Everything about one Idea, with "Add to a day" and "Open in Google Maps". */
export function IdeaDetail({
  idea,
  stop,
  lang,
  days,
  onAdd,
  onRemove,
  onEdit,
  onDelete,
  onClose,
}: IdeaDetailProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const mapsUrl = googleMapsUrl(idea);
  const live = usePlaceDetails(idea.placeRef);
  const address = idea.address ?? live.data?.address;
  return (
    <div className={onClose ? styles.pane : styles.form}>
      {onClose && (
        <div className={styles.detailHead}>
          <LabelTab>Idea</LabelTab>
          <IconButton icon="close" label="Close details" onClick={onClose} />
        </div>
      )}
      <div className={styles.detailTitle}>
        <Pictogram category={idea.category} stop={stop} size={56} />
        <div>
          <h2 className={styles.detailName}>
            <PlaceName
              name={idea.name}
              local={idea.localName ? { text: idea.localName, lang: lang ?? "" } : undefined}
            />
          </h2>
          {address && <p className={`${styles.meta}`}>{address}</p>}
        </div>
      </div>
      <div className={styles.chipLine}>
        <PriorityChip priority={idea.priority} />
        <span className={styles.hint}>
          <Icon name={ideaCategoryIcons[idea.category]} filled size={20} />
          {categoryLabels[idea.category]}
        </span>
      </div>
      <dl className={styles.facts}>
        <dt>
          <Icon name="timer" size={16} /> Duration
        </dt>
        <dd>About {formatDuration(idea.durationMin)}</dd>
        <dt>
          <Icon name="schedule" size={16} /> Opening hours
        </dt>
        <LiveHours idea={idea} />
        <dt>
          <Icon name="location_on" size={16} /> Place
        </dt>
        <dd>
          {idea.lat !== null && idea.lng !== null ? (
            <span className={styles.mono}>
              {idea.lat.toFixed(4)}, {idea.lng.toFixed(4)}
            </span>
          ) : (
            <span className={styles.muted}>No place: this Idea isn't on the map</span>
          )}
        </dd>
      </dl>
      {idea.notes && <p className={styles.notes}>{idea.notes}</p>}
      {idea.links.length > 0 && (
        <ul className={styles.linkList} aria-label="Links">
          {idea.links.map((link) => (
            <li key={link}>
              <a className={`${styles.link} ${styles.small}`} href={link} target="_blank" rel="noreferrer">
                {link}
              </a>
            </li>
          ))}
        </ul>
      )}

      <section className={styles.section} aria-label="Add to a day">
        <LabelTab as="h3">Add to a day</LabelTab>
        {idea.visits.length > 0 && (
          <p className={`${styles.small}`}>Scheduled on {idea.visits.map((v) => dayName(v)).join(", ")}</p>
        )}
        <AddToDayGrid idea={idea} days={days} onAdd={onAdd} onRemove={onRemove} />
      </section>

      <div className={styles.actions}>
        {mapsUrl && (
          <a className={styles.linkButton} href={mapsUrl} target="_blank" rel="noreferrer">
            <Icon name="open_in_new" size={20} />
            Open in Google Maps
          </a>
        )}
        <Button icon="edit" onClick={onEdit}>
          Edit
        </Button>
        <Button variant="danger" icon="delete" onClick={() => setConfirmDelete(true)}>
          Delete
        </Button>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        label="Delete Idea"
        title={`Delete ${idea.name}?`}
        actions={
          <>
            <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmDelete(false);
                onDelete();
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p>
          {idea.visits.length
            ? `It is scheduled on ${idea.visits.map((v) => dayName(v)).join(", ")}; those Visits are removed too.`
            : "It isn't scheduled on any day."}
        </p>
      </Dialog>
    </div>
  );
}
