import { useState, type ReactNode } from "react";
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
import { placeSourceName, usePlaceDetails, usePlacesEnabled } from "../../data/places.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { AddToDayGrid, dayName } from "./AddToDay.tsx";
import { categoryLabels, formatDuration, hasPlace, type BoardDay } from "./logic.ts";
import styles from "./Board.module.css";

export type IdeaDetailProps = {
  idea: Idea;
  stop?: number;
  lang: string | null;
  /** Where it is: "Nara, 30 km away". */
  where?: string | null;
  days: readonly BoardDay[];
  /** What to do with it on the day shown: "Add to Fri 10" or "Move to Fri 10". */
  main?: { label: string; icon: string; onClick: () => void };
  onAdd: (date: string) => void;
  onRemove: (visit: Visit) => void;
  /** Counting it as in a Destination's city wherever it is, or no longer. */
  keep?: ReactNode;
  onEdit: () => void;
  onDelete: () => void;
  /** Desktop: the pane's own close button. The phone sheet has its own. */
  onClose?: () => void;
};

/** Google lists opening hours from Monday. */
const todayIndex = () => (new Date().getDay() + 6) % 7;

/** Opening hours from the place's source, which our server keeps after the first lookup. */
export function PlaceHours({ idea }: { idea: Idea }) {
  const places = usePlacesEnabled();
  const details = usePlaceDetails(idea.placeRef);
  if (!idea.placeRef) return <dd className={styles.muted}>Not linked to a place, so no hours</dd>;
  const source = placeSourceName(idea.placeRef);
  if (!details.data) {
    if (!places.enabled) return <dd className={styles.muted}>Place search is off on this server</dd>;
    if (details.isError)
      return (
        <dd className={styles.muted}>
          Couldn't load from {source}: {details.error.message}
        </dd>
      );
    return <dd className={styles.muted}>Loading…</dd>;
  }
  const lines = details.data.openingHours?.weekdayDescriptions ?? [];
  if (!lines.length) return <dd className={styles.muted}>{source} has no opening hours for this place</dd>;
  // Google gives one line per weekday; OpenStreetMap its own rules, which name no single day.
  const today = lines.length === 7 ? todayIndex() : -1;
  return (
    <dd>
      <ul className={styles.hours} aria-label={`Opening hours from ${source}`}>
        {lines.map((line, i) => (
          <li key={line} aria-current={i === today ? "date" : undefined}>
            {line}
          </li>
        ))}
      </ul>
    </dd>
  );
}

const sourceCredit = (ref: string) =>
  ref.startsWith("osm:") ? "© OpenStreetMap contributors" : "from Google";

/** Everything about one Idea, with "Add to a day" and "Open in" the map app. */
export function IdeaDetail({
  idea,
  stop,
  lang,
  where,
  days,
  main,
  onAdd,
  onRemove,
  keep,
  onEdit,
  onDelete,
  onClose,
}: IdeaDetailProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const maps = useMapLinks();
  const place = usePlaceDetails(idea.placeRef).data;
  const address = idea.address ?? place?.address;
  const website = place?.website && !idea.links.includes(place.website) ? place.website : null;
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
          {where && <p className={styles.meta}>{where}</p>}
          {address && <p className={styles.meta}>{address}</p>}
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
        <PlaceHours idea={idea} />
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
          {place && <span className={`${styles.small} ${styles.muted}`}> {sourceCredit(place.ref)}</span>}
        </dd>
        {website && (
          <>
            <dt>
              <Icon name="link" size={16} /> Website
            </dt>
            <dd>
              <a className={`${styles.link} ${styles.small}`} href={website} target="_blank" rel="noreferrer">
                {website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
              </a>
            </dd>
          </>
        )}
      </dl>
      {main && (
        <Button variant="primary" icon={main.icon} fullWidth onClick={main.onClick}>
          {main.label}
        </Button>
      )}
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
        {hasPlace(idea) && (
          <a className={styles.linkButton} {...maps.place(idea)}>
            <Icon name="open_in_new" size={20} />
            Open in {maps.name}
          </a>
        )}
        {keep}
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
