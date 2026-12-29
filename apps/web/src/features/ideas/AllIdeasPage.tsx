import { languageAt, tripAreas, type Area } from "@travelog/domain/rules";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  CategoryIcon,
  Details,
  EmptyState,
  Icon,
  IconButton,
  ListRow,
  Loading,
  PaneHead,
  PlaceName,
  Segmented,
  Separated,
  Sheet,
  useToast,
} from "../../components/index.ts";
import { allIdeasQuery, useAllIdeasMutations, type SharedIdea } from "../../data/allIdeas.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { scriptsOf, useScriptFonts } from "../../design/fonts.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { DesktopShell } from "../../layouts/DesktopShell.tsx";
import { PhoneShell } from "../../layouts/PhoneShell.tsx";
import { useEscape } from "../../lib/useEscape.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { MapView, type LatLng, type MapArea, type MapMarker } from "../../map/index.ts";
import { IdeaFold } from "../board/IdeaFold.tsx";
import { IdeaForm, type IdeaFormInput } from "../board/IdeaForm.tsx";
import { categoryLabels } from "../board/logic.ts";
import { onMap, OnMapNote } from "../board/OnMapNote.tsx";
import { AddPlaceField, type NewIdea } from "../stop/AddPlaceField.tsx";
import { SyncStatus } from "../SyncStatus.tsx";
import { AppMenu } from "../TripMenu.tsx";
import { SamePlaces } from "./SamePlaces.tsx";
import { SharedIdeaDetail } from "./SharedIdeaDetail.tsx";
import board from "../board/Board.module.css";
import stop from "../stop/Stop.module.css";
import styles from "./AllIdeas.module.css";

type Show = "new" | "visited";
export type IdeasSearch = {
  /** Open this Idea's details. */
  idea?: string;
  /** Only the ones not visited yet, or only those that were. */
  show?: Show;
};

export const validateIdeasSearch = (search: Record<string, unknown>): IdeasSearch => ({
  idea: typeof search.idea === "string" ? search.idea : undefined,
  show: search.show === "new" || search.show === "visited" ? search.show : undefined,
});

/** Degrees the map may show for a search to prefer what is on it; wider it looks everywhere. */
const SEARCH_SPAN = 20;
/** With this few on the map, their areas are open. */
const FEW = 12;
const PIN_ID = "draft-pin";
const none: readonly SharedIdea[] = [];

/** The language of an Idea's local name, for its script. */
const localOf = (idea: SharedIdea) =>
  idea.localName && !idea.localNameHidden
    ? { text: idea.localName, lang: languageAt({ ...idea, destinationId: null }, []) ?? "und" }
    : undefined;

/** By area, the fullest first; one alone in its area has nothing to fold. */
function byArea(ideas: readonly SharedIdea[]) {
  const areas = tripAreas(
    ideas.map((idea) => ({ ...idea, destinationId: null, priority: "want" })),
    [],
  );
  const groups = new Map<string, { area: Area; ideas: SharedIdea[] }>();
  const placeless: SharedIdea[] = [];
  for (const idea of ideas) {
    const area = areas.get(idea.id);
    if (!area) placeless.push(idea);
    else if (groups.has(area.key)) groups.get(area.key)!.ideas.push(idea);
    else groups.set(area.key, { area, ideas: [idea] });
  }
  const all = [...groups.values()];
  return {
    areas,
    placeless,
    alone: all.flatMap((group) => (group.ideas.length === 1 ? group.ideas : [])),
    groups: all
      .filter((group) => group.ideas.length > 1)
      .sort((a, b) => b.ideas.length - a.ideas.length || a.area.name.localeCompare(b.area.name)),
  };
}

