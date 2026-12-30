import { Link } from "@tanstack/react-router";
import { useState } from "react";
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
  separated,
  type LocalName,
} from "../../components/index.ts";
import type { SharedIdea } from "../../data/allIdeas.ts";
import { usePlaceDetails } from "../../data/places.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import { bareLink, sourceCredit } from "../board/IdeaDetail.tsx";
import { categoryLabels, formatDuration, hasPlace, shortDate } from "../board/logic.ts";
import { placeSearches } from "../pictures/searches.ts";
import { usePicture } from "../pictures/usePicture.tsx";
import { formatLongDate, plural } from "../route/format.ts";
import { GuideCredit } from "../suggestions/GuideCredit.tsx";
import { SamePlace } from "./SamePlaces.tsx";
import board from "../board/Board.module.css";

/** Everything about one of All Ideas: what every Trip shares, and which Trips it is on. */
export function SharedIdeaDetail({
  idea,
  local,
  where,
  others,
  onOpen,
  onEdit,
  onDelete,
  onClose,
}: {
  idea: SharedIdea;
  local: LocalName | undefined;
  where: string | null;
  /** Those that may be the same place. */
  others: readonly SharedIdea[];
  onOpen: (id: string) => void;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const maps = useMapLinks();
  const picture = usePicture({
    target: { of: "sharedIdea", id: idea.id },
    name: idea.name,
    picture: idea.picture,
    searches: placeSearches(idea.name, where),
  });
  const place = usePlaceDetails(idea.placeRef).data;
  const guide = place?.guide;
  const address = idea.address ?? place?.address;
  const planned = idea.trips.filter((t) => t.dates.length > 0);
  return (
    <Details>
      {picture.cover}
      <DetailHead
        icon={ideaCategoryIcons[idea.category]}
        kind={separated(["Idea", categoryLabels[idea.category]])}
        title={idea.name}
        local={local}
        actions={
          <>
            {picture.find}
            <IconButton icon="edit" label="Edit" onClick={onEdit} />
            <IconButton icon="delete" label="Delete" onClick={() => setConfirming(true)} />
          </>
        }
        onClose={onClose}
      />
      <Facts
        facts={[
          guide?.description && { label: "About", value: guide.description },
          { label: "Duration", value: `About ${formatDuration(idea.durationMin)}` },
          idea.visited && {
            label: "Visited",
            value: `On ${idea.visited.tripName}, ${formatLongDate(idea.visited.date)}`,
          },
          idea.trips.length > 0 && {
            label: idea.trips.length > 1 ? "Trips" : "Trip",
            value: idea.trips.map((t) => (
              <p key={t.tripId}>
                <Link
                  to="/trips/$tripId/route"
                  params={{ tripId: t.tripId }}
                  search={{ tab: "ideas", idea: t.hidden ? undefined : t.ideaId }}
                >
                  {t.name}
                </Link>{" "}
                <span className={board.quiet}>
                  {separated([
                    t.hidden && "hidden there",
                    ...t.dates.map(t.over ? formatLongDate : shortDate),
                  ])}
                </span>
              </p>
            )),
          },
          {
            label: "Place",
            value: (
              <>
                {where && <p>{where}</p>}
                {address && <p>{address}</p>}
                {idea.lat !== null && idea.lng !== null ? (
                  <p className={board.quiet}>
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
          idea.notes && { label: "Notes", value: <span className={board.notes}>{idea.notes}</span> },
          idea.links.length > 0 && {
            label: idea.links.length > 1 ? "Links" : "Link",
            value: (
              <ul aria-label="Links">
                {idea.links.map((link) => (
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
      {others.map((other) => (
        <DetailSection key={other.id} title={`Same place as ${other.name}?`}>
          <SamePlace a={idea} b={other} onMerged={onOpen} />
        </DetailSection>
      ))}
      {hasPlace(idea) && (
        <DetailActions>
          <LinkButton variant="text" icon="open_in_new" {...maps.place(idea)}>
            {maps.name}
          </LinkButton>
        </DetailActions>
      )}
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={`Delete ${idea.name}?`}
        actions={
          <>
            <Button onClick={() => setConfirming(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirming(false);
                onDelete();
              }}
            >
              Delete everywhere
            </Button>
          </>
        }
      >
        <p>
          {planned.length
            ? `It goes from every Trip, with its Visits on ${planned
                .map((t) => `${t.name} (${plural(t.dates.length, "day")})`)
                .join(", ")}. `
            : idea.trips.length
              ? `It goes from ${idea.trips.map((t) => t.name).join(", ")} too. `
              : "No Trip has plans for it. "}
          To only stop showing it on one Trip, hide it there.
        </p>
      </Dialog>
    </Details>
  );
}
