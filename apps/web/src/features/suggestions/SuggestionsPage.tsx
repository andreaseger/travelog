import { ideaFinder, positionOf } from "@travelog/domain/rules";
import type { SuggestionKind } from "@travelog/domain/rules";
import { useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Button,
  CategoryIcon,
  DetailActions,
  DetailHead,
  Details,
  EmptyState,
  Facts,
  FilterChip,
  IconButton,
  LinkButton,
  ListRow,
  Loading,
  PlaceName,
  SectionTitle,
  Separated,
  separated,
  Sheet,
  TextField,
  useReturnFocus,
  useToast,
} from "../../components/index.ts";
import { useIdeas, useTakeBackIdea, type Idea } from "../../data/board.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { useIdeaFromPlace } from "../../data/places.ts";
import { useSuggestions, type Suggestion, type Suggestions } from "../../data/suggestions.ts";
import type { Overview } from "../../data/trip.ts";
import { ideaCategoryIcons } from "../../design/tokens.ts";
import { useMapLinks } from "../../lib/mapApp.ts";
import { useEscape } from "../../lib/useEscape.ts";
import { useIsPhone } from "../../lib/useMediaQuery.ts";
import { MapView, type MapMarker } from "../../map/index.ts";
import { bareLink } from "../board/IdeaDetail.tsx";
import { IdeaFold } from "../board/IdeaFold.tsx";
import { categoryLabels } from "../board/logic.ts";
import { suggestionLocalName } from "../localName.ts";
import { kmText } from "../nearness.ts";
import { mapFallback } from "../route/RouteMap.tsx";
import { plural } from "../route/format.ts";
import { destinationLink, ideaLink } from "../stop/links.ts";
import { TripFrame } from "../TripFrame.tsx";
import { GuideCredit } from "./GuideCredit.tsx";
import { groupSuggestions, kindCounts, kindLabels, searchSuggestions } from "./logic.ts";
import board from "../board/Board.module.css";
import stopStyles from "../stop/Stop.module.css";
import styles from "./Suggestions.module.css";

type Destination = Overview["destinations"][number];

/** Rows shown at first of what a search finds. */
const FIRST_FOUND = 50;

/**
 * Suggested Ideas for a Destination: what Wikivoyage lists there, one kind at a time and by district or
 * heading, each added with one click. A map shows the same, and the details have the whole text.
 */
