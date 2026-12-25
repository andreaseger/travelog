import { useNavigate } from "@tanstack/react-router";
import { Button } from "../../components/index.ts";
import { useSuggestionsEnabled } from "../../data/suggestions.ts";
import styles from "./Suggestions.module.css";

/** The way to a Destination's suggested Ideas; nothing where the server can't ask for them. */
export function SuggestIdeas({
  tripId,
  destination,
}: {
  tripId: string;
  destination: { id: string; name: string };
}) {
  const navigate = useNavigate();
  if (!useSuggestionsEnabled()) return null;
  return (
    <div className={styles.back}>
      <Button
        variant="text"
        icon="lightbulb"
        aria-label={`Suggest Ideas for ${destination.name}`}
        onClick={() =>
          void navigate({
            to: "/trips/$tripId/suggestions/$destinationId",
            params: { tripId, destinationId: destination.id },
          })
        }
      >
        Suggest Ideas
      </Button>
    </div>
  );
}
