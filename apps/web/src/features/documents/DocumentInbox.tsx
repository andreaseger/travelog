import { useState } from "react";
import {
  Button,
  EmptyState,
  Icon,
  ListRow,
  Loading,
  Menu,
  SectionTitle,
  separated,
  Sheet,
  TextField,
  useToast,
} from "../../components/index.ts";
import {
  useDocumentInbox,
  useDocumentMutations,
  useDocumentOwners,
  type DocumentOwner,
  type NewDocument,
  type OwnerChoice,
} from "../../data/documents.ts";
import { formatShortDate } from "../route/format.ts";
import { documentIcon, documentMeta, matchText, ownerIcon } from "./documentText.ts";
import styles from "./Documents.module.css";

/** An owner as it is told apart from others: a Leg Option also by its Leg. */
const ownerName = ({ ownerType, name, where }: Pick<OwnerChoice, "ownerType" | "name" | "where">) =>
  ownerType === "legOption" && where ? `${name}, ${where}` : name;

/**
 * New documents in Paperless with the travel tag, for the user whose Paperless it is: each with
 * where it probably belongs. Nothing is linked until they say so.
 */
export function DocumentInbox({ tripId, tripName }: { tripId: string; tripName: string }) {
  const inbox = useDocumentInbox(tripId, { fresh: true }).data;
  const { link, remove, dismiss, undismiss } = useDocumentMutations(tripId);
  const toast = useToast();
  const [choosing, setChoosing] = useState<NewDocument | null>(null);
  if (!inbox || (!inbox.items.length && !inbox.problem)) return null;

  const linkTo = (document: NewDocument, owner: DocumentOwner, name: string) => {
    setChoosing(null);
    link.mutate(
      { ownerType: owner.ownerType, ownerId: owner.ownerId, paperlessId: document.paperlessId },
      {
        onSuccess: ({ id }) => toast.undoable(`${document.title} linked to ${name}`, () => remove.mutate(id)),
        onError: (error) => toast.show({ message: `${document.title} wasn't linked. ${error.message}` }),
      },
    );
  };
  const wholeTrip = (document: NewDocument) =>
    linkTo(document, { ownerType: "trip", ownerId: tripId }, tripName);
  const notHere = (document: NewDocument) =>
    dismiss.mutate(document.paperlessId, {
      onSuccess: () => toast.undoable("Taken out of the Inbox", () => undismiss.mutate(document.paperlessId)),
    });

  return (
    <section aria-label="New in Paperless">
      <SectionTitle as="h2">New in Paperless</SectionTitle>
      {inbox.problem && <p className={styles.quiet}>{inbox.problem}.</p>}
      <ul className={styles.rows}>
        {inbox.items.map((document) => {
          const { match } = document;
          const busy = link.isPending && link.variables.paperlessId === document.paperlessId;
          return (
            <li key={document.paperlessId} className={styles.newItem}>
              <ListRow
                media={<Icon name={documentIcon(document.mime)} className={styles.icon} />}
                title={document.title}
                meta={separated([documentMeta(document), match ? matchText(match.reason) : "No match found"])}
                trailing={
                  <Menu
                    label={`Actions for ${document.title}`}
                    items={[
                      ...(document.openUrl
                        ? [
                            {
                              id: "open",
                              label: "Open in Paperless",
                              icon: "open_in_new",
                              onSelect: () => window.open(document.openUrl!, "_blank", "noreferrer"),
                            },
                          ]
                        : []),
                      {
                        id: "trip",
                        label: "Link to the whole Trip",
                        icon: ownerIcon.trip,
                        onSelect: () => wholeTrip(document),
                      },
                      {
                        id: "not",
                        label: "Not for this Trip",
                        icon: "close",
                        onSelect: () => notHere(document),
                      },
                    ]}
                  />
                }
              />
              <div className={styles.newActions}>
                {match ? (
                  <>
                    <Button
                      icon={ownerIcon[match.ownerType]}
                      busy={busy}
                      onClick={() => linkTo(document, match, ownerName(match))}
                    >
                      Link to {ownerName(match)}
                    </Button>
                    <Button variant="text" onClick={() => setChoosing(document)}>
                      Somewhere else…
                    </Button>
                  </>
                ) : (
                  <>
                    <Button busy={busy} onClick={() => setChoosing(document)}>
                      Choose where it belongs…
                    </Button>
                    <Button variant="text" onClick={() => wholeTrip(document)}>
                      Whole Trip
                    </Button>
                  </>
                )}
                <Button variant="text" onClick={() => notHere(document)}>
                  Not for this Trip
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <Sheet
        open={choosing !== null}
        onClose={() => setChoosing(null)}
        title="Where does it belong?"
        subtitle={choosing?.title}
      >
        {choosing && (
          <OwnerPicker
            tripId={tripId}
            tripName={tripName}
            onPick={(owner, name) => linkTo(choosing, owner, name)}
          />
        )}
      </Sheet>
    </section>
  );
}

const GROUPS = [
  { type: "stay", title: "Stays" },
  { type: "legOption", title: "Leg Options" },
  { type: "idea", title: "Ideas" },
] as const;

/** Everything in the Trip a document can be linked to, the whole Trip first. */
function OwnerPicker({
  tripId,
  tripName,
  onPick,
}: {
  tripId: string;
  tripName: string;
  onPick: (owner: DocumentOwner, name: string) => void;
}) {
  const owners = useDocumentOwners(tripId, true);
  const [text, setText] = useState("");
  const words = text.trim().toLowerCase();
  const found = (owners.data ?? []).filter((o) => `${o.name} ${o.where ?? ""}`.toLowerCase().includes(words));
  return (
    <div className={styles.picker}>
      <TextField
        type="search"
        label="Find a Stay, a Leg or an Idea"
        icon="search"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {!words && (
        <ListRow
          media={<Icon name={ownerIcon.trip} className={styles.icon} />}
          title="The whole Trip"
          meta={tripName}
          onSelect={() => onPick({ ownerType: "trip", ownerId: tripId }, tripName)}
        />
      )}
      {owners.isPending && <Loading />}
      {owners.isError && <p className={styles.problem}>{owners.error.message}</p>}
      {GROUPS.map(({ type, title }) => {
        const group = found.filter((o) => o.ownerType === type);
        if (!group.length) return null;
        return (
          <section key={type} aria-label={title}>
            <SectionTitle as="h3" className={styles.found}>
              {title}
            </SectionTitle>
            <ul className={styles.rows}>
              {group.map((o) => (
                <li key={o.ownerId}>
                  <ListRow
                    media={<Icon name={ownerIcon[type]} className={styles.icon} />}
                    title={o.name}
                    meta={separated([o.where, o.date && formatShortDate(o.date)])}
                    onSelect={() => onPick(o, ownerName(o))}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {owners.isSuccess && words && !found.length && (
        <EmptyState title="Nothing found">Try another word of its name or city.</EmptyState>
      )}
    </div>
  );
}
