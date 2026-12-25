import { useState, type ReactNode } from "react";
import {
  Button,
  DetailActions,
  DetailHead,
  Details,
  DetailSection,
  Dialog,
  Facts,
  IconButton,
  LinkButton,
  PriorityText,
  separated,
  type LocalName,
} from "../../components/index.ts";
import type { Idea, Visit } from "../../data/board.ts";
import { placeSourceName, usePlaceDetails } from "../../data/places.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import { AddToDayGrid, dayName } from "./AddToDay.tsx";
import { categoryLabels, formatDuration, hasPlace, type BoardDay } from "./logic.ts";
import { DocumentsSection } from "../documents/DocumentsSection.tsx";
import { GuideCredit } from "../suggestions/GuideCredit.tsx";
import { OpeningHours, useLoadHours } from "../OpeningHours.tsx";
import type { LocalNow } from "../tripClock.ts";
import styles from "./Board.module.css";

export type IdeaDetailProps = {
  tripId: string;
  idea: Idea;
  /** Its local name, if the Trip shows it. */
  local: LocalName | undefined;
  /** Where it is: "Nara, 30 km away". */
  where?: string | null;
  days: readonly BoardDay[];
  /** The date and time where the traveller is. */
  now: LocalNow;
  /** What to do with it on the day shown: "Add to Fri 10" or "Move to Fri 10". */
  main?: { label: string; icon: string; onClick: () => void };
  onAdd: (date: string) => void;
  onRemove: (visit: Visit) => void;
  /** Counting it as in a Destination's city wherever it is, or no longer. */
  keep?: ReactNode;
  onEdit: () => void;
  onDelete: () => void;
  onClose?: () => void;
};

/** The credit in words; Wikivoyage's has links and a fact of its own (GuideCredit). */
export const sourceCredit = (ref: string) =>
  ref.startsWith("osm:") ? "© OpenStreetMap contributors" : `from ${placeSourceName(ref)}`;

export const bareLink = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** Everything about one Idea, with "Put it on a day" and the way into the map app. */
export function IdeaDetail({
  tripId,
  idea,
  local,
  where,
  days,
  now,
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
  const underWay = days.some((d) => d.date <= now.date) && days.some((d) => d.date >= now.date);
  useLoadHours(tripId, idea);
  const place = usePlaceDetails(idea.placeRef).data;
  const guide = place?.guide;
  const address = idea.address ?? place?.address;
  const website = place?.website && !idea.links.includes(place.website) ? place.website : null;
  const links = [...(website ? [website] : []), ...idea.links];
  return (
    <Details>
      <DetailHead
        icon={ideaCategoryIcons[idea.category]}
        kind={separated(["Idea", categoryLabels[idea.category]])}
        title={idea.name}
        local={local}
        actions={
          <>
            <IconButton icon="edit" label="Edit" onClick={onEdit} />
            <IconButton icon="delete" label="Delete" onClick={() => setConfirmDelete(true)} />
          </>
        }
        onClose={onClose}
      />
      <Facts
        facts={[
          guide?.description && { label: "About", value: guide.description },
          { label: "Priority", value: <PriorityText priority={idea.priority} /> },
          { label: "Duration", value: `About ${formatDuration(idea.durationMin)}` },
          (!!idea.hours || !!idea.placeRef) && {
            label: "Opening hours",
            // The usual week says enough until the Trip is under way.
            value: <OpeningHours idea={idea} date={underWay ? now.date : null} now={now} />,
          },
          guide?.price && { label: "Price", value: guide.price },
          {
            label: "Place",
            value: (
              <>
                {where && <p>{where}</p>}
                {address && <p>{address}</p>}
                {guide?.directions && <p className={styles.quiet}>{guide.directions}</p>}
                {idea.lat !== null && idea.lng !== null ? (
                  <p className={styles.quiet}>
                    {separated([
                      `${idea.lat.toFixed(4)}, ${idea.lng.toFixed(4)}`,
                      place && !guide && sourceCredit(place.ref),
                    ])}
                  </p>
                ) : (
                  <p>No place yet, so it isn't on the map</p>
                )}
              </>
            ),
          },
          guide && place?.phone && { label: "Phone", value: place.phone },
          idea.notes && { label: "Notes", value: <span className={styles.notes}>{idea.notes}</span> },
          links.length > 0 && {
            label: links.length > 1 ? "Links" : "Link",
            value: (
              <ul aria-label="Links">
                {links.map((link) => (
                  <li key={link}>
                    <a href={link} target="_blank" rel="noreferrer">
                      {bareLink(link)}
                    </a>
                  </li>
                ))}
              </ul>
            ),
          },
          guide && { label: "Source", value: <GuideCredit url={guide.url} /> },
        ]}
      />
      <DetailSection title="Put it on a day">
        {idea.visits.length > 0 && (
          <p className={styles.quiet}>Planned on {idea.visits.map((v) => dayName(v)).join(", ")}</p>
        )}
        {main && (
          <Button variant="primary" icon={main.icon} fullWidth onClick={main.onClick}>
            {main.label}
          </Button>
        )}
        <AddToDayGrid idea={idea} days={days} today={now.date} onAdd={onAdd} onRemove={onRemove} />
      </DetailSection>
      <DocumentsSection tripId={tripId} ownerType="idea" ownerId={idea.id} name={idea.name} />
      {(hasPlace(idea) || keep) && (
        <DetailActions>
          {hasPlace(idea) && (
            <LinkButton variant="text" icon="open_in_new" {...maps.place(idea)}>
              {maps.name}
            </LinkButton>
          )}
          {keep}
        </DetailActions>
      )}

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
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
            ? `It is planned on ${idea.visits.map((v) => dayName(v)).join(", ")}; those Visits are removed too.`
            : "It isn't planned on any day."}
        </p>
      </Dialog>
    </Details>
  );
}
