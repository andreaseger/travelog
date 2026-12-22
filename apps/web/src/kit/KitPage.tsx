import { useState, type ReactNode } from "react";
import {
  Banner,
  Button,
  Dialog,
  EmptyState,
  FilterChip,
  HopRow,
  IconButton,
  LabelTab,
  ListRow,
  Menu,
  Pictogram,
  PlaceName,
  PriorityChip,
  Segmented,
  Select,
  Sheet,
  SortableList,
  StatusChip,
  StopCode,
  SyncPill,
  TextArea,
  TextField,
  VisitRow,
  useToast,
  type BookingStatus,
  type IdeaCategory,
} from "../components/index.ts";
import { useScriptFonts } from "../design/fonts.ts";
import { ideaCategoryIcons, lineColours, mapStyle } from "../design/tokens.ts";
import { useColourMode } from "../lib/useMediaQuery.ts";
import { MapView } from "../map/MapView.tsx";
import { MarkerView } from "../map/MarkerView.tsx";
import { dayLines, dayMarkers, routeLines, routeMarkers, markerStates, visits } from "./fixtures.ts";
import { KitShells } from "./KitShells.tsx";
import styles from "./kit.module.css";

const statuses: BookingStatus[] = ["idea", "planned", "booked", "noBooking", "cancelled", "conflict"];

/** Every component of the Transit kit with its states, both shells and the schematic map. */
export function KitPage() {
  useScriptFonts(["ja", "ko"]);
  return (
    <main className={styles.page}>
      <header className={styles.intro}>
        <LabelTab>Travelog · kit</LabelTab>
        <h1 className={styles.display}>Transit UI kit</h1>
        <p className={styles.lead}>
          Every component and its states, the shells and the map, on fake data from a Korea → Japan trip.
        </p>
        <ThemeSwitch />
      </header>
      <ActionsSection />
      <InputsSection />
      <ChipsSection />
      <RowsSection />
      <ReorderSection />
      <OverlaysSection />
      <FeedbackSection />
      <MapSection />
      <Section id="shells" label="Shells" title="Desktop, tablet and phone">
        <KitShells />
      </Section>
    </main>
  );
}

