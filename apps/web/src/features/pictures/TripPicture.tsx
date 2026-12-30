import { Button } from "../../components/index.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import { useState } from "react";
import type { Shown } from "./Picture.tsx";
import { tripSearches } from "./searches.ts";
import { usePicture } from "./usePicture.tsx";
import { usePicturesEnabled } from "../../data/pictures.ts";

/** The icon beside a Trip in the list. */
export function TripPictureButton({ trip }: { trip: { id: string; name: string; picture: Shown | null } }) {
  // Where it goes is in the Trip itself, which is loaded once someone looks for a picture.
  const [opened, setOpened] = useState(false);
  const overview = useOverview(trip.id, opened);
  const { button, picker } = usePicture({
    target: { tripId: trip.id, of: "trip" },
    name: trip.name,
    picture: trip.picture,
    searches: overview.data ? tripSearches(overview.data) : overview.isError ? [trip.name] : [],
    onOpen: () => setOpened(true),
  });
  return (
    <>
      {button}
      {picker}
    </>
  );
}

/** In the Trip's settings: the picture as it is, and the way to another one. */
export function TripPictureField({ tripId, overview }: { tripId: string; overview: Overview }) {
  const { trip } = overview;
  const picture = usePicture({
    target: { tripId, of: "trip" },
    name: trip.name,
    picture: trip.picture,
    searches: tripSearches(overview),
    rounded: true,
  });
  if (!trip.picture && !usePicturesEnabled()) return null;
  return (
    <div>
      {picture.cover}
      {!trip.picture && picture.open && (
        <Button icon="image" onClick={picture.open}>
          Find a picture
        </Button>
      )}
    </div>
  );
}
