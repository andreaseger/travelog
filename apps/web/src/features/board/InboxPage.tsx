import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import {
  Button,
  EmptyState,
  IconButton,
  LinkButton,
  ListRow,
  SectionTitle,
  Select,
  Sheet,
  separated,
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
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { DocumentInbox } from "../documents/DocumentInbox.tsx";
import { useDocumentAccess, useDocumentInbox } from "../../data/documents.ts";
import { formatDate } from "../route/format.ts";
import { ideaLink } from "../stop/links.ts";
import { TripFrame, stopOn, todayIso } from "../TripFrame.tsx";
import { categoryLabels, priorityLabels } from "./logic.ts";
import styles from "./Board.module.css";

/** Destinations in route order (their first Stop), then those without one by name. */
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

/** "example.com · shared Sun 19 Apr", or "Note · Sun 19 Apr". */
function sourceLine(item: InboxItem) {
  const day = item.createdAt && formatDate(localDate(item.createdAt));
  let host: string | undefined;
  try {
    host = item.url ? new URL(item.url).host.replace(/^www\./, "") : undefined;
  } catch {
    host = "Link";
  }
  return separated([host ?? "Note", day]);
}

/** The day it was here at an ISO time. */
function localDate(iso: string) {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** What an Inbox item says and what becomes of it: an Idea, or nothing. */
function ItemDetail({
  tripId,
  overview,
  item,
  onDelete,
  onDone,
}: {
  tripId: string;
  overview: Overview;
  item: InboxItem;
  onDelete: () => void;
  onDone: () => void;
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
  const error = name.trim() ? undefined : "Give the Idea a name";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (error) return;
    const input = { destinationId: destinationId || null, name: name.trim(), category, priority };
    // Not with `mutate`'s own onSuccess: the item leaves the Inbox, and this form with it, before that runs.
    convert.mutateAsync({ id: item.id, input }).then(
      ({ idea }) => {
        onDone();
        const destination = overview.destinations.find((d) => d.id === idea.destinationId);
        toast.show({
          message: `${idea.name} is now an Idea${destination ? ` kept with ${destination.name}` : ""}`,
          action: {
            label: "Show",
            onAction: () => void navigate(ideaLink(tripId, overview, idea)),
          },
        });
      },
      () => {}, // The form says it.
    );
  };
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {item.title && item.text && <p className={styles.notes}>{item.text}</p>}
      <TextField
        label="Name of the Idea"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={tried ? error : undefined}
      />
      <Select label="Keep with" value={destinationId} onChange={(e) => setDestinationId(e.target.value)}>
        <option value="">No Destination yet</option>
        {choices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.stop ? `${d.stop} · ${d.name}` : d.name}
          </option>
        ))}
      </Select>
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
      <p className={styles.quiet}>The link and the note go with it; you can add the place later.</p>
      {convert.isError && (
        <p className={styles.problem} role="alert">
          It wasn't turned into an Idea. Try again.
        </p>
      )}
      <div className={styles.itemActions}>
        <Button variant="primary" type="submit" busy={convert.isPending}>
          Make it an Idea
        </Button>
        {item.url && (
          <LinkButton href={item.url} target="_blank" rel="noreferrer" icon="open_in_new" data-tip={item.url}>
            Open the link
          </LinkButton>
        )}
        <IconButton icon="delete" label={`Delete ${suggestedName(item)}`} onClick={onDelete} />
      </div>
    </form>
  );
}

function AddToInbox({
  tripId,
  hintId,
  onAdded,
}: {
  tripId: string;
  hintId: string | null;
  onAdded: (id: string) => void;
}) {
  const [value, setValue] = useState("");
  const create = useCreateInboxItem(tripId);
  const toast = useToast();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    if (!text) return;
    const id = crypto.randomUUID();
    // Shown in the list at once; offline it waits and is sent later.
    create.mutate(
      { id, destinationHintId: hintId, ...(isLink(text) ? { url: text } : { text }) },
      { onError: () => toast.show({ message: "That wasn't saved to the Inbox. Try again." }) },
    );
    setValue("");
    onAdded(id);
  };
  return (
    <form className={styles.addLine} onSubmit={submit}>
      <input
        aria-label="Paste a link or write a note"
        placeholder="Paste a link or write a note"
        value={value}
        autoComplete="off"
        onChange={(e) => setValue(e.target.value)}
      />
      <IconButton
        type="submit"
        icon="add"
        label="Save to the Inbox"
        disabledReason={value.trim() ? undefined : "nothing written yet"}
      />
    </form>
  );
}