function Section({
  id,
  label,
  title,
  children,
}: {
  id: string;
  label: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={styles.section}>
      <LabelTab>{label}</LabelTab>
      <h2 id={`${id}-title`} className={styles.title}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Specimen({ name, children, wide }: { name: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`${styles.specimen} ${wide ? styles.wide : ""}`}>
      <h3 className={styles.caption}>{name}</h3>
      <div className={styles.row}>{children}</div>
    </div>
  );
}

function ThemeSwitch() {
  const [theme, setTheme] = useState<"system" | "light" | "dark">(
    () => (document.documentElement.dataset.theme as "light" | "dark" | undefined) ?? "system",
  );
  return (
    <Segmented
      label="Colour mode"
      options={[
        { value: "system", label: "System" },
        { value: "light", label: "Light" },
        { value: "dark", label: "Dark" },
      ]}
      value={theme}
      onChange={(value) => {
        setTheme(value);
        if (value === "system") delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = value;
      }}
    />
  );
}

function ActionsSection() {
  const [saving, setSaving] = useState(false);
  return (
    <Section id="actions" label="Actions" title="Buttons">
      <Specimen name="Primary, secondary, quiet, danger">
        <Button variant="primary" icon="add">
          Add to day
        </Button>
        <Button icon="fullscreen">Show driver</Button>
        <Button variant="quiet">Skip for now</Button>
        <Button variant="danger" icon="delete">
          Remove
        </Button>
      </Specimen>
      <Specimen name="Busy (press it)">
        <Button
          variant="primary"
          busy={saving}
          icon="save"
          onClick={() => {
            setSaving(true);
            setTimeout(() => setSaving(false), 1500);
          }}
        >
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button busy>Saving…</Button>
      </Specimen>
      <Specimen name="Disabled says why" wide>
        <Button icon="sync" disabledReason="Available when online">
          Refresh travel times
        </Button>
        <Button variant="primary" disabled icon="add">
          Add to day
        </Button>
      </Specimen>
      <Specimen name="Sizes: phone primary 48, default 44, icon 44">
        <Button variant="primary" size="large" icon="near_me">
          Navigate
        </Button>
        <Button variant="primary" icon="near_me">
          Navigate
        </Button>
        <IconButton icon="search" label="Search" />
        <IconButton icon="ios_share" label="Share read-only link" />
        <IconButton icon="layers" label="Layers" pressed />
        <IconButton icon="refresh" label="Refresh" disabledReason="offline" />
      </Specimen>
      <Specimen name="Full width: phone sheets and dialogs" wide>
        <Button variant="primary" fullWidth>
          Apply change
        </Button>
      </Specimen>
      <Specimen name="Segmented">
        <ShowSwitch />
      </Specimen>
    </Section>
  );
}

function ShowSwitch() {
  const [view, setView] = useState<"route" | "todos" | "notes">("route");
  return (
    <Segmented
      label="Show"
      options={[
        { value: "route", label: "Route" },
        { value: "todos", label: "To-dos" },
        { value: "notes", label: "Notes" },
      ]}
      value={view}
      onChange={setView}
    />
  );
}

function InputsSection() {
  return (
    <Section id="inputs" label="Inputs" title="Fields, 44 px, label above">
      <div className={styles.grid3}>
        <TextField
          label="Name"
          defaultValue="Sensō-ji"
          hint="Your own name for the place; Google's stays separate."
        />
        <TextField label="Search places" icon="search" placeholder="ramen near Ueno" suffix={<kbd>/</kbd>} />
        <Select label="Category" icon="temple_buddhist" defaultValue="temple">
          {Object.keys(ideaCategoryIcons).map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </Select>
        <TextField label="Arrive" mono defaultValue="10:10" hint="Set a time to make this an Anchor." />
        <TextField label="Price" mono defaultValue="59,800" suffix="KRW" hint="≈ €41" />
        <TextField
          label="Check-out"
          mono
          defaultValue="Day 18 · 10:00"
          error="Check-out is before check-in (Day 19)."
        />
        <TextField
          label="Search needs a connection"
          icon="search"
          disabled
          placeholder="Search needs a connection"
        />
      </div>
      <TextArea
        label="Notes"
        defaultValue="Go before 9 to see the **Kaminarimon** gate without crowds."
        hint="Markdown. Saved offline as part of the Trip."
      />
    </Section>
  );
}

function ChipsSection() {
  const [filters, setFilters] = useState<Record<string, boolean>>({ must: true });
  const toggle = (key: string) => setFilters((f) => ({ ...f, [key]: !f[key] }));
  return (
    <Section id="chips" label="Chips and badges" title="Chips, codes and pictograms">
      <Specimen name="Booking Status · 28 px beside headings">
        {statuses.map((s) => (
          <StatusChip key={s} status={s} />
        ))}
      </Specimen>
      <Specimen name="Booking Status · 22 px in rows and tables">
        {statuses.map((s) => (
          <StatusChip key={s} status={s} size="s" />
        ))}
      </Specimen>
      <Specimen name="Priority">
        <PriorityChip priority="must" />
        <PriorityChip priority="want" />
        <PriorityChip priority="maybe" />
        <PriorityChip priority="must" size="s" />
      </Specimen>
      <Specimen name="Filters · toggle with count" wide>
        <FilterChip label="All" count={42} pressed={!!filters.all} onClick={() => toggle("all")} />
        <FilterChip label="Must do" count={8} pressed={!!filters.must} onClick={() => toggle("must")} />
        <FilterChip
          label="Food"
          icon="restaurant"
          count={12}
          pressed={!!filters.food}
          onClick={() => toggle("food")}
        />
        <FilterChip
          label="Temple"
          icon="temple_buddhist"
          count={5}
          pressed={!!filters.temple}
          onClick={() => toggle("temple")}
        />
        <FilterChip label="Open now" pressed={!!filters.open} onClick={() => toggle("open")} />
      </Specimen>
      <Specimen name="Label tabs · yellow only for Now and Next up">
        <LabelTab>Day plan</LabelTab>
        <LabelTab>Later today</LabelTab>
        <LabelTab variant="now">Now</LabelTab>
        <LabelTab variant="now">Next up</LabelTab>
      </Specimen>
      <Specimen name="Stop codes · twelve line colours" wide>
        {lineColours.map((c, i) => (
          <StopCode key={c.name} stop={i + 1} label={c.name} />
        ))}
        <StopCode stop={13} label="Stop 13 repeats Green" />
        <StopCode stop={4} size="m" label="Tokyo" />
      </Specimen>
      <Specimen name="Pictograms · filled, in the Stop colour" wide>
        {(Object.keys(ideaCategoryIcons) as IdeaCategory[]).map((category, i) => (
          <Pictogram key={category} category={category} stop={(i % 5) + 1} />
        ))}
        <Pictogram category="temple" stop={4} size={56} />
        <Pictogram category="temple" size={56} />
        <Pictogram category="food" muted />
      </Specimen>
      <Specimen name="Sync pill">
        <SyncPill state={{ kind: "synced", at: "08:12" }} />
        <SyncPill state={{ kind: "syncing", count: 3 }} />
        <SyncPill state={{ kind: "offline", waiting: 3 }} />
        <SyncPill state={{ kind: "failed", onRetry: () => {} }} />
      </Specimen>
    </Section>
  );
}

function RowsSection() {
  const [done, setDone] = useState(true);
  const [selected, setSelected] = useState("senso");
  return (
    <Section id="rows" label="Rows" title="Visit rows and Hops">
      <div className={styles.columns}>
        <div className={styles.list}>
          <h3 className={styles.caption}>Default, done, Next up, Anchor, skipped, warning, waiting</h3>
          <VisitRow
            time="09:00"
            stop={4}
            category="stay"
            name="Ryokan"
            meta="Start of day"
            state={done ? "done" : "default"}
            onToggleDone={() => setDone((d) => !d)}
          />
          <HopRow mode="walk" text="12 min walk" />
          <VisitRow
            time="10:10"
            stop={4}
            category="temple"
            name="Sensō-ji"
            local={{ text: "浅草寺", lang: "ja" }}
            meta="Next up · 1 h 15"
            state="nextUp"
            selected={selected === "senso"}
            onSelect={() => setSelected("senso")}
          />
          <HopRow
            mode="metro"
            text="18 min by metro · Ginza line"
            action={<Button variant="quiet">Change</Button>}
          />
          <VisitRow
            time="12:30"
            stop={4}
            category="food"
            name="Lunch reservation"
            meta="Anchor · fixed time"
            anchor
            selected={selected === "lunch"}
            onSelect={() => setSelected("lunch")}
          />
          <HopRow mode="taxi" text="9 min by taxi · ¥1,400" estimate />
          <VisitRow time="13:40" stop={4} category="shopping" name="Kappabashi" state="skipped" />
          <VisitRow
            time="16:50"
            stop={4}
            category="museum"
            name="National Museum"
            warning="Arrives 10 min before it closes"
          />
          <VisitRow time="11:35" stop={4} category="shopping" name="Kappabashi" meta="Moved up" waiting />
        </div>
        <div className={styles.list}>
          <h3 className={styles.caption}>Leg, To-do and Inbox rows · chips line up on the right</h3>
          <ListRow
            leading={<StopCode stop={3} />}
            title={<PlaceName name="Osaka → Tokyo" />}
            meta={<span className={styles.mono}>Shinkansen · 09:10 → 11:40 · ¥14,720</span>}
            trailing={<StatusChip status="booked" size="s" />}
          />
          <ListRow
            leading={<StopCode stop={4} />}
            title={<PlaceName name="Tokyo" local={{ text: "東京", lang: "ja" }} />}
            meta="Days 19–25 · 6 nights"
            trailing={<StatusChip status="conflict" size="s" />}
          />
          <ListRow
            leading={<StopCode stop={5} />}
            title={<PlaceName name="Kyoto" local={{ text: "京都", lang: "ja" }} />}
            meta="Days 25–29 · 4 nights"
            trailing={<StatusChip status="planned" size="s" />}
          />
          <ListRow
            leading={<StopCode stop={2} />}
            title="Book the Busan → Osaka ferry"
            meta="Leg · due in 12 days · added automatically"
            trailing={<StatusChip status="idea" size="s" />}
          />
          <ListRow
            leading={<StopCode stop={1} />}
            title="maps.app.goo.gl/… · Onomichi ramen"
            meta="Shared from the phone · hint: Onomichi"
            trailing={<Button>Make Idea</Button>}
          />
        </div>
      </div>
    </Section>
  );
}

function ReorderSection() {
  const toast = useToast();
  const [order, setOrder] = useState(visits.map((v) => v.id));
  const byId = new Map(visits.map((v) => [v.id, v]));
  return (
    <Section id="reorder" label="Drag to reorder" title="Reorder a day">
      <p className={styles.note}>
        Drag a row by its handle (long-press on touch). The old slot stays as a dashed gap and a blue line
        shows where it lands. Keyboard: focus a handle, Space lifts, arrows move, Space drops, Esc cancels.
      </p>
      <div className={styles.list} data-testid="reorder-list">
        <SortableList
          label="Day Plan, Tue 21 Apr"
          items={order.map((id) => byId.get(id)!)}
          getId={(v) => v.id}
          getLabel={(v) => v.name}
          onReorder={(ids, movedId) => {
            const before = order;
            setOrder(ids);
            toast.undoable(`${byId.get(movedId)?.name} moved to position ${ids.indexOf(movedId) + 1}`, () =>
              setOrder(before),
            );
          }}
          renderItem={(v, { handle }) => (
            <VisitRow
              time={v.time}
              stop={4}
              category={v.category}
              name={v.name}
              local={v.local}
              meta={v.meta}
              anchor={v.anchor}
              handle={handle}
            />
          )}
        />
      </div>
    </Section>
  );
}

function OverlaysSection() {
  const toast = useToast();
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [choice, setChoice] = useState("shift");
  return (
    <Section id="overlays" label="Overlays" title="Dialog, menu, sheet, toast">
      <Specimen name="Open one" wide>
        <Button onClick={() => setDialog(true)}>Change nights…</Button>
        <Menu
          label="Actions for Kappabashi"
          items={[
            {
              id: "move",
              label: "Move to another day…",
              icon: "event_repeat",
              shortcut: "M",
              onSelect: () => toast.show({ message: "Move to another day" }),
            },
            { id: "up", label: "Move up", icon: "arrow_upward", onSelect: () => {} },
            { id: "down", label: "Move down", icon: "arrow_downward", onSelect: () => {} },
            { id: "skip", label: "Skip today", icon: "block", shortcut: "S", onSelect: () => {} },
            {
              id: "maps",
              label: "Open in Google Maps",
              icon: "open_in_new",
              shortcut: "G",
              onSelect: () => {},
            },
            {
              id: "remove",
              label: "Remove from day",
              icon: "delete",
              danger: true,
              separated: true,
              onSelect: () => toast.undoable("Kappabashi removed from Day 21", () => {}),
            },
          ]}
        />
        <Button onClick={() => setSheet(true)}>Open details sheet</Button>
        <Button
          onClick={() =>
            toast.undoable("Kappabashi moved to Thu 23", () =>
              toast.show({ message: "Move undone", icon: "undo" }),
            )
          }
        >
          Show a toast
        </Button>
        <Button
          onClick={() =>
            toast.show({
              message: "Couldn't refresh travel times",
              icon: "error",
              action: { label: "Retry", onAction: () => {} },
            })
          }
        >
          Toast with Retry
        </Button>
      </Specimen>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        label="Change nights"
        title="Osaka 4 → 3 nights. What happens to the rest?"
        actions={
          <>
            <Button onClick={() => setDialog(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => setDialog(false)}>
              Apply change
            </Button>
          </>
        }
      >
        <fieldset className={styles.choices}>
          <legend className={styles.srOnly}>What happens to the later Stops</legend>
          <label className={styles.choice}>
            <input
              type="radio"
              name="nights"
              checked={choice === "shift"}
              onChange={() => setChoice("shift")}
            />
            <b>Shift later Stops one day earlier</b>
            <span className={styles.muted}>Moves 8 Stops. 3 booked items need changing.</span>
          </label>
          <label className={styles.choice}>
            <input type="radio" name="nights" checked={choice === "add"} onChange={() => setChoice("add")} />
            <b>Add the night to Tokyo</b>
            <span className={styles.muted}>Tokyo becomes 7 nights. The Stay is booked for 6.</span>
          </label>
        </fieldset>
      </Dialog>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Sensō-ji">
        <div className={styles.detail}>
          <Pictogram category="temple" stop={4} size={56} />
          <p>
            <PlaceName name="Sensō-ji" local={{ text: "浅草寺", lang: "ja" }} /> · Asakusa
          </p>
          <div className={styles.row}>
            <PriorityChip priority="must" />
            <StatusChip status="planned" />
          </div>
          <p className={styles.muted}>Go before 9 to see the Kaminarimon gate without crowds.</p>
          <Button variant="primary" icon="open_in_new" fullWidth>
            Open in Google Maps
          </Button>
        </div>
      </Sheet>
    </Section>
  );
}

function FeedbackSection() {
  return (
    <Section id="feedback" label="Feedback" title="Banners and empty states">
      <div className={styles.stack}>
        <Banner tone="neutral">Offline · 3 changes waiting · last synced 08:12</Banner>
        <Banner tone="info">Syncing 3 changes…</Banner>
        <Banner tone="conflict" action={<Button variant="danger">Review</Button>}>
          2 Conflicts on this route
        </Banner>
      </div>
      <div className={styles.columns}>
        <EmptyState
          icon="lightbulb"
          title="No Ideas in Kyoto yet"
          actions={
            <>
              <Button variant="primary" icon="search">
                Search places
              </Button>
              <Button icon="link">Paste a link</Button>
            </>
          }
        >
          Search Google places, paste a link, or drop a pin on the map. Ideas from the Inbox show up here too.
        </EmptyState>
        <EmptyState
          icon="inbox"
          title="Inbox is empty"
          actions={<Button variant="quiet">How sharing works</Button>}
        >
          Share a link or text to Travelog from any app on your phone and it lands here.
        </EmptyState>
      </div>
    </Section>
  );
}

function MapSection() {
  const mode = useColourMode();
  const [selected, setSelected] = useState<string | null>("kappabashi");
  const [hovered, setHovered] = useState<string | null>(null);
  const [leg, setLeg] = useState<string | null>("leg-3");
  return (
    <Section id="map" label="Map" title="Schematic map, with its list">
      <div className={styles.mapPair}>
        <ul className={styles.mapList} aria-label="Day 21 Visits">
          {visits.map((v, i) => (
            <li key={v.id}>
              <VisitRow
                time={v.time}
                stop={4}
                category={v.category}
                name={`${i + 1}. ${v.name}`}
                meta={v.meta}
                state={v.id === "senso" ? "nextUp" : "default"}
                selected={selected === v.id || hovered === v.id}
                onSelect={() => setSelected(v.id)}
              />
            </li>
          ))}
        </ul>
        <div className={styles.mapBox}>
          <MapView
            renderer="schematic"
            label="Map of Day 21 in Tokyo"
            markers={dayMarkers()}
            lines={dayLines()}
            selectedId={selected}
            hoveredId={hovered}
            onMarkerClick={setSelected}
            onMarkerHover={setHovered}
          />
        </div>
      </div>
      <div className={styles.mapPair}>
        <ul className={styles.mapList} aria-label="Legs">
          {routeLines.map((l) => (
            <li key={l.id}>
              <ListRow
                title={l.kind === "leg" ? (l.label ?? l.id) : l.id}
                meta={l.kind === "leg" ? `${l.status}${l.flight ? " · flight" : ""}` : undefined}
                selected={leg === l.id}
                onSelect={() => setLeg(l.id)}
                trailing={l.kind === "leg" && <StatusChip status={l.status} size="s" />}
              />
            </li>
          ))}
        </ul>
        <div className={styles.mapBox}>
          <MapView
            renderer="schematic"
            label="Route map"
            markers={routeMarkers}
            lines={routeLines}
            selectedId={leg}
          />
        </div>
      </div>
      <h3 className={styles.caption}>Marker states</h3>
      <div className={styles.markerStates}>
        {markerStates.map((m) => (
          <div key={m.id} className={styles.markerCell}>
            <div className={styles.markerSwatch} style={{ background: mapStyle[mode].ground }}>
              <MarkerView marker={m} selected={m.id === "m-selected"} style={{ left: "35%", top: "50%" }} />
            </div>
            <span className={styles.caption}>{m.label}</span>
          </div>
        ))}
      </div>
    </Section>
  );
}