export function SuggestionsPage({
  tripId,
  overview,
  destination,
  page,
}: {
  tripId: string;
  overview: Overview;
  destination: Destination;
  /** A Wikivoyage page picked by hand. */
  page?: string;
}) {
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const online = useIsOnline();
  const toast = useToast();
  const query = useSuggestions(tripId, destination.id, page);
  const ideas = useIdeas(tripId);
  // Worked out here from the Ideas as they are now: one may have been added another way since.
  const ideaOf = useMemo(() => ideaFinder(ideas.data ?? [], destination), [ideas.data, destination]);
  const fromPlace = useIdeaFromPlace(tripId);
  const takeBack = useTakeBackIdea(tripId);

  const [picked, setPicked] = useState<SuggestionKind | null>(null);
  const [typed, setTyped] = useState("");
  const search = useDeferredValue(typed.trim());
  const [selectedRef, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [mapShown, setMapShown] = useState(false);
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set());

  const lastToast = useRef<number | null>(null);

  const found = query.data;
  const all = found?.suggestions ?? [];
  const kinds = kindCounts(all);
  const kind = kinds.some((k) => k.kind === picked) ? picked : (kinds[0]?.kind ?? null);
  const shown = search ? searchSuggestions(all, search) : all.filter((s) => s.kind === kind);
  const selected = all.find((s) => s.ref === selectedRef) ?? null;

  const localOf = (s: Suggestion) => suggestionLocalName(overview, s.localName, found?.lang ?? null);
  const close = () => setSelected(null);
  const goPage = (to: string | undefined) => {
    close();
    setTyped("");
    void navigate({
      to: "/trips/$tripId/suggestions/$destinationId",
      params: { tripId, destinationId: destination.id },
      search: { page: to },
    });
  };

  const add = async (s: Suggestion) => {
    if (adding.has(s.ref) || ideaOf(s)) return;
    setAdding((now) => new Set(now).add(s.ref));
    try {
      // Only one without a spot of its own needs to be told where it belongs.
      const from = s.lat === null ? { destinationId: destination.id } : {};
      const idea = await fromPlace.mutateAsync({ id: crypto.randomUUID(), ref: s.ref, ...from });
      // One at a time: going down the list, they would pile up over it.
      if (lastToast.current !== null) toast.dismiss(lastToast.current);
      lastToast.current = toast.undoable(`${s.name} added to the Ideas`, () =>
        takeBack.mutate(idea.id, {
          onError: () => toast.show({ message: `${s.name} wasn't removed. Try again.` }),
        }),
      );
    } catch (error) {
      toast.show({
        message: `${s.name} wasn't added: ${error instanceof Error ? error.message : "try again"}`,
      });
    } finally {
      setAdding((now) => new Set([...now].filter((ref) => ref !== s.ref)));
    }
  };

  const rows = (label: string, list: readonly Suggestion[]) => (
    <Rows
      label={label}
      list={list}
      ideaOf={ideaOf}
      adding={adding}
      localOf={localOf}
      kindShown={!!search}
      selectedRef={selectedRef}
      hoveredRef={hovered}
      onSelect={(ref) => setSelected((now) => (now === ref ? null : ref))}
      onHover={setHovered}
      onAdd={(s) => void add(s)}
    />
  );

  const title = `Suggested Ideas for ${destination.name}`;
  const backLink = destinationLink(tripId, overview, destination.id);
  const back = () => void navigate(backLink);
  const list = (
    <div className={stopStyles.pane}>
      <header className={stopStyles.head}>
        {!isPhone && (
          <>
            <div className={styles.back}>
              <Button variant="text" icon="arrow_back" onClick={back}>
                {destination.name}
              </Button>
            </div>
            <h1 className={stopStyles.title}>{title}</h1>
          </>
        )}
        {found?.page && (
          <p className={stopStyles.headMeta}>
            {plural(all.length, "place")} from the page {found.page.title} on{" "}
            <GuideCredit url={found.page.url} />
          </p>
        )}
        {page && (
          <div className={styles.back}>
            <Button variant="text" onClick={() => goPage(undefined)}>
              Another page
            </Button>
          </div>
        )}
        {all.length > 0 && (
          <div className={stopStyles.search}>
            <TextField
              label="Search the suggestions"
              icon="search"
              type="search"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
        )}
      </header>
      {!found ? (
        <Waiting query={query} online={online} />
      ) : !ideas.data ? (
        // Without them everything would look new.
        ideas.isError ? (
          <EmptyState
            title="The Trip's Ideas didn't load"
            actions={
              <Button icon="refresh" busy={ideas.isFetching} onClick={() => void ideas.refetch()}>
                Try again
              </Button>
            }
          >
            {ideas.error.message}
          </EmptyState>
        ) : (
          <Loading label="Loading the Trip's Ideas…" rows={8} />
        )
      ) : !found.page ? (
        <OtherPages name={destination.name} asked={page} others={found.others} onPick={goPage} />
      ) : !all.length ? (
        <EmptyState title="Nothing to suggest">
          The page {found.page.title} on Wikivoyage lists no places to see, eat or sleep.
        </EmptyState>
      ) : (
        <section className={stopStyles.section} aria-label="Suggestions">
          {search ? (
            <Found key={search} typed={search} list={shown} rows={rows} />
          ) : (
            <>
              <fieldset className={styles.kinds} aria-label="Kind">
                {kinds.map((k) => (
                  <FilterChip
                    key={k.kind}
                    label={kindLabels[k.kind]}
                    count={k.count}
                    pressed={k.kind === kind}
                    onClick={() => setPicked(k.kind)}
                  />
                ))}
              </fieldset>
              {groupSuggestions(shown, found.page.title).map((group, i) =>
                group.district ? (
                  <IdeaFold
                    key={`${kind} ${group.title}`}
                    title={group.title!}
                    ideas={group.list}
                    defaultOpen={i === 0}
                  >
                    {rows(`${kindLabels[kind!]} in ${group.title}`, group.list)}
                  </IdeaFold>
                ) : (
                  <div key={`${kind} ${group.title}`}>
                    {group.title && (
                      <div className={styles.heading}>
                        <SectionTitle as="h2" count={group.list.length}>
                          {group.title}
                        </SectionTitle>
                      </div>
                    )}
                    {rows(separated([kindLabels[kind!], group.title]), group.list)}
                  </div>
                ),
              )}
            </>
          )}
        </section>
      )}
    </div>
  );

  const detail = selected && (
    <SuggestionDetail
      key={selected.ref}
      tripId={tripId}
      overview={overview}
      suggestion={selected}
      from={destination.name}
      local={localOf(selected)}
      idea={ideaOf(selected)}
      adding={adding.has(selected.ref)}
      onAdd={() => void add(selected)}
      onClose={close}
    />
  );
  useEscape(detail ? close : null);

  const onMap = selected && !shown.includes(selected) ? [...shown, selected] : shown;
  const markers = onMap.flatMap((s): MapMarker[] =>
    s.lat === null || s.lng === null
      ? []
      : [
          {
            id: s.ref,
            // One that is an Idea stands out from what is only suggested.
            kind: ideaOf(s) ? "idea" : s === selected ? "preview" : "ideaDot",
            icon: ideaCategoryIcons[s.category],
            position: { lat: s.lat, lng: s.lng },
            label: s.name,
            local: localOf(s),
          },
        ],
  );
  const map = (
    <div className={board.mapPane}>
      <MapView
        label={`Map of the suggestions for ${destination.name}`}
        markers={markers}
        fitKey={`${page ?? ""} ${search || kind} ${markers.length > 0}`}
        fallback={positionOf(destination) ?? mapFallback(overview, destination.id)}
        selectedId={selectedRef}
        hoveredId={hovered}
        onMarkerClick={setSelected}
        onMarkerHover={setHovered}
      />
    </div>
  );

  return (
    <TripFrame
      tripId={tripId}
      listLabel={title}
      list={list}
      map={map}
      detail={detail ?? undefined}
      phone={{
        tab: "route",
        title: <h1>{title}</h1>,
        back: { label: `Back to ${destination.name}`, onClick: back },
        action: all.length > 0 && (
          <IconButton
            icon={mapShown ? "list" : "map"}
            label={mapShown ? "List" : "Map"}
            size={24}
            tooltip={false}
            onClick={() => setMapShown((m) => !m)}
          />
        ),
        fullBleed: mapShown,
        content: (
          <>
            {mapShown ? map : list}
            <Sheet open={!!selected} onClose={close} title={selected?.name ?? ""} bare>
              {detail}
            </Sheet>
          </>
        ),
      }}
    />
  );
}

