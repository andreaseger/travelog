import type { Overview } from "../../data/trip.ts";
import { destinationSearches } from "./searches.ts";
import { usePicture } from "./usePicture.tsx";

/** The picture of a city, which every Stop there shows. */
export const useDestinationPicture = (
  tripId: string,
  destination: Overview["destinations"][number] | undefined,
) =>
  usePicture({
    target: { tripId, of: "destination", id: destination?.id ?? "" },
    name: destination?.name ?? "",
    picture: destination?.picture,
    searches: destination ? destinationSearches(destination) : [],
  });
