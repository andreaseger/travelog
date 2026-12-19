import { useState, type ReactNode } from "react";
import { Button, EmptyState, IconButton, LabelTab, Sheet, useToast } from "../../components/index.ts";
import {
  useDeleteIdea,
  useDestination,
  useIdeas,
  useSaveIdea,
  type DestinationDetail,
  type Idea,
  type IdeaInput,
} from "../../data/board.ts";
import { useIdeaFromPlace, type IdeaFromPlaceInput } from "../../data/places.ts";
import { useOverview, type Overview } from "../../data/trip.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { MapView, type LatLng, type MapMarker } from "../../map/index.ts";
import { mapFallback } from "../route/RouteMap.tsx";
import { TripFrame } from "../TripFrame.tsx";
import { useVisitActions } from "./AddToDay.tsx";
import { BoardDays, BoardStays } from "./BoardStops.tsx";
import { DeleteDestination, DestinationNotes, DestinationTodos } from "./BoardSections.tsx";
import { IdeaDetail } from "./IdeaDetail.tsx";
import { IdeaForm } from "./IdeaForm.tsx";
import { BoardHeader, IdeaFilters, IdeaRows, ideaStop } from "./IdeaList.tsx";
import { boardDays, noFilter, type IdeaFilter } from "./logic.ts";
import styles from "./Board.module.css";

/** What the detail pane (desktop) or the sheet (phone) shows. */
type Panel = { kind: "idea"; id: string } | { kind: "new" } | { kind: "edit"; id: string } | null;

const PIN_ID = "draft-pin";

/** The Stays of the Stops this board plans from: its own, or its base's for a Day Trip. */
function boardStays(overview: Overview, destination: DestinationDetail) {
  const own = overview.stops.filter((s) => s.destinationId === destination.id);
  const stops = own.length
    ? own
    : overview.stops.filter((s) => s.destinationId === destination.baseDestinationId);
  return stops.flatMap((s) => s.stays.map((stay) => ({ ...stay, stop: s.number })));
}

function mapMarkers(
  overview: Overview,
  destination: DestinationDetail,
  ideas: readonly Idea[],
  hidden: string | null,
  pin: LatLng | null,
): MapMarker[] {
  const markers: MapMarker[] = [];
  for (const stay of boardStays(overview, destination)) {
    if (stay.lat === null || stay.lng === null) continue;
    markers.push({
      id: `stay:${stay.id}`,
      kind: "stay",
      position: { lat: stay.lat, lng: stay.lng },
      label: stay.name,
    });
  }
  for (const idea of ideas) {
    if (idea.lat === null || idea.lng === null || idea.id === hidden) continue;
    const stop = ideaStop(idea, overview);
    markers.push({
      id: idea.id,
      kind: stop ? "visit" : "idea",
      stop,
      icon: ideaCategoryIcons[idea.category],
      position: { lat: idea.lat, lng: idea.lng },
      label: stop ? `${idea.name}, scheduled` : idea.name,
    });
  }
  if (pin) markers.push({ id: PIN_ID, kind: "idea", icon: "add_location", position: pin, label: "New pin" });
  return markers;
}

