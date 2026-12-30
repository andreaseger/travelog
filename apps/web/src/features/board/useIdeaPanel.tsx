import { isInCity, positionOf } from "@travelog/domain/rules";
import { useState, type ReactNode } from "react";
import { Button, Details, IconButton, Menu, PaneHead, useToast } from "../../components/index.ts";
import { useHideIdea, useKeepWith, useSaveIdea, useTakeBackIdea, type Idea } from "../../data/board.ts";
import { useRouteMutations } from "../../data/route.ts";
import { useIdeaFromPlace, type IdeaFromPlaceInput } from "../../data/places.ts";
import type { Overview } from "../../data/trip.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import type { LatLng, MapMarker } from "../../map/index.ts";
import type { useReplan } from "../day/useReplan.ts";
import { ideaLocalName } from "../localName.ts";
import { whereIs, type Nearness } from "../nearness.ts";
import { tripClock } from "../tripClock.ts";
import type { NewIdea } from "../stop/AddPlaceField.tsx";
import { dayOfMonth } from "./AddToDay.tsx";
import { IdeaDetail } from "./IdeaDetail.tsx";
import { IdeaForm, type IdeaFormInput } from "./IdeaForm.tsx";
import type { BoardDay } from "./logic.ts";
import { useMinute } from "../../lib/useMinute.ts";
import styles from "./Board.module.css";

const PIN_ID = "draft-pin";
type Made = Promise<Pick<Idea, "id" | "name"> & Partial<Idea>>;

/**
 * The details of one Idea, and the forms to add or change one, as the pane (or the phone's sheet)
 * of a screen that lists Ideas and shows them on a map: the Stop view and the Ideas view. A new
 * Idea belongs to its spot on the map; only one without a location is kept with `from`.
 */
