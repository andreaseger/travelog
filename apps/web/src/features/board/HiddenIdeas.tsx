import { useQuery } from "@tanstack/react-query";
import { Button, CategoryIcon, ListRow, PlaceName, useToast } from "../../components/index.ts";
import { hiddenIdeasQuery, useShowIdea } from "../../data/board.ts";
import { categoryLabels } from "./logic.ts";
import { IdeaFold } from "./IdeaFold.tsx";
import styles from "./Board.module.css";

/** What is hidden on this Trip, folded away at the end, to show it again. */
export function HiddenIdeas({ tripId }: { tripId: string }) {
  const hidden = useQuery(hiddenIdeasQuery(tripId)).data ?? [];
  const show = useShowIdea(tripId);
  const toast = useToast();
  if (!hidden.length) return null;
  return (
    <IdeaFold title="Hidden on this Trip" ideas={hidden}>
      <ul className={styles.rows} aria-label="Hidden on this Trip">
        {hidden.map(({ id, name, category }) => (
          <li key={id}>
            <ListRow
              media={<CategoryIcon category={category} label={categoryLabels[category]} />}
              title={<PlaceName name={name} />}
              trailing={
                <Button
                  variant="text"
                  aria-label={`Show ${name} again`}
                  onClick={() =>
                    show.mutate(id, {
                      onError: () => toast.show({ message: `${name} didn't change. Try again.` }),
                    })
                  }
                >
                  Show
                </Button>
              }
            />
          </li>
        ))}
      </ul>
    </IdeaFold>
  );
}