export function BoardPage({ tripId, destinationId }: { tripId: string; destinationId: string }) {
  const overview = useOverview(tripId).data;
  const destination = useDestination(tripId, destinationId);
  const ideasQuery = useIdeas(tripId, destinationId);
  const isPhone = useIsPhone();
  const toast = useToast();
  const visits = useVisitActions(tripId, destinationId);
  const saveIdea = useSaveIdea(tripId, destinationId);
  const deleteIdea = useDeleteIdea(tripId, destinationId);
  const fromPlace = useIdeaFromPlace(tripId, destinationId);

  const [filter, setFilter] = useState<IdeaFilter>(noFilter);
  const [panel, setPanel] = useState<Panel>(null);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [picking, setPicking] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);

  if (!overview) return null;
  const name =
    destination.data?.name ?? overview.destinations.find((d) => d.id === destinationId)?.name ?? "";
  const frame = (list: ReactNode, extra: Partial<Parameters<typeof TripFrame>[0]> = {}) => (
    <TripFrame
      tripId={tripId}
      view="board"
      crumbs={name ? [{ label: name }] : []}
      listLabel={`Ideas in ${name}`}
      list={list}
      phone={{ tab: "route", title: name ? `${name} · Ideas` : "Ideas" }}
      {...extra}
    />
  );

  if (destination.isError || ideasQuery.isError)
    return frame(
      <EmptyState icon="wrong_location" title="This Destination isn't on the board">
        It may have been removed from the Trip. Pick a Stop in the route strip.
      </EmptyState>,
    );
  if (!destination.data || !ideasQuery.data)
    return frame(<p className={`${styles.pane} ${styles.muted}`}>Loading the board…</p>);

  const dest = destination.data;
  const ideas = ideasQuery.data;
  const days = boardDays(overview, destinationId);
  const lang = dest.lang;
  const current = panel && panel.kind !== "new" ? ideas.find((i) => i.id === panel.id) : undefined;

  const openIdea = (id: string) => {
    setPanel({ kind: "idea", id });
    setPicking(false);
  };
  const openNew = (at: LatLng | null = null) => {
    fromPlace.reset();
    setPin(at);
    setPanel({ kind: "new" });
  };
  const openEdit = (idea: Idea) => {
    setPin(idea.lat !== null && idea.lng !== null ? { lat: idea.lat, lng: idea.lng } : null);
    setPanel({ kind: "edit", id: idea.id });
  };
  const close = () => {
    setPanel(null);
    setPin(null);
    setPicking(false);
  };
  const editing = panel?.kind === "new" || panel?.kind === "edit";

  const save = (input: IdeaInput) => {
    const isNew = panel?.kind === "new";
    const id = isNew ? crypto.randomUUID() : current!.id;
    saveIdea.mutate(
      { id, input, isNew },
      {
        onSuccess: () => {
          setPin(null);
          setPicking(false);
          setPanel({ kind: "idea", id });
          toast.show({
            message: isNew ? `${input.name} added to ${dest.name}` : `${input.name} saved`,
            icon: "check",
          });
        },
      },
    );
  };

  const saveFromPlace = (input: IdeaFromPlaceInput) => {
    const id = crypto.randomUUID();
    fromPlace.mutate(
      { ...input, id },
      {
        onSuccess: (idea) => {
          setPin(null);
          setPicking(false);
          setPanel({ kind: "idea", id });
          toast.show({ message: `${idea.name} added to ${dest.name}`, icon: "check" });
        },
      },
    );
  };

  const form = editing && (
    <IdeaForm
      key={panel.kind === "edit" ? panel.id : "new"}
      idea={panel.kind === "edit" ? current : undefined}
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
      placeContext={{
        near: dest.lat !== null && dest.lng !== null ? { lat: dest.lat, lng: dest.lng } : null,
        lang: dest.lang,
      }}
      onSaveFromPlace={saveFromPlace}
      onPin={setPin}
      onCancel={() => (panel.kind === "edit" ? openIdea(panel.id) : close())}
    />
  );
  const detail = current && panel?.kind === "idea" && (
    <IdeaDetail
      idea={current}
      stop={ideaStop(current, overview)}
      lang={lang}
      days={days}
      onAdd={(day) => visits.add(current, day)}
      onRemove={(visit) => visits.remove(current, visit)}
      onEdit={() => openEdit(current)}
      onDelete={() => {
        close();
        deleteIdea.mutate(current.id, {
          onSuccess: () => toast.show({ message: `${current.name} deleted`, icon: "delete" }),
          onError: () => toast.show({ message: `${current.name} wasn't deleted. Try again.`, icon: "error" }),
        });
      }}
      onClose={isPhone ? undefined : close}
    />
  );
  const formTitle = panel?.kind === "edit" ? `Edit ${current?.name ?? "Idea"}` : "New Idea";

  const list = (
    <div className={styles.pane}>
      <BoardHeader tripId={tripId} destination={dest} overview={overview} />
      <BoardDays tripId={tripId} overview={overview} destinationId={destinationId} />
      <BoardStays tripId={tripId} overview={overview} destinationId={destinationId} />
      <div>
        <Button icon="add" onClick={() => openNew()}>
          Add an Idea
        </Button>
      </div>
      {ideas.length > 0 && (
        <IdeaFilters ideas={ideas} filter={filter} onChange={setFilter} destinationName={dest.name} />
      )}
      <IdeaRows
        ideas={ideas}
        overview={overview}
        lang={lang}
        days={days}
        selectedId={current?.id ?? null}
        hoveredId={hovered}
        filter={filter}
        onFilterChange={setFilter}
        onSelect={openIdea}
        onHover={setHovered}
        onAddToDay={visits.add}
        onAddIdea={() => openNew()}
      />
      <DestinationNotes tripId={tripId} destination={dest} />
      <DestinationTodos tripId={tripId} destination={dest} ideas={ideas} />
      <DeleteDestination tripId={tripId} destination={dest} ideas={ideas} overview={overview} />
    </div>
  );

  if (isPhone) {
    return frame(list, {
      phone: {
        tab: "route",
        title: `${dest.name} · Ideas`,
        content: (
          <>
            {list}
            <Sheet
              open={!!panel && (editing || !!current)}
              onClose={close}
              title={editing ? formTitle : (current?.name ?? "")}
            >
              {editing ? form : detail}
            </Sheet>
          </>
        ),
      },
    });
  }

  const map = (
    <div className={styles.mapPane}>
      <MapView
        label={`Map of Ideas in ${dest.name}`}
        markers={mapMarkers(
          overview,
          dest,
          ideas,
          panel?.kind === "edit" ? panel.id : null,
          editing ? pin : null,
        )}
        selectedId={current?.id ?? null}
        hoveredId={hovered}
        onMarkerHover={(id) => setHovered(id && !id.startsWith("stay:") && id !== PIN_ID ? id : null)}
        onMarkerClick={(id) => {
          if (!id.startsWith("stay:") && id !== PIN_ID) openIdea(id);
        }}
        onMapClick={
          picking
            ? (at) => {
                setPicking(false);
                if (editing) setPin(at);
                else openNew(at);
              }
            : undefined
        }
        fitKey={destinationId}
        fallback={mapFallback(overview, destinationId)}
      />
      <div className={styles.mapTools}>
        <IconButton
          icon="add_location_alt"
          label="Drop a pin to add an Idea"
          pressed={picking}
          onClick={() => setPicking((p) => !p)}
        />
        {picking && <span className={styles.mapHint}>Click the map to drop a pin</span>}
      </div>
    </div>
  );

  const detailPane = editing ? (
    <div className={styles.pane}>
      <div className={styles.detailHead}>
        <LabelTab>{formTitle}</LabelTab>
        <IconButton icon="close" label="Close" onClick={close} />
      </div>
      {form}
    </div>
  ) : (
    detail || undefined
  );

  return frame(list, { map, detail: detailPane });
}
