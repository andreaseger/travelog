import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import {
  Button,
  EmptyState,
  IconButton,
  LabelTab,
  Select,
  Sheet,
  StopCode,
  TextField,
  useToast,
  type IdeaCategory,
  type Priority,
} from "../../components/index.ts";
import {
  useConvertInboxItem,
  useCreateInboxItem,
  useDeleteInboxItem,
  useInbox,
  type InboxItem,
} from "../../data/board.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import { TripFrame, stopOn, todayIso } from "../TripFrame.tsx";
import { categoryLabels, priorityLabels } from "./logic.ts";
import styles from "./Board.module.css";

/** Destinations in route order (their first Stop), then Day Trips and Stopovers by name. */
function destinationChoices(overview: Overview) {
  const firstStop = new Map<string, number>();
  for (const s of overview.stops)
    if (!firstStop.has(s.destinationId)) firstStop.set(s.destinationId, s.number);
  return [...overview.destinations]
    .map((d) => ({ ...d, stop: firstStop.get(d.id) }))
    .sort((a, b) => (a.stop ?? 999) - (b.stop ?? 999) || a.name.localeCompare(b.name));
}

const isLink = (text: string) => /^https?:\/\/\S+$/i.test(text);

/** The name an Idea made from this item starts with: the title, else the start of the note, else the link. */
export function suggestedName(item: Pick<InboxItem, "title" | "text" | "url">) {
  const text = item.title?.trim() || item.text?.trim().split("\n")[0]?.slice(0, 80) || item.url || "";
  return text.slice(0, 200);
}

function HintLine({ overview, destinationId }: { overview: Overview; destinationId: string | null }) {
  const destination = overview.destinations.find((d) => d.id === destinationId);
  if (!destination) return <span className={`${styles.hint} ${styles.muted}`}>No Destination hint</span>;
  const stop = overview.stops.find((s) => s.destinationId === destination.id);
  return (
    <span className={styles.hint}>
      {stop && <StopCode stop={stop.number} />}
      {destination.name}
    </span>
  );
}

