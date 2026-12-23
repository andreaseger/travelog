import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Button,
  DetailSection,
  IconButton,
  Menu,
  Segmented,
  Select,
  TextField,
  useToast,
} from "../../components/index.ts";
import { todosQuery, type ManualTodo, type RouteMutations, type TodoInput } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { TodoRow } from "../TodoRow.tsx";
import { todayIso } from "../TripFrame.tsx";
import { formatDate } from "./format.ts";
import { formText } from "./forms.tsx";
import { GeneratedTodo, type OpenRoute } from "./GeneratedTodo.tsx";
import type { OverviewTodo } from "./timeline.ts";
import styles from "./Route.module.css";
import todoStyles from "../TodoRow.module.css";

/** The phone's Route page scrolls here from its Conflict banner. */
export const TODOS_ID = "todos";

const ofKind = (todos: readonly OverviewTodo[], kind: OverviewTodo["kind"]) =>
  todos.filter((t) => t.kind === kind);

/** Open manual To-dos by due date, undated last. */
const byDue = (a: ManualTodo, b: ManualTodo) => (a.due ?? "9999").localeCompare(b.due ?? "9999");

function ManualRow({
  todo,
  today,
  mutations,
  compact,
}: {
  todo: ManualTodo;
  today: string;
  mutations: RouteMutations;
  compact?: boolean;
}) {
  const toast = useToast();
  const overdue = !todo.done && todo.due !== null && todo.due < today;
  return (
    <TodoRow
      title={todo.title}
      done={todo.done}
      overdue={overdue}
      meta={todo.due && `${overdue ? "Overdue · " : "Due "}${formatDate(todo.due)}`}
      onToggle={() => mutations.updateTodo.mutate({ id: todo.id, done: !todo.done })}
      trailing={
        !compact && (
          <Menu
            label={`Actions for ${todo.title}`}
            items={[
              {
                id: "delete",
                label: "Delete To-do",
                icon: "delete",
                onSelect: () =>
                  mutations.deleteTodo.mutate(todo.id, {
                    onSuccess: () =>
                      toast.undoable(`"${todo.title}" deleted`, () =>
                        mutations.createTodo.mutate({
                          id: todo.id,
                          title: todo.title,
                          notes: todo.notes,
                          linkType: todo.linkType as TodoInput["linkType"],
                          linkId: todo.linkId,
                          dueDate: todo.dueDate,
                          dueRelative: todo.dueRelative,
                        }),
                      ),
                  }),
              },
            ]}
          />
        )
      }
    />
  );
}

/** The To-dos about one Stop or Leg, in its detail pane. */
export function LinkedTodos({
  tripId,
  overview,
  generated,
  linkIds,
  mutations,
  onOpen,
}: {
  tripId: string;
  overview: Overview;
  mutations: RouteMutations;
  generated: OverviewTodo[];
  linkIds: string[];
  onOpen: OpenRoute;
}) {
  const todos = useQuery(todosQuery(tripId));
  const manual = (todos.data?.manual ?? []).filter((t) => !t.done && t.linkId && linkIds.includes(t.linkId));
  if (generated.length === 0 && manual.length === 0) return null;
  return (
    <DetailSection title="To-dos">
      <ul className={todoStyles.list}>
        {ofKind(generated, "conflict")
          .concat(ofKind(generated, "gap"))
          .map((t) => (
            <GeneratedTodo key={t.key} tripId={tripId} overview={overview} todo={t} onOpen={onOpen} here />
          ))}
        {manual.map((t) => (
          <TodoRow
            key={t.id}
            title={t.title}
            meta={t.due && `Due ${formatDate(t.due)}`}
            onToggle={() => mutations.updateTodo.mutate({ id: t.id, done: true })}
          />
        ))}
      </ul>
    </DetailSection>
  );
}

type DueKind = "none" | "date" | "relative";

