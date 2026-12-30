import type { Idea } from "../../data/board.ts";
import type { Overview } from "../../data/trip.ts";
import { useNearness } from "../nearness.ts";
import { placeSearches } from "./searches.ts";
import { usePicture } from "./usePicture.tsx";

/** The picture of an Idea seen on a Trip. Every Trip with the Idea shows the same one. */
export function useIdeaPicture(
  tripId: string,
  overview: Overview,
  idea: Pick<Idea, "id" | "name" | "picture">,
  look?: { size?: "low"; rounded?: boolean },
) {
  const { areas } = useNearness(tripId, overview);
  return usePicture({
    target: { tripId, of: "idea", id: idea.id },
    name: idea.name,
    picture: idea.picture,
    searches: placeSearches(idea.name, areas.get(idea.id)?.name),
    ...look,
  });
}
