import { kmBetween } from "@travelog/domain/rules";
import { useState } from "react";
import { Button, Dialog, useToast } from "../../components/index.ts";
import { useAllIdeasMutations, type SharedIdea } from "../../data/allIdeas.ts";
import { IdeaFold } from "../board/IdeaFold.tsx";
import { kmText } from "../nearness.ts";
import board from "../board/Board.module.css";
import styles from "./AllIdeas.module.css";

const apart = (a: SharedIdea, b: SharedIdea) => {
  const km = kmBetween(a, b) ?? 0;
  return km < 1 ? `${Math.round(km * 1000)} m` : kmText(km);
};

/** The pairs that may be one place saved twice, each once. */
function pairsOf(ideas: readonly SharedIdea[]) {
  const known = new Map(ideas.map((i) => [i.id, i]));
  return ideas.flatMap((a) =>
    a.maybeSame.flatMap((id) => {
      const b = known.get(id);
      return b && a.id < b.id ? [[a, b] as const] : [];
    }),
  );
}

/** Asks about Ideas that look like the same place: only you know whether they are. */
export function SamePlaces({
  ideas,
  onOpen,
}: {
  ideas: readonly SharedIdea[];
  onOpen: (id: string) => void;
}) {
  const pairs = pairsOf(ideas);
  if (!pairs.length) return null;
  return (
    <IdeaFold title="Same place?" ideas={pairs.map(([a, b]) => ({ name: `${a.name} and ${b.name}` }))}>
      {pairs.map(([a, b]) => (
        <div key={`${a.id} ${b.id}`} className={styles.pair}>
          <div className={styles.names}>
            {[a, b].map((idea) => (
              <button key={idea.id} type="button" className={styles.name} onClick={() => onOpen(idea.id)}>
                {idea.name}
              </button>
            ))}
          </div>
          <SamePlace a={a} b={b} />
        </div>
      ))}
    </IdeaFold>
  );
}

/** The question about two Ideas, and what each answer does. */
export function SamePlace({
  a,
  b,
  onMerged,
}: {
  a: SharedIdea;
  b: SharedIdea;
  /** With the id of the one that stays. */
  onMerged?: (id: string) => void;
}) {
  const { merge, keepApart } = useAllIdeasMutations();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const into = (stays: SharedIdea, goes: SharedIdea) =>
    merge.mutate(
      { id: stays.id, other: goes.id },
      {
        onSuccess: () => {
          toast.show({ message: `${stays.name} is one Idea now` });
          onMerged?.(stays.id);
        },
        onError: (error) => toast.show({ message: error.message }),
        onSettled: () => setAsking(false),
      },
    );
  return (
    <>
      <p className={board.quiet}>{apart(a, b)} from each other</p>
      <div className={styles.answers}>
        <Button aria-label={`${a.name} and ${b.name} are the same place`} onClick={() => setAsking(true)}>
          Same place
        </Button>
        <Button
          variant="text"
          aria-label={`${a.name} and ${b.name} are not the same place`}
          busy={keepApart.isPending}
          onClick={() =>
            keepApart.mutate(
              { id: a.id, other: b.id },
              { onError: (error) => toast.show({ message: error.message }) },
            )
          }
        >
          Not the same
        </Button>
      </div>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title="Make them one Idea?"
        actions={
          <>
            <Button variant="text" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            {a.name === b.name ? (
              <Button busy={merge.isPending} onClick={() => into(a, b)}>
                Make them one
              </Button>
            ) : (
              [[a, b] as const, [b, a] as const].map(([stays, goes]) => (
                <Button key={stays.id} busy={merge.isPending} onClick={() => into(stays, goes)}>
                  Call it {stays.name}
                </Button>
              ))
            )}
          </>
        }
      >
        <p>
          The Trips of both show the one Idea, with their days, notes and Documents as they are. This can't be
          undone.
        </p>
      </Dialog>
    </>
  );
}