export function useIdeaPanel({
  tripId,
  overview,
  ideas,
  areas,
  from,
  day,
  replan,
  selectedId,
  onSelect,
  near,
  daysFor,
  mainFor,
  onMade,
}: {
  tripId: string;
  overview: Overview;
  ideas: readonly Idea[];
  areas: Nearness["areas"];
  /** The Destination the screen is about, if any. */
  from: Overview["destinations"][number] | null;
  /** The day shown: a new Idea goes on it too, unless "Idea only" is chosen. */
  day?: string;
  replan: ReturnType<typeof useReplan>;
  /** The Idea whose details are open; the screen keeps it, in its state or in the address. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Where searches look. */
  near: LatLng | null;
  daysFor: (idea: Idea) => readonly BoardDay[];
  mainFor?: (idea: Idea) => { label: string; icon: string; onClick: () => void } | undefined;
  /** An Idea was added. */
  onMade?: (idea: Partial<Idea>) => void;
}) {
  useMinute();
  const toast = useToast();
  const isPhone = useIsPhone();
  const saveIdea = useSaveIdea(tripId);
  const takeBack = useTakeBackIdea(tripId);
  const hideIdea = useHideIdea(tripId);
  const { undo: undoChanges } = useRouteMutations(tripId);
  const fromPlace = useIdeaFromPlace(tripId);
  const keepWith = useKeepWith(tripId);
  const [form, setForm] = useState<{ kind: "new"; start: string } | { kind: "edit" } | null>(null);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [picking, setPicking] = useState(false);

  const picked = selectedId ? (ideas.find((i) => i.id === selectedId) ?? null) : null;
  const editing = form?.kind === "new" || (form?.kind === "edit" && !!picked);

  const settle = () => {
    setForm(null);
    setPin(null);
    setPicking(false);
  };
  const close = () => {
    settle();
    if (selectedId) onSelect(null);
  };
  const open = (id: string) => {
    settle();
    onSelect(id);
  };
  const openNew = (start: string, at: LatLng | null = null) => {
    fromPlace.reset();
    saveIdea.reset();
    if (selectedId) onSelect(null);
    setPin(at);
    setForm({ kind: "new", start });
  };

  /** Without a location (its own or the Destination's) only the pin says where an Idea belongs. */
  const pinned = (located: boolean) =>
    from && !(located && positionOf(from)) ? { destinationId: from.id } : {};

  /** Creates an Idea and, with a date, schedules it in the same go. One Undo takes both back. */
  const create = async (made: Made, date: string | undefined) => {
    const idea = await made;
    onMade?.(idea);
    const undo = () => takeBack.mutate(idea.id);
    if (date) replan.schedule(idea, date, undo);
    else {
      const where =
        idea.lat === undefined
          ? null
          : whereIs({ destinationId: null, lng: null, ...idea, lat: idea.lat }, areas, from);
      toast.undoable(`${idea.name} added${where ? `. ${where}` : " to the Ideas"}`, undo);
    }
    return idea.id;
  };
  const addNew = async (idea: NewIdea, date?: string) => {
    const id = crypto.randomUUID();
    try {
      await create(
        idea.kind === "place"
          ? fromPlace.mutateAsync({ id, ref: idea.ref, session: idea.session, ...pinned(true) })
          : idea.kind === "link"
            ? fromPlace.mutateAsync({ id, url: idea.url, ...pinned(true) })
            : saveIdea.mutateAsync({ id, isNew: true, input: { name: idea.name, ...pinned(false) } }),
        date,
      );
      return true;
    } catch (error) {
      const why = error instanceof Error ? error.message : "try again";
      toast.show({
        message: `${idea.kind === "link" ? "The place" : idea.name} wasn't added: ${why}`,
      });
      return false;
    }
  };

  // The form shows why it failed itself.
  const saveNew = (made: Made, ideaOnly: boolean) =>
    void create(made, ideaOnly ? undefined : day).then(open, () => {});
  const save = (input: IdeaFormInput, ideaOnly: boolean) => {
    if (form?.kind === "edit" && picked)
      return saveIdea.mutate(
        { id: picked.id, input, isNew: false },
        {
          onSuccess: () => {
            open(picked.id);
            toast.show({ message: `${input.name} saved` });
          },
        },
      );
    const all = { ...input, ...pinned(input.lat != null) };
    saveNew(saveIdea.mutateAsync({ id: crypto.randomUUID(), input: all, isNew: true }), ideaOnly);
  };
  const saveFromPlace = (input: IdeaFromPlaceInput, ideaOnly: boolean) =>
    saveNew(fromPlace.mutateAsync({ ...input, ...pinned(true), id: crypto.randomUUID() }), ideaOnly);

  const nameOf = (id: string) => overview.destinations.find((d) => d.id === id)?.name ?? "";
  const keep = (idea: Idea, destinationId: string | null) => {
    const before = idea.destinationId;
    keepWith.mutate(
      { id: idea.id, destinationId },
      {
        onSuccess: () =>
          toast.undoable(
            destinationId
              ? `${idea.name} is kept with ${nameOf(destinationId)}`
              : `${idea.name} isn't kept with ${nameOf(before ?? "")} any more`,
            () => keepWith.mutate({ id: idea.id, destinationId: before }),
          ),
        onError: () => toast.show({ message: `${idea.name} didn't change. Try again.` }),
      },
    );
  };
  const keepButton = (idea: Idea): ReactNode => {
    const kept = idea.destinationId;
    if (kept && (!from || kept === from.id))
      return (
        <Button variant="text" icon="keep_off" onClick={() => keep(idea, null)}>
          Don't keep with {nameOf(kept)}
        </Button>
      );
    if (from)
      return isInCity(idea, from) ? null : (
        <Button variant="text" icon="keep" onClick={() => keep(idea, from.id)}>
          Keep with {from.name}
        </Button>
      );
    const ids = [...new Set(overview.stops.map((s) => s.destinationId))];
    return ids.length ? (
      <Menu
        label={`Keep ${idea.name} with a Destination`}
        text="Keep with"
        variant="text"
        align="start"
        icon="keep"
        items={ids.map((id) => ({ id, label: nameOf(id), icon: "keep", onSelect: () => keep(idea, id) }))}
      />
    ) : null;
  };

  const title = form?.kind === "edit" ? `Edit ${picked?.name ?? "Idea"}` : "New Idea";
  const content: ReactNode = editing ? (
    <IdeaForm
      key={form.kind === "edit" ? picked!.id : "new"}
      idea={form.kind === "edit" ? picked! : undefined}
      start={form.kind === "new" ? form.start : undefined}
      day={form.kind === "new" && day ? dayOfMonth(day) : undefined}
      pin={pin}
      onClearPin={() => setPin(null)}
      onPickOnMap={isPhone ? undefined : () => setPicking((p) => !p)}
      picking={picking}
      busy={saveIdea.isPending || fromPlace.isPending}
      error={
        fromPlace.isError
          ? `The Idea wasn't added: ${fromPlace.error.message}`
          : saveIdea.isError
            ? "The Idea didn't save. Check the fields and the connection, then try again."
            : undefined
      }
      onSave={save}
      placeContext={{ near, lang: from?.lang ?? null }}
      onSaveFromPlace={saveFromPlace}
      onPin={setPin}
      onCancel={() => (form.kind === "edit" ? settle() : close())}
    />
  ) : picked ? (
    <IdeaDetail
      key={picked.id}
      tripId={tripId}
      overview={overview}
      idea={picked}
      local={ideaLocalName(overview, picked)}
      where={whereIs(picked, areas, from)}
      days={daysFor(picked)}
      now={tripClock(overview)}
      main={mainFor?.(picked)}
      keep={keepButton(picked)}
      onAdd={(date) => replan.planFor(picked, null, date)}
      onRemove={(v) => replan.unplan(picked, v)}
      onEdit={() => {
        saveIdea.reset();
        fromPlace.reset();
        setPin(positionOf(picked));
        setForm({ kind: "edit" });
      }}
      onHide={() => {
        close();
        const planned = picked.visits.length > 0;
        hideIdea.mutate(picked.id, {
          onSuccess: (undo) =>
            toast.undoable(`${picked.name} is hidden on this Trip${planned ? " and off its days" : ""}`, () =>
              undoChanges.mutate(undo),
            ),
          onError: () => toast.show({ message: `${picked.name} wasn't hidden. Try again.` }),
        });
      }}
      onClose={close}
    />
  ) : null;

  const pinMarker: MapMarker[] =
    editing && pin
      ? [{ id: PIN_ID, kind: "idea", icon: "add_location", position: pin, label: "New pin" }]
      : [];

  return {
    /** The Idea shown or edited. */
    picked,
    editing,
    /** The details or the form, without a frame: for the phone's sheet. */
    content,
    title: editing ? title : (picked?.name ?? ""),
    /** The same as a detail pane; the form gets its heading and close button. */
    pane: editing ? (
      <Details>
        <PaneHead title={title} onClose={close} />
        <div className={styles.detailForm}>{content}</div>
      </Details>
    ) : (
      content
    ),
    open,
    openNew,
    close,
    /** Gives up the form, for something else to open in its place. */
    dismiss: settle,
    addNew,
    /** The pin being placed, and the Idea it replaces on the map while that one is edited. */
    pinMarker,
    movingId: form?.kind === "edit" ? selectedId : null,
    /** For MapView: a click sets the pin while one is being placed. */
    onMapClick: picking
      ? (at: LatLng) => {
          setPicking(false);
          if (editing) setPin(at);
          else openNew("", at);
        }
      : undefined,
    pinTool: (
      <>
        <IconButton
          icon="add_location_alt"
          label="Drop a pin to add an Idea"
          pressed={picking}
          onClick={() => setPicking((p) => !p)}
        />
        {picking && <span className={styles.mapHint}>Click the map to drop a pin</span>}
      </>
    ),
  };
}

export type IdeaPanel = ReturnType<typeof useIdeaPanel>;
