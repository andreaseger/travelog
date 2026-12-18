import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../components/Button.tsx";
import { LabelTab } from "../../components/Chip.tsx";
import { Select, TextField } from "../../components/Field.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Menu } from "../../components/Menu.tsx";
import { Segmented } from "../../components/Segmented.tsx";
import { useToast } from "../../components/Toast.tsx";
import { todosQuery, type ManualTodo, type RouteMutations, type TodoInput } from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { todayIso } from "../TripFrame.tsx";
import { formatDate } from "./format.ts";
import { formText } from "./forms.tsx";
import { todoOwner, type OverviewTodo } from "./timeline.ts";
import styles from "./Route.module.css";

/** Conflicts first, then gaps; both clear themselves once fixed. */
const byKind = (a: OverviewTodo, b: OverviewTodo) =>
  (a.kind === "conflict" ? 0 : 1) - (b.kind === "conflict" ? 0 : 1);

/** Open manual To-dos by due date, undated last. */
const byDue = (a: ManualTodo, b: ManualTodo) => (a.due ?? "9999").localeCompare(b.due ?? "9999");

function GeneratedRow({ todo, onFix }: { todo: OverviewTodo; onFix?: () => void }) {
  return (
    <li className={styles.todo}>
      <span className={styles.todoIcon} data-kind={todo.kind}>
        <Icon
          name={todo.kind === "conflict" ? "warning" : "error"}
          filled
          size={20}
          label={todo.kind === "conflict" ? "Conflict" : "Gap"}
        />
      </span>
      <span className={styles.todoText}>
        <span>{todo.title}</span>
        <span className={`${styles.small} ${styles.muted}`}>
          {todo.kind === "conflict" ? "Conflict · clears itself once fixed" : "Clears itself once done"}
        </span>
      </span>
      {onFix && (
        <Button variant="quiet" onClick={onFix}>
          {todo.kind === "conflict" ? "Fix" : "Open"}
        </Button>
      )}
    </li>
  );
}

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
    <li className={styles.todo}>
      <button
        type="button"
        className={styles.tick}
        aria-pressed={todo.done}
        aria-label={`${todo.title} done`}
        onClick={() => mutations.updateTodo.mutate({ id: todo.id, done: !todo.done })}
      >
        <span>{todo.done && <Icon name="check" size={18} />}</span>
      </button>
      <span className={styles.todoText}>
        <span className={todo.done ? styles.done : undefined}>{todo.title}</span>
        {todo.due && (
          <span className={`${styles.small} ${overdue ? styles.overdue : styles.muted}`}>
            {overdue ? "Overdue · " : "Due "}
            <span className={styles.mono}>{formatDate(todo.due)}</span>
          </span>
        )}
      </span>
      {!compact && (
        <Menu
          label={`Actions for ${todo.title}`}
          items={[
            {
              id: "delete",
              label: "Delete To-do",
              icon: "delete",
              danger: true,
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
      )}
    </li>
  );
}

/** The To-dos about one Stop or Leg, in its detail pane. */
export function LinkedTodos({
  tripId,
  generated,
  linkIds,
}: {
  tripId: string;
  generated: OverviewTodo[];
  linkIds: string[];
}) {
  const todos = useQuery(todosQuery(tripId));
  const manual = (todos.data?.manual ?? []).filter((t) => !t.done && t.linkId && linkIds.includes(t.linkId));
  if (generated.length === 0 && manual.length === 0) return null;
  return (
    <section className={styles.section} aria-label="To-dos">
      <LabelTab as="h3">To-dos</LabelTab>
      <ul className={styles.todoList}>
        {[...generated].sort(byKind).map((t) => (
          <GeneratedRow key={t.key} todo={t} />
        ))}
        {manual.map((t) => (
          <li key={t.id} className={styles.todo}>
            <span className={styles.todoIcon}>
              <Icon name="check_box_outline_blank" size={20} />
            </span>
            <span className={styles.todoText}>
              <span>{t.title}</span>
              {t.due && <span className={`${styles.small} ${styles.muted}`}>Due {formatDate(t.due)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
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
      <TextField label="To-do" name="title" required autoComplete="off" placeholder="Book teamLab" />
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
          <TextField label="Days" name="days" type="number" min={0} required mono defaultValue="14" />
          <Select label="Before" value={before} onChange={(e) => setBefore(e.target.value as typeof before)}>
            <option value="trip_start">Trip start</option>
            <option value="day">a Day</option>
          </Select>
          {before === "day" && (
            <TextField
              label="Day"
              name="day"
              type="number"
              min={1}
              max={days}
              required
              mono
              defaultValue="1"
            />
          )}
        </div>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.formActions}>
        <Button variant="quiet" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" busy={mutations.createTodo.isPending}>
          Add To-do
        </Button>
      </div>
    </form>
  );
}

/** Open To-dos: generated ones from the route and manual ones. */
export function openTodoCount(overview: Overview) {
  return overview.todos.length + overview.openManualTodos;
}

/**
 * The Route's side panel: what is still to do (Conflicts and gaps the route generates, plus the
 * ones written by hand, by due date), and a form for a new one.
 */
export function TodoPanel({
  tripId,
  overview,
  mutations,
  onFix,
  compact,
}: {
  tripId: string;
  overview: Overview;
  mutations: RouteMutations;
  onFix?: (selection: { type: "stop" | "leg"; id: string }) => void;
  compact?: boolean;
}) {
  const todos = useQuery(todosQuery(tripId));
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const today = todayIso(overview);
  const manual = todos.data?.manual ?? [];
  const open = manual.filter((t) => !t.done).sort(byDue);
  const done = manual.filter((t) => t.done);
  const generated = [...overview.todos].sort(byKind);

  return (
    <div className={styles.pane}>
      <section className={styles.section} aria-label="Written by hand">
        <div className={styles.sectionHead}>
          <LabelTab as="h3">To-dos</LabelTab>
          {!adding && !compact && (
            <Button variant="quiet" icon="add" onClick={() => setAdding(true)}>
              Add a To-do
            </Button>
          )}
        </div>
        {adding && <TodoForm overview={overview} mutations={mutations} onDone={() => setAdding(false)} />}
        {open.length === 0 && !adding && <p className={styles.muted}>Nothing written down.</p>}
        <ul className={styles.todoList}>
          {open.map((t) => (
            <ManualRow key={t.id} todo={t} today={today} mutations={mutations} compact={compact} />
          ))}
        </ul>
        {done.length > 0 && (
          <>
            <Button
              variant="quiet"
              icon={showDone ? "expand_less" : "expand_more"}
              onClick={() => setShowDone(!showDone)}
            >
              Done ({done.length})
            </Button>
            {showDone && (
              <ul className={styles.todoList}>
                {done.map((t) => (
                  <ManualRow key={t.id} todo={t} today={today} mutations={mutations} compact={compact} />
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <section className={styles.section} aria-label="From the route">
        <LabelTab as="h3">From the route</LabelTab>
        {generated.length === 0 ? (
          <p className={styles.muted}>No gaps or Conflicts: every night has a bed and every Leg is booked.</p>
        ) : (
          <ul className={styles.todoList}>
            {generated.map((t) => {
              const owner = todoOwner(overview, t);
              return (
                <GeneratedRow key={t.key} todo={t} onFix={owner && onFix ? () => onFix(owner) : undefined} />
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