function ConvertSheet({
  tripId,
  overview,
  item,
  onClose,
}: {
  tripId: string;
  overview: Overview;
  item: InboxItem;
  onClose: () => void;
}) {
  const convert = useConvertInboxItem(tripId);
  const toast = useToast();
  const navigate = useNavigate();
  const choices = destinationChoices(overview);
  const [destinationId, setDestinationId] = useState(item.destinationHintId ?? "");
  const [name, setName] = useState(suggestedName(item));
  const [category, setCategory] = useState<IdeaCategory>("activity");
  const [priority, setPriority] = useState<Priority>("want");
  const [tried, setTried] = useState(false);
  const errors = {
    destination: destinationId ? undefined : "Choose the Destination whose board gets the Idea",
    name: name.trim() ? undefined : "Give the Idea a name",
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (errors.destination || errors.name) return;
    convert.mutate(
      { id: item.id, input: { destinationId, name: name.trim(), category, priority } },
      {
        onSuccess: ({ idea }) => {
          onClose();
          const destination = overview.destinations.find((d) => d.id === idea.destinationId);
          toast.show({
            message: `${idea.name} is now an Idea in ${destination?.name ?? "its Destination"}`,
            icon: "lightbulb",
            action: {
              label: "Show",
              onAction: () =>
                void navigate({
                  to: "/trips/$tripId/board/$destinationId",
                  params: { tripId, destinationId: idea.destinationId },
                }),
            },
          });
        },
      },
    );
  };
  return (
    <Sheet title="Make Idea" onClose={onClose}>
      <form className={styles.form} onSubmit={submit} noValidate>
        <Select
          label="Destination"
          value={destinationId}
          onChange={(e) => setDestinationId(e.target.value)}
          error={tried ? errors.destination : undefined}
        >
          <option value="">Choose…</option>
          {choices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.stop ? `${String(d.stop).padStart(2, "0")} · ${d.name}` : d.name}
            </option>
          ))}
        </Select>
        <TextField
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={tried ? errors.name : undefined}
        />
        <div className={styles.fieldRow}>
          <Select
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value as IdeaCategory)}
          >
            {Object.entries(categoryLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {Object.entries(priorityLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <p className={`${styles.muted} ${styles.small}`}>
          The link and the note go with it; you can add the place on the board.
        </p>
        {convert.isError && (
          <p className={styles.hint} role="alert">
            It wasn't turned into an Idea. Try again.
          </p>
        )}
        <div className={styles.formActions}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" busy={convert.isPending}>
            Make Idea
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function AddToInbox({ tripId, hintId }: { tripId: string; hintId: string | null }) {
  const [value, setValue] = useState("");
  const create = useCreateInboxItem(tripId);
  const toast = useToast();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    if (!text) return;
    // Shown in the list at once; offline it waits and is sent later.
    create.mutate(
      { id: crypto.randomUUID(), destinationHintId: hintId, ...(isLink(text) ? { url: text } : { text }) },
      { onError: () => toast.show({ message: "That wasn't saved to the Inbox. Try again.", icon: "error" }) },
    );
    setValue("");
  };
  return (
    <form className={styles.addLine} onSubmit={submit}>
      <TextField
        label="Paste a link or type a note"
        icon="add_link"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="https://… or “Takoyaki stand by the bridge”"
      />
      <Button type="submit" icon="add">
        Save
      </Button>
    </form>
  );
}

/** Links and notes saved quickly, waiting to become Ideas. */
export function InboxPage({ tripId }: { tripId: string }) {
  const overview = useOverview(tripId).data;
  const inbox = useInbox(tripId);
  const remove = useDeleteInboxItem(tripId);
  const create = useCreateInboxItem(tripId);
  const toast = useToast();
  const [converting, setConverting] = useState<InboxItem | null>(null);
  if (!overview) return null;

  const current = stopOn(overview, todayIso(overview));
  const items = inbox.data ?? [];
  const open = items.filter((i) => !i.convertedIdeaId);
  const done = items.filter((i) => i.convertedIdeaId);

  const del = (item: InboxItem) => {
    remove.mutate(item.id);
    toast.undoable(`Deleted from the Inbox`, () =>
      create.mutate({
        id: item.id,
        url: item.url,
        title: item.title,
        text: item.text,
        destinationHintId: item.destinationHintId,
      }),
    );
  };

  const list = (
    <div className={`${styles.pane} ${styles.narrow}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>Inbox</h1>
        <p className={styles.meta}>
          Saved links and notes. Make each one an Idea on a Destination's board, or delete it.
        </p>
      </header>
      <AddToInbox tripId={tripId} hintId={current?.destinationId ?? null} />
      {inbox.isPending && <p className={styles.muted}>Loading the Inbox…</p>}
      {inbox.isSuccess && !open.length && (
        <EmptyState icon="inbox" title="The Inbox is empty">
          Share a link to Travelog from your phone, or paste one above.
        </EmptyState>
      )}
      {open.length > 0 && (
        <ul className={styles.rows} aria-label="Inbox items">
          {open.map((item) => (
            <li key={item.id} className={styles.inboxItem}>
              <div className={styles.inboxTop}>
                <div className={styles.inboxText}>
                  <HintLine overview={overview} destinationId={item.destinationHintId} />
                  <p className={styles.inboxTitle}>{item.title ?? item.text ?? item.url}</p>
                  {item.title && item.text && (
                    <p className={`${styles.notes} ${styles.small}`}>{item.text}</p>
                  )}
                  {item.url && (
                    <a className={styles.inboxUrl} href={item.url} target="_blank" rel="noreferrer">
                      {item.url}
                    </a>
                  )}
                </div>
                <IconButton icon="delete" label={`Delete ${suggestedName(item)}`} onClick={() => del(item)} />
              </div>
              <div className={styles.inboxActions}>
                <Button icon="lightbulb" onClick={() => setConverting(item)}>
                  Make Idea
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <section className={styles.section} aria-label="Made into Ideas">
          <LabelTab as="h2">Made into Ideas</LabelTab>
          <ul className={styles.rows}>
            {done.map((item) => (
              <li key={item.id} className={`${styles.inboxItem} ${styles.converted}`}>
                <span className={styles.small}>{suggestedName(item)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {converting && (
        <ConvertSheet
          key={converting.id}
          tripId={tripId}
          overview={overview}
          item={converting}
          onClose={() => setConverting(null)}
        />
      )}
    </div>
  );

  return (
    <TripFrame
      tripId={tripId}
      view="board"
      crumbs={[{ label: "Inbox" }]}
      listLabel="Inbox"
      list={list}
      phone={{ tab: "inbox", title: open.length ? `Inbox · ${open.length}` : "Inbox" }}
    />
  );
}
