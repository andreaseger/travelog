import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import {
  Button,
  DetailSection,
  Dialog,
  IconButton,
  separated,
  TextField,
  useToast,
} from "../../components/index.ts";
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
import { NotesEditor } from "../NotesEditor.tsx";
import { TodoRow } from "../TodoRow.tsx";
import todoStyles from "../TodoRow.module.css";
import { shortDate } from "./logic.ts";
import styles from "./Board.module.css";

const focusFirst = (form: HTMLFormElement | null) => form?.querySelector("input")?.focus();

/** The Destination's notes: Markdown, shown rendered, edited as text. */
export function DestinationNotes({
  tripId,
  destination,
}: {
  tripId: string;
  destination: DestinationDetail;
}) {
  const save = useSaveDestinationNotes(tripId, destination.id);
  const toast = useToast();
  const { name } = destination;
  return (
    <NotesEditor
      label={`${name} notes`}
      field={`Notes for ${name} (Markdown)`}
      hint={`Transit card, tipping, local tips: anything worth knowing about ${name}.`}
      value={destination.notes}
      busy={save.isPending}
      onSave={(notes) =>
        save.mutateAsync(notes).catch((error: unknown) => {
          toast.show({ message: "The notes didn't save. Try again." });
          throw error;
        })
      }
    />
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
  const [adding, setAdding] = useState(false);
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
      {
        onSuccess: () => {
          setTitle("");
          setAdding(false);
        },
      },
    );
  };
  return (
    <DetailSection
      title="To-dos"
      label={`${destination.name} To-dos`}
      action={!adding && <IconButton icon="add" label="Add a To-do" onClick={() => setAdding(true)} />}
    >
      {mine.length > 0 && (
        <ul className={todoStyles.list}>
          {mine.map((todo) => (
            <TodoRow
              key={todo.id}
              title={todo.title}
              done={todo.done}
              onToggle={() => toggle.mutate({ id: todo.id, done: !todo.done })}
              meta={separated([
                todo.linkType === "idea" && todo.linkId ? ideaNames.get(todo.linkId) : null,
                todo.due ? `Due ${shortDate(todo.due)}` : null,
              ])}
            />
          ))}
        </ul>
      )}
      {!mine.length && !adding && todos.isSuccess && (
        <p className={styles.quiet}>Nothing to do for {destination.name} yet.</p>
      )}
      {adding && (
        <form className={styles.addLine} onSubmit={add} ref={(form) => form?.querySelector("input")?.focus()}>
          <TextField label="New To-do" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Button type="submit" busy={create.isPending}>
            Add
          </Button>
          <Button variant="text" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </form>
      )}
    </DetailSection>
  );
}

/**
 * Deletes the Destination and its notes, after a dialog; its Ideas stay on the Trip. Only once no
 * Stop is there: the route keeps its Stops until they are deleted on their own.
 */
export function DeleteDestination({
  tripId,
  destination,
  overview,
}: {
  tripId: string;
  destination: DestinationDetail;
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
        ? `${name} still has Stop ${stops[0]}: remove the Stop first`
        : `${name} still has Stops ${stops.join(", ")}: remove them first`;

  return (
    <DetailSection label={`Delete ${name}`}>
      <div>
        <Button icon="delete" disabledReason={blocked} onClick={() => setConfirm(true)}>
          Delete Destination
        </Button>
      </div>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Delete ${name}?`}
        actions={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              busy={remove.isPending}
              onClick={() =>
                remove.mutate(destination.id, {
                  onSuccess: () => {
                    setConfirm(false);
                    toast.show({ message: `${name} deleted` });
                    void navigate({
                      to: "/trips/$tripId/route",
                      params: { tripId },
                      search: { tab: "ideas" },
                    });
                  },
                })
              }
            >
              Delete
            </Button>
          </>
        }
      >
        <p>
          {destination.notes.trim() && "Its notes go too. "}
          The Ideas there stay on the Trip: you find them under Ideas on the Route.
        </p>
      </Dialog>
    </DetailSection>
  );
}