function TodoForm({
  overview,
  mutations,
  onDone,
}: {
  overview: Overview;
  mutations: RouteMutations;
  onDone: () => void;
}) {
  const [due, setDue] = useState<DueKind>("none");
  const [before, setBefore] = useState<"trip_start" | "day">("trip_start");
  const [error, setError] = useState<string | null>(null);
  const days = overview.days.length;
  return (
    <form
      className={styles.form}
      aria-label="New To-do"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        const data = new FormData(event.currentTarget);
        const value = (name: string) => formText(data, name);
        const input: TodoInput = { id: crypto.randomUUID(), title: value("title") };
        if (due === "date") input.dueDate = value("dueDate");
        if (due === "relative") {
          const n = Number(value("days"));
          input.dueRelative =
            before === "trip_start"
              ? { days: n, before: "trip_start" }
              : { days: n, before: "day", day: Number(value("day")) };
        }
        mutations.createTodo.mutate(input, {
          onSuccess: () => onDone(),
          onError: (e) => setError(e.message),
        });
      }}
    >
      <TextField label="To-do" name="title" required autoComplete="off" />
      <Segmented
        label="Due"
        value={due}
        onChange={setDue}
        options={[
          { value: "none", label: "No date" },
          { value: "date", label: "On a date" },
          { value: "relative", label: "Days before…" },
        ]}
      />
      {due === "date" && <TextField label="Due on" name="dueDate" type="date" required />}
      {due === "relative" && (
        <div className={styles.fieldRow3}>
          <TextField label="Days" name="days" type="number" min={0} required defaultValue="14" />
          <Select label="Before" value={before} onChange={(e) => setBefore(e.target.value as typeof before)}>
            <option value="trip_start">Trip start</option>
            <option value="day">a Day</option>
          </Select>
          {before === "day" && (
            <TextField label="Day" name="day" type="number" min={1} max={days} required defaultValue="1" />
          )}
        </div>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" busy={mutations.createTodo.isPending}>
          Add To-do
        </Button>
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

/** Open To-dos: generated ones from the route and manual ones. */
export function openTodoCount(overview: Overview) {
  return overview.todos.length + overview.openManualTodos;
}

/**
 * The Route's side panel: Conflicts first, then what is still to arrange (both generated by the
 * route, with their fixes in the row), then the To-dos written by hand, by due date.
 */
export function TodoPanel({
  tripId,
  overview,
  mutations,
  onOpen,
  compact,
}: {
  tripId: string;
  overview: Overview;
  mutations: RouteMutations;
  onOpen: OpenRoute;
  compact?: boolean;
}) {
  const todos = useQuery(todosQuery(tripId));
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const today = todayIso(overview);
  const manual = todos.data?.manual ?? [];
  const open = manual.filter((t) => !t.done).sort(byDue);
  const done = manual.filter((t) => t.done);
  const generated = (kind: OverviewTodo["kind"], label: string, empty: string) => {
    const list = ofKind(overview.todos, kind);
    return (
      <DetailSection title={label} count={list.length || undefined}>
        {list.length === 0 && <p className={styles.quiet}>{empty}</p>}
        {list.length > 0 && (
          <ul className={todoStyles.list}>
            {list.map((t) => (
              <GeneratedTodo key={t.key} tripId={tripId} overview={overview} todo={t} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </DetailSection>
    );
  };
  const rows = (list: readonly ManualTodo[]) => (
    <ul className={todoStyles.list}>
      {list.map((t) => (
        <ManualRow key={t.id} todo={t} today={today} mutations={mutations} compact={compact} />
      ))}
    </ul>
  );

  return (
    <div id={TODOS_ID}>
      {generated("conflict", "Conflicts", "No Conflicts.")}
      {generated("gap", "Still to arrange", "Everything is arranged.")}
      <DetailSection
        title="Written by hand"
        count={open.length || undefined}
        action={!adding && <IconButton icon="add" label="Add a To-do" onClick={() => setAdding(true)} />}
      >
        {adding && <TodoForm overview={overview} mutations={mutations} onDone={() => setAdding(false)} />}
        {open.length > 0 ? rows(open) : <p className={styles.quiet}>Nothing written down.</p>}
        {done.length > 0 && (
          <Button
            variant="text"
            className={styles.more}
            aria-expanded={showDone}
            onClick={() => setShowDone(!showDone)}
          >
            {showDone ? "Hide done" : `Done (${done.length})`}
          </Button>
        )}
        {showDone && rows(done)}
      </DetailSection>
    </div>
  );
}
