import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button, Dialog, LabelTab, ListRow, TextArea, TextField, useToast } from "../../components/index.ts";
import {
  useCreateTodo,
  useSaveDestinationNotes,
  useTodos,
  useToggleTodo,
  type DestinationDetail,
  type Idea,
} from "../../data/board.ts";
import { useDeleteDestination } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { destinationLink } from "../stop/links.ts";
import { Markdown } from "./Markdown.tsx";
import { dayTripsKept, destinationLosses, shortDate } from "./logic.ts";
import styles from "./Board.module.css";
import { separated } from "../../components/Separated.tsx";

/** The Destination's notes: Markdown, shown rendered, edited as text. */
export function DestinationNotes({
  tripId,
  destination,
}: {
  tripId: string;
  destination: DestinationDetail;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSaveDestinationNotes(tripId, destination.id);
  const toast = useToast();
  return (
    <section className={styles.section} aria-label={`${destination.name} notes`}>
      <div className={styles.sectionHead}>
        <LabelTab as="h2">Notes</LabelTab>
        {draft === null && (
          <Button variant="quiet" icon="edit" onClick={() => setDraft(destination.notes)}>
            Edit notes
          </Button>
        )}
      </div>
      {draft === null ? (
        destination.notes.trim() ? (
          <Markdown source={destination.notes} />
        ) : (
          <p className={`${styles.muted} ${styles.small}`}>
            Transit card, tipping, local tips: anything worth knowing about {destination.name}.
          </p>
        )
      ) : (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(draft, {
              onSuccess: () => setDraft(null),
              onError: () => toast.show({ message: "The notes didn't save. Try again.", icon: "error" }),
            });
          }}
        >
          <TextArea
            label={`Notes for ${destination.name} (Markdown)`}
            rows={8}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            hint="## Heading, - list item, **bold**, [link](https://…)"
          />
          <div className={styles.editActions}>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button type="submit" busy={save.isPending}>
              Save notes
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

/** To-dos linked to this Destination or one of its Ideas, with a field to add one. */
export function DestinationTodos({
  tripId,
  destination,
  ideas,
}: {
  tripId: string;
  destination: DestinationDetail;
  ideas: readonly Idea[];
}) {
  const todos = useTodos(tripId);
  const toggle = useToggleTodo(tripId);
  const create = useCreateTodo(tripId);
  const [title, setTitle] = useState("");
  const ideaNames = new Map(ideas.map((i) => [i.id, i.name]));
  const mine = (todos.data?.manual ?? []).filter(
    (t) =>
      (t.linkType === "destination" && t.linkId === destination.id) ||
      (t.linkType === "idea" && t.linkId !== null && ideaNames.has(t.linkId)),
  );
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    create.mutate(
      { title: title.trim(), linkType: "destination", linkId: destination.id },
      { onSuccess: () => setTitle("") },
    );
  };
  return (
    <section className={styles.section} aria-label={`${destination.name} To-dos`}>
      <div className={styles.sectionHead}>
        <LabelTab as="h2">To-dos</LabelTab>
      </div>
      {mine.map((todo) => (
        <ListRow
          key={todo.id}
          tone={todo.done ? "muted" : "default"}
          title={todo.title}
          meta={separated([
            todo.linkType === "idea" && todo.linkId ? ideaNames.get(todo.linkId) : null,
            todo.due ? `due ${shortDate(todo.due)}` : null,
            todo.done ? "done" : null,
          ])}
          trailing={
            <Button
              variant="quiet"
              icon={todo.done ? "undo" : "check"}
              onClick={() => toggle.mutate({ id: todo.id, done: !todo.done })}
              aria-label={todo.done ? `Mark ${todo.title} not done` : `Mark ${todo.title} done`}
            >
              {todo.done ? "Reopen" : "Done"}
            </Button>
          }
        />
      ))}
      {!mine.length && todos.isSuccess && (
        <p className={`${styles.muted} ${styles.small}`}>Nothing to do for {destination.name} yet.</p>
      )}
      <form className={styles.addLine} onSubmit={add}>
        <TextField label="New To-do" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Button type="submit" icon="add" busy={create.isPending}>
          Add
        </Button>
      </form>
    </section>
  );
}

const stopCode = (n: number) => String(n).padStart(2, "0");

/**
 * Deletes the Destination with its Ideas and notes, after a dialog that says what goes. Only once no Stop is
 * there: the route keeps its Stops until they are deleted on their own.
 */
export function DeleteDestination({
  tripId,
  destination,
  ideas,
  overview,
}: {
  tripId: string;
  destination: DestinationDetail;
  ideas: readonly Idea[];
  overview: Overview;
}) {
  const remove = useDeleteDestination(tripId);
  const navigate = useNavigate();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const { name } = destination;
  const stops = overview.stops.filter((s) => s.destinationId === destination.id).map((s) => s.number);
  const blocked =
    stops.length === 0
      ? undefined
      : stops.length === 1
        ? `${name} still has Stop ${stopCode(stops[0]!)}: remove the Stop first`
        : `${name} still has Stops ${stops.map(stopCode).join(", ")}: remove them first`;
  const losses = destinationLosses(ideas, destination.notes.trim() !== "");
  const kept = dayTripsKept(destination.dayTrips.map((d) => d.name));

  return (
    <section className={styles.section} aria-label={`Delete ${name}`}>
      <div className={styles.actions}>
        <Button variant="danger" icon="delete" disabledReason={blocked} onClick={() => setConfirm(true)}>
          Delete Destination
        </Button>
      </div>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        label="Delete Destination"
        title={`Delete ${name}?`}
        actions={
          <>
            <Button variant="quiet" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              icon="delete"
              busy={remove.isPending}
              onClick={() =>
                remove.mutate(destination.id, {
                  onSuccess: () => {
                    setConfirm(false);
                    toast.show({ message: `${name} deleted`, icon: "delete" });
                    void navigate(
                      destination.baseDestinationId
                        ? destinationLink(tripId, overview, destination.baseDestinationId)
                        : { to: "/trips/$tripId/route", params: { tripId } },
                    );
                  },
                })
              }
            >
              Delete
            </Button>
          </>
        }
      >
        {losses && <p>{losses}</p>}
        {kept && <p>{kept}</p>}
        {!losses && !kept && <p>It has no Ideas or notes, so nothing else goes.</p>}
      </Dialog>
    </section>
  );
}