/** Links and notes saved quickly, waiting to become Ideas: the list, and beside it the one picked. */
export function InboxPage({ tripId }: { tripId: string }) {
  const overview = useOverview(tripId).data;
  const inbox = useInbox(tripId);
  const { mayChoose } = useDocumentAccess();
  const newDocuments = useDocumentInbox(tripId).data?.items.length ?? 0;
  const remove = useDeleteInboxItem(tripId);
  const create = useCreateInboxItem(tripId);
  const toast = useToast();
  const isPhone = useIsPhone();
  const [pickedId, setPickedId] = useState<string | null>(null);
  if (!overview) return null;

  const current = stopOn(overview, todayIso(overview));
  const items = inbox.data ?? [];
  const open = items.filter((i) => !i.convertedIdeaId);
  const done = items.filter((i) => i.convertedIdeaId);
  const count = open.length + newDocuments;
  // There is always one open beside the list; on the phone only what was tapped.
  const picked = open.find((i) => i.id === pickedId) ?? (isPhone ? undefined : open[0]);

  const del = (item: InboxItem) => {
    remove.mutate(item.id);
    setPickedId(null);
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
    <div className={styles.pane}>
      {!isPhone && <h1>Inbox {count > 0 && <span className={styles.count}>{count}</span>}</h1>}
      <AddToInbox
        tripId={tripId}
        hintId={current?.destinationId ?? null}
        onAdded={(id) => !isPhone && setPickedId(id)}
      />
      <DocumentInbox tripId={tripId} tripName={overview.trip.name} />
      {inbox.isPending && <p className={styles.muted}>Loading the Inbox…</p>}
      {inbox.isSuccess && count === 0 && (
        <EmptyState title="The Inbox is empty">
          Share a link to Travelog from your phone, or paste one above. Later you make each one an Idea, or
          delete it.
          {mayChoose && " Documents you tag in Paperless show up here too."}
        </EmptyState>
      )}
      {open.length > 0 && (
        <ul className={styles.rows} aria-label="Inbox items">
          {open.map((item) => (
            <li key={item.id}>
              <ListRow
                title={item.title ?? item.text ?? item.url}
                meta={sourceLine(item)}
                trailing={
                  <span className={styles.quiet}>
                    {overview.destinations.find((d) => d.id === item.destinationHintId)?.name}
                  </span>
                }
                selected={!isPhone && item.id === picked?.id}
                onSelect={() => setPickedId(item.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <section aria-label="Made into Ideas">
          <SectionTitle as="h2" className={styles.doneTitle}>
            Made into Ideas
          </SectionTitle>
          <ul className={styles.rows}>
            {done.map((item) => (
              <li key={item.id}>
                <ListRow tone="muted" title={suggestedName(item)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
  const title = picked && (picked.title ?? picked.text ?? picked.url)!;
  const detail = picked && (
    <ItemDetail
      key={picked.id}
      tripId={tripId}
      overview={overview}
      item={picked}
      onDelete={() => del(picked)}
      onDone={() => setPickedId(null)}
    />
  );

  return (
    <TripFrame
      tripId={tripId}
      listLabel="Inbox"
      list={
        <>
          {list}
          {isPhone && picked && (
            <Sheet title={title} subtitle={sourceLine(picked)} onClose={() => setPickedId(null)}>
              {detail}
            </Sheet>
          )}
        </>
      }
      wideDetail
      detail={
        picked && (
          <article className={styles.itemDetail} aria-label={title}>
            <p className={styles.quiet}>{sourceLine(picked)}</p>
            <h2>{title}</h2>
            {detail}
          </article>
        )
      }
      phone={{ tab: "inbox", title: <h1>Inbox</h1> }}
    />
  );
}