/** Asking, or why there is nothing to show. */
function Waiting({ query, online }: { query: ReturnType<typeof useSuggestions>; online: boolean }) {
  if (!online)
    return (
      <EmptyState title="You're offline">Suggestions come from Wikivoyage and need a connection.</EmptyState>
    );
  if (query.isError)
    return (
      <EmptyState
        title="The suggestions didn't load"
        actions={
          <Button icon="refresh" busy={query.isFetching} onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      >
        {query.error.message}
      </EmptyState>
    );
  return (
    <>
      {query.failureCount > 0 && (
        <p className={stopStyles.empty}>
          Still reading Wikivoyage. A big city can take a minute the first time.
        </p>
      )}
      <Loading label={query.failureCount > 0 ? "Still reading Wikivoyage…" : "Asking Wikivoyage…"} rows={8} />
    </>
  );
}

/** No page is clearly about this Destination: which other one to take. */
function OtherPages({
  name,
  asked,
  others,
  onPick,
}: {
  name: string;
  asked: string | undefined;
  others: Suggestions["others"];
  onPick: (title: string) => void;
}) {
  return (
    <>
      <EmptyState title={`Wikivoyage has no page for ${asked ?? name}`}>
        {others.length
          ? "One of these may have what you are looking for."
          : "Search for a place on the Stop, or add your own Ideas there."}
      </EmptyState>
      {others.length > 0 && (
        <ul className={styles.others} aria-label="Pages on Wikivoyage">
          {others.map((other) => (
            <li key={other.title}>
              <Button variant="text" icon="chevron_right" onClick={() => onPick(other.title)}>
                {separated([other.title, other.km !== null && `${kmText(other.km)} away`])}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Found({
  typed,
  list,
  rows,
}: {
  typed: string;
  list: readonly Suggestion[];
  rows: (label: string, list: readonly Suggestion[]) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  return (
    <>
      <div className={stopStyles.sectionHead}>
        <SectionTitle as="h2" count={list.length}>
          Found
        </SectionTitle>
      </div>
      {list.length ? (
        rows("Found", all ? list : list.slice(0, FIRST_FOUND))
      ) : (
        <p className={stopStyles.empty}>No suggestion has “{typed}” in it.</p>
      )}
      {!all && list.length > FIRST_FOUND && (
        <div className={board.showAll}>
          <Button variant="text" onClick={() => setAll(true)}>
            Show all {list.length}
          </Button>
        </div>
      )}
    </>
  );
}

function Rows({
  label,
  list,
  ideaOf,
  adding,
  localOf,
  kindShown,
  selectedRef,
  hoveredRef,
  onSelect,
  onHover,
  onAdd,
}: {
  label: string;
  list: readonly Suggestion[];
  ideaOf: (s: Suggestion) => Idea | undefined;
  adding: ReadonlySet<string>;
  localOf: (s: Suggestion) => ReturnType<typeof suggestionLocalName>;
  /** Kinds are mixed, so each row says its own. */
  kindShown: boolean;
  selectedRef: string | null;
  hoveredRef: string | null;
  onSelect: (ref: string) => void;
  onHover: (ref: string | null) => void;
  onAdd: (s: Suggestion) => void;
}) {
  return (
    <ul className={board.rows} aria-label={label}>
      {list.map((s) => (
        <li key={s.ref} onPointerEnter={() => onHover(s.ref)} onPointerLeave={() => onHover(null)}>
          <ListRow
            className={hoveredRef === s.ref ? board.hovered : undefined}
            media={<CategoryIcon category={s.category} label={categoryLabels[s.category]} />}
            title={<PlaceName name={s.name} local={localOf(s)} />}
            meta={
              <span className={styles.about}>
                <Separated
                  parts={[
                    kindShown && kindLabels[s.kind],
                    kindShown && s.district,
                    s.lat === null && "Not on the map",
                    s.description ?? s.hours ?? s.address,
                  ]}
                />
              </span>
            }
            selected={selectedRef === s.ref}
            onSelect={() => onSelect(s.ref)}
            trailing={
              // One button either way, so that adding leaves the focus where it is.
              <IconButton
                icon={ideaOf(s) ? "check" : "add"}
                size={22}
                label={ideaOf(s) ? `${s.name} is an Idea` : `Add ${s.name} to the Ideas`}
                className={ideaOf(s) ? styles.added : undefined}
                busy={adding.has(s.ref)}
                onClick={() => (ideaOf(s) ? onSelect(s.ref) : onAdd(s))}
              />
            }
          />
        </li>
      ))}
    </ul>
  );
}

/** All that the guide says about one place. */
function SuggestionDetail({
  tripId,
  overview,
  suggestion: s,
  from,
  local,
  idea,
  adding,
  onAdd,
  onClose,
}: {
  tripId: string;
  overview: Overview;
  suggestion: Suggestion;
  from: string;
  local: ReturnType<typeof suggestionLocalName>;
  idea: Idea | undefined;
  adding: boolean;
  onAdd: () => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const maps = useMapLinks();
  useReturnFocus(s.ref);
  return (
    <Details>
      <DetailHead
        kind={separated([kindLabels[s.kind], categoryLabels[s.category]])}
        title={s.name}
        local={local}
        onClose={onClose}
      />
      <Facts
        facts={[
          s.description && { label: "About", value: s.description },
          s.hours && { label: "Opening hours", value: s.hours },
          s.price && { label: "Price", value: s.price },
          {
            label: "Place",
            value: (
              <>
                <p>
                  {s.lat === null
                    ? "Wikivoyage doesn't say where it is, so it won't be on the map"
                    : separated([s.district, s.km !== null && `${kmText(s.km)} from the middle of ${from}`])}
                </p>
                {s.address && <p>{s.address}</p>}
                {s.directions && <p className={board.quiet}>{s.directions}</p>}
              </>
            ),
          },
          s.phone && { label: "Phone", value: s.phone },
          s.website && {
            label: "Link",
            value: (
              <a href={s.website} target="_blank" rel="noreferrer">
                {bareLink(s.website)}
              </a>
            ),
          },
          { label: "Source", value: <GuideCredit url={s.url} /> },
        ]}
      />
      <DetailActions>
        {idea ? (
          <Button icon="check" onClick={() => void navigate(ideaLink(tripId, overview, idea))}>
            Open the Idea
          </Button>
        ) : (
          <Button variant="primary" icon="add" busy={adding} onClick={onAdd}>
            Add to the Ideas
          </Button>
        )}
        {s.lat !== null && (
          <LinkButton variant="text" icon="open_in_new" {...maps.place({ ...s, placeRef: s.ref })}>
            {maps.name}
          </LinkButton>
        )}
      </DetailActions>
    </Details>
  );
}