/** Every Idea on this server on one map, whichever Trip it came from: to look around, add and tidy up. */
export function AllIdeasPage({
  search,
  setSearch,
}: {
  search: IdeasSearch;
  setSearch: (search: IdeasSearch) => void;
}) {
  const isPhone = useIsPhone();
  const online = useIsOnline();
  const toast = useToast();
  const navigate = useNavigate();
  const query = useQuery(allIdeasQuery);
  const all = query.data ?? none;
  const { create, createFromPlace, update, remove } = useAllIdeasMutations();
  const [view, setView] = useState<MapArea | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const [mapShown, setMapShown] = useState(false);
  const [form, setForm] = useState<{ kind: "new"; start: string } | { kind: "edit" } | null>(null);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [picking, setPicking] = useState(false);

  useScriptFonts(scriptsOf(all));

  const picked = all.find((i) => i.id === search.idea) ?? null;
  const editing = form?.kind === "new" || (form?.kind === "edit" && !!picked);
  const shown = useMemo(
    () => (search.show ? all.filter((i) => !!i.visited === (search.show === "visited")) : all),
    [all, search.show],
  );
  const listed = useMemo(() => onMap(shown, view), [shown, view]);
  const { groups, alone, placeless } = useMemo(() => byArea(listed), [listed]);
  const areas = useMemo(() => byArea(all).areas, [all]);
  const areaOf = (idea: SharedIdea) => {
    const name = areas.get(idea.id)?.name;
    return name && name !== idea.name ? name : null;
  };
  const near = view && view.span <= SEARCH_SPAN ? view.center : null;

  const settle = () => {
    setForm(null);
    setPin(null);
    setPicking(false);
  };
  const open = (id: string | undefined) => {
    settle();
    setSearch({ show: search.show, idea: id });
  };
  const close = () => open(undefined);
  const openNew = (start: string, at: LatLng | null = null) => {
    create.reset();
    createFromPlace.reset();
    setSearch({ show: search.show });
    setPin(at);
    setForm({ kind: "new", start });
  };
  const showAll = () => {
    setView(null);
    setFitKey((k) => k + 1);
  };

  /** Shows what was added; a place that was there already is opened just the same. */
  const added = (idea: SharedIdea, id: string) => {
    open(idea.id);
    if (idea.lat !== null && !onMap([idea], view).length) showAll();
    if (idea.id !== id) return toast.show({ message: `${idea.name} was among your Ideas already` });
    toast.undoable(`${idea.name} added to All Ideas`, () => {
      close();
      remove.mutate(idea.id);
    });
  };
  const addNew = async (idea: NewIdea) => {
    const id = crypto.randomUUID();
    try {
      added(
        idea.kind === "name"
          ? await create.mutateAsync({ id, name: idea.name })
          : await createFromPlace.mutateAsync(
              idea.kind === "place" ? { id, ref: idea.ref, session: idea.session } : { id, url: idea.url },
            ),
        id,
      );
      return true;
    } catch (error) {
      toast.show({
        message: `${idea.kind === "link" ? "The place" : idea.name} wasn't added: ${error instanceof Error ? error.message : "try again"}`,
      });
      return false;
    }
  };
  const save = (input: IdeaFormInput) => {
    if (form?.kind === "edit" && picked)
      return update.mutate(
        { ...input, id: picked.id },
        {
          onSuccess: () => {
            settle();
            toast.show({ message: `${input.name} saved` });
          },
        },
      );
    const id = crypto.randomUUID();
    create.mutate({ ...input, id }, { onSuccess: (idea) => added(idea, id) });
  };

  const error = form?.kind === "edit" ? update.error : (createFromPlace.error ?? create.error);
  const title = form?.kind === "edit" ? `Edit ${picked?.name ?? "Idea"}` : "New Idea";
  const detail = editing ? (
    <IdeaForm
      key={form.kind === "edit" ? picked!.id : "new"}
      shared
      idea={form.kind === "edit" ? picked! : undefined}
      start={form.kind === "new" ? form.start : undefined}
      pin={pin}
      onClearPin={() => setPin(null)}
      onPickOnMap={isPhone ? undefined : () => setPicking((p) => !p)}
      picking={picking}
      busy={create.isPending || createFromPlace.isPending || update.isPending}
      error={error ? `The Idea wasn't saved: ${error.message}` : undefined}
      onSave={save}
      placeContext={{ near, lang: null }}
      onSaveFromPlace={({ destinationId: _d, priority: _p, ...input }) => {
        const id = crypto.randomUUID();
        createFromPlace.mutate({ ...input, id }, { onSuccess: (idea) => added(idea, id) });
      }}
      onPin={setPin}
      onCancel={() => (form.kind === "edit" ? settle() : close())}
    />
  ) : picked ? (
    <SharedIdeaDetail
      key={picked.id}
      idea={picked}
      local={localOf(picked)}
      where={areaOf(picked)}
      others={all.filter((i) => picked.maybeSame.includes(i.id))}
      onOpen={open}
      onEdit={() => {
        update.reset();
        setPin(picked.lat !== null && picked.lng !== null ? { lat: picked.lat, lng: picked.lng } : null);
        setForm({ kind: "edit" });
      }}
      onDelete={() => {
        close();
        remove.mutate(picked.id, {
          onSuccess: () => toast.show({ message: `${picked.name} deleted` }),
          onError: (e) => toast.show({ message: `${picked.name} wasn't deleted: ${e.message}` }),
        });
      }}
      onClose={close}
    />
  ) : null;
  useEscape(detail ? close : null);

  const rows = (label: string, ideas: readonly SharedIdea[]) => (
    <ul className={board.rows} aria-label={label}>
      {ideas.map((idea) => (
        <li key={idea.id} onPointerEnter={() => setHovered(idea.id)} onPointerLeave={() => setHovered(null)}>
          <ListRow
            className={hovered === idea.id ? board.hovered : undefined}
            media={<CategoryIcon category={idea.category} label={categoryLabels[idea.category]} />}
            title={<PlaceName name={idea.name} local={localOf(idea)} />}
            meta={
              idea.visited ? (
                `visited on ${idea.visited.tripName}`
              ) : idea.trips.some((t) => !t.hidden) ? (
                <Separated parts={idea.trips.filter((t) => !t.hidden).map((t) => t.name)} />
              ) : undefined
            }
            selected={search.idea === idea.id && !editing}
            onSelect={() => (search.idea === idea.id && !editing ? close() : open(idea.id))}
          />
        </li>
      ))}
    </ul>
  );

  const few = listed.length <= FEW;
  const list = (
    <div className={stop.pane}>
      <div className={stop.field}>
        <AddPlaceField
          label="Find or add a place"
          ideas={useSearchable(all)}
          where={areaOf}
          localOf={localOf}
          days={[]}
          day={undefined}
          near={near}
          onAddNew={addNew}
          onShow={(idea) => open(idea.id)}
          onForm={(start) => openNew(start)}
        />
      </div>
      {!query.data ? (
        query.isError || !online ? (
          <p className={stop.empty}>
            The Ideas weren't saved for offline use. They load when you're back online.
          </p>
        ) : (
          <Loading label="Loading the Ideas…" />
        )
      ) : !all.length ? (
        <EmptyState title="No Ideas yet">
          Save places you might want to visit one day. Every Trip shows the ones near its Stops by itself.
        </EmptyState>
      ) : (
        <>
          <div className={styles.which}>
            <Segmented
              label="Which Ideas"
              value={search.show ?? "all"}
              onChange={(show) => setSearch({ idea: search.idea, show: show === "all" ? undefined : show })}
              options={[
                { value: "all", label: "All" },
                { value: "new", label: "Not visited" },
                { value: "visited", label: "Visited" },
              ]}
            />
          </div>
          <OnMapNote shown={listed.length} all={shown.length} onShowAll={showAll} />
          {!shown.length && (
            <p className={stop.empty}>
              {search.show === "visited"
                ? "None yet: an Idea counts as visited once a Trip that had it is over."
                : "You have been to all of them."}
            </p>
          )}
          <SamePlaces ideas={listed} onOpen={open} />
          {groups.map(({ area, ideas }) => (
            // A fold opens by itself once the map is close enough, so it starts again then.
            <IdeaFold key={`${area.key} ${few}`} title={area.name} ideas={ideas} defaultOpen={few}>
              {rows(`Ideas in ${area.name}`, ideas)}
            </IdeaFold>
          ))}
          {alone.length > 0 && (
            <div className={styles.alone}>{rows(groups.length ? "Other Ideas" : "Ideas", alone)}</div>
          )}
          {placeless.length > 0 && (
            <IdeaFold title="Without a place" ideas={placeless}>
              {rows("Ideas without a place", placeless)}
            </IdeaFold>
          )}
        </>
      )}
    </div>
  );

  const markers = useMemo(
    () =>
      shown.flatMap(({ id, name, lat, lng, category, visited }): MapMarker[] =>
        lat === null || lng === null
          ? []
          : [
              {
                id,
                kind: "idea",
                position: { lat, lng },
                label: name,
                icon: ideaCategoryIcons[category],
                when: visited ? "past" : undefined,
              },
            ],
      ),
    [shown],
  );
  const map = (
    <div className={board.mapPane}>
      <MapView
        label="Map of all Ideas"
        markers={[
          ...markers.filter((m) => form?.kind !== "edit" || m.id !== search.idea),
          ...(editing && pin
            ? [{ id: PIN_ID, kind: "idea" as const, icon: "add_location", position: pin, label: "New pin" }]
            : []),
        ]}
        selectedId={search.idea ?? null}
        hoveredId={hovered}
        onMarkerHover={setHovered}
        onMarkerClick={(id) => id !== PIN_ID && open(id)}
        onMapClick={
          picking
            ? (at) => {
                setPicking(false);
                if (editing) setPin(at);
                else openNew("", at);
              }
            : undefined
        }
        onView={setView}
        groupIdeas
        fitKey={`${query.isSuccess} ${fitKey}`}
        fallback="world"
      />
      <div className={board.mapTools}>
        <IconButton
          icon="add_location_alt"
          label="Drop a pin to add an Idea"
          pressed={picking}
          onClick={() => setPicking((p) => !p)}
        />
        {picking && <span className={board.mapHint}>Click the map to drop a pin</span>}
      </div>
    </div>
  );

  if (isPhone)
    return (
      <PhoneShell
        title={<h1>All Ideas</h1>}
        back={{ label: "All Trips", onClick: () => void navigate({ to: "/" }) }}
        status={<SyncStatus />}
        action={
          <IconButton
            icon={mapShown ? "list" : "map"}
            label={mapShown ? "List" : "Map"}
            size={24}
            tooltip={false}
            onClick={() => setMapShown((m) => !m)}
          />
        }
        fullBleed={mapShown}
      >
        {mapShown ? map : list}
        <Sheet bare open={!!detail} onClose={close} title={editing ? title : (picked?.name ?? "")}>
          {detail}
        </Sheet>
      </PhoneShell>
    );
  return (
    <DesktopShell
      head={
        <>
          <Link to="/" className={styles.back}>
            <Icon name="arrow_back" size={20} />
            All Trips
          </Link>
          <h1 className={styles.title}>All Ideas</h1>
        </>
      }
      status={<SyncStatus />}
      menu={<AppMenu />}
      list={list}
      listLabel="All Ideas"
      map={map}
      detail={
        editing ? (
          <Details>
            <PaneHead title={title} onClose={close} />
            <div className={board.detailForm}>{detail}</div>
          </Details>
        ) : (
          (detail ?? undefined)
        )
      }
    />
  );
}

/** For the search field, which is about a Trip's days too. */
const useSearchable = (ideas: readonly SharedIdea[]) =>
  useMemo(() => ideas.map((idea) => ({ ...idea, visits: [] })), [ideas]);
