import { useState, type ReactNode } from "react";
import {
  Banner,
  Button,
  CategoryIcon,
  CopyButton,
  Dialog,
  EmptyState,
  FilterChip,
  HopRow,
  IconButton,
  Icon,
  Kicker,
  ListRow,
  Loading,
  MarkShape,
  Menu,
  PlaceName,
  PriorityText,
  SectionTitle,
  Segmented,
  Select,
  Separated,
  Sheet,
  SortableList,
  StatusMark,
  StopNumber,
  SyncMark,
  Tabs,
  TextArea,
  TextField,
  TimeField,
  DoneBox,
  Logo,
  VisitRow,
  statusText,
  useToast,
  type BookingStatus,
  type IdeaCategory,
} from "../components/index.ts";
import { useScriptFonts } from "../design/fonts.ts";
import { colour, ideaCategoryIcons } from "../design/tokens.ts";
import { categoryLabels } from "../features/board/logic.ts";
import { MapLayers } from "../map/MapLayers.tsx";
import { MapView } from "../map/MapView.tsx";
import { MarkerView } from "../map/MarkerView.tsx";
import { dayLines, dayMarkers, routeLines, routeMarkers, markerStates, visits } from "./fixtures.ts";
import { KitShells } from "./KitShells.tsx";
import styles from "./kit.module.css";

const statuses: BookingStatus[] = ["booked", "planned", "idea", "noBooking", "cancelled"];

/** Every component of the Quiet kit with its states, both shells and the maps, on fake data. */
export function KitPage() {
  useScriptFonts(["ja", "ko", "zh-Hans"]);
  return (
    <main className={styles.page}>
      <header className={styles.intro}>
        <h1>Quiet UI kit</h1>
        <p className={styles.lead}>
          More ink means more certain. Colour appears for two things only: now, and a problem. Everything here
          is on fake data from a Korea → Japan trip.
        </p>
        <LookSwitches />
      </header>
      <FoundationSections />
      <ControlSections />
      <OverlaySections />
      <StateSections />
      <MapSections />
      <Section id="shells" title="Shells" note="Desktop, tablet and phone" wide>
        <KitShells />
      </Section>
    </main>
  );
}

/** A name and a sentence in the first column, the specimens in the second. */
function Section({
  id,
  title,
  note,
  wide,
  children,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  /** The specimens go below and take the full width. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`${styles.section} ${wide ? styles.wide : ""}`}
    >
      <div className={styles.head}>
        <h2 id={`${id}-title`} className={styles.title}>
          {title}
        </h2>
        {note && <p className={styles.small}>{note}</p>}
      </div>
      <div className={styles.body}>{children}</div>
    </section>
  );
}

function Specimen({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className={styles.specimen}>
      <h3 className={styles.caption}>{name}</h3>
      <div className={styles.row}>{children}</div>
    </div>
  );
}

/** Only on this page and only until it is reloaded; the setting itself is in Settings › Appearance. */
function LookSwitches() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "system");
  const [stops, setStops] = useState(() => document.documentElement.dataset.stops ?? "monochrome");
  const set = (name: "theme" | "stops", value: string, unset: string) => {
    if (value === unset) delete document.documentElement.dataset[name];
    else document.documentElement.dataset[name] = value;
  };
  return (
    <div className={styles.row}>
      <Segmented
        label="Theme"
        options={[
          { value: "system", label: "System" },
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
        value={theme}
        onChange={(value) => {
          setTheme(value);
          set("theme", value, "system");
        }}
      />
      <Segmented
        label="Stops"
        options={[
          { value: "monochrome", label: "Monochrome" },
          { value: "coloured", label: "Coloured" },
        ]}
        value={stops}
        onChange={(value) => {
          setStops(value);
          set("stops", value, "monochrome");
        }}
      />
    </div>
  );
}

const roles = {
  ground: "The page",
  panel: "Fields, secondary buttons, what is selected",
  ink: "Text, the primary button, anything arranged",
  muted: "Second-line text, things that are done",
  line: "Hairlines between rows and panes",
  rule: "The line under a field, what floats",
  past: "Nights, markers and lines behind you",
  free: "Nights without a Stay, free days",
  now: "Today, Next up. Nothing else",
  problem: "Conflicts, errors, deleting",
} satisfies Partial<Record<keyof typeof colour.light, string>>;

function FoundationSections() {
  return (
    <>
      <Section id="colour" title="Colour">
        <ul className={styles.swatches}>
          {Object.entries(roles).map(([name, job]) => (
            <li key={name}>
              <span className={styles.swatch} style={{ background: `var(--${name})` }} />
              <b>{name}</b>
              <span className={styles.small}>{job}</span>
            </li>
          ))}
          {[1, 2, 3, 4].map((n) => (
            <li key={n}>
              <span className={styles.swatch} style={{ background: `var(--stop-${n})` }} />
              <b>stop {n}</b>
              <span className={styles.small}>
                Coloured Stops {n}, {n + 4}, {n + 8} …
              </span>
            </li>
          ))}
        </ul>
      </Section>
      <Section id="type" title="Type" note="Inter, with Noto Sans for local script">
        <p className={styles.time}>10:57</p>
        <h1>
          <PlaceName name="Fushimi Inari" local={{ text: "伏見稲荷大社", lang: "ja" }} />
        </h1>
        <SectionTitle small={false} as="h3">
          <PlaceName name="Haeundae Beach" local={{ text: "해운대해수욕장", lang: "ko" }} />
        </SectionTitle>
        <p className={styles.plain}>
          The Bund <span lang="zh-Hans">外滩</span> is lit until 22:00
        </p>
        <p className={styles.small}>2 h 35 · Car 12, seat 8E · ₩59,800 · ≈ €41</p>
      </Section>
      <Section
        id="status"
        title="Booking Status"
        note="In a list the mark stands alone, with a tooltip. Pages about one thing say the word."
      >
        <Specimen name="Alone, in a list">
          <StatusMark status="booked" tip="Booked · DEMO-OSA-3307" />
          <StatusMark status="planned" tip="Planned, not booked yet" />
          <StatusMark status="idea" />
          <StatusMark status="noBooking" />
          <StatusMark status="cancelled" />
          <StatusMark status="conflict" tip="Booked from 25 Apr, one night too early" />
          <StatusMark status="booked" past tip="Booked, behind you" />
        </Specimen>
        <Specimen name="With its word">
          {statuses.map((s) => (
            <StatusMark key={s} status={s} word />
          ))}
          <StatusMark status="conflict" word />
        </Specimen>
      </Section>
      <Section id="icons" title="Icons" note="Material Symbols Sharp, weight 300, never on a tile">
        <div className={styles.row}>
          {(Object.keys(ideaCategoryIcons) as IdeaCategory[]).map((category) => (
            <CategoryIcon key={category} category={category} />
          ))}
        </div>
        <div className={styles.row}>
          <span>
            <PriorityText priority="must" /> · <PriorityText priority="want" /> ·{" "}
            <PriorityText priority="maybe" />
          </span>
          <span>
            <StopNumber stop={3} label="Osaka" /> <b>Osaka</b>
          </span>
          <Kicker now>Next up</Kicker>
          <Kicker>Leg · Sun 19 Apr</Kicker>
        </div>
        <Specimen name="Logo, one colour in the app">
          <Logo size={30} label="Travelog" />
          <Logo size={56} label="Travelog, large" />
        </Specimen>
      </Section>
    </>
  );
}

function ControlSections() {
  const [saving, setSaving] = useState(false);
  return (
    <>
      <Section id="actions" title="Buttons" note="One black button per screen at most">
        <Specimen name="Primary, secondary, text">
          <Button variant="primary">Save Stay</Button>
          <Button>Invite</Button>
          <Button variant="text">Try again</Button>
        </Specimen>
        <Specimen name="Busy (press it)">
          <Button
            variant="primary"
            busy={saving}
            onClick={() => {
              setSaving(true);
              setTimeout(() => setSaving(false), 1500);
            }}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button busy>Inviting…</Button>
        </Specimen>
        <Specimen name="Disabled says why">
          <Button disabledReason="Available when online">Refresh travel times</Button>
          <Button variant="primary" disabled>
            Save Stay
          </Button>
          <Button variant="text" disabled>
            Try again
          </Button>
        </Specimen>
        <Specimen name="Icons, always with a tooltip">
          <IconButton icon="add" label="Add an Idea" size={22} />
          <IconButton icon="edit" label="Edit" />
          <IconButton icon="delete" label="Delete" />
          <IconButton icon="tune" label="More filters" pressed />
          <IconButton icon="refresh" label="Refresh" disabledReason="offline" />
          <IconButton icon="refresh" label="Refresh" busy />
        </Specimen>
        <Specimen name="Copy a value, with a toast">
          <strong>DEMO-OSA-3307</strong>
          <CopyButton what="booking reference" value="DEMO-OSA-3307" />
        </Specimen>
        <Specimen name="Phone: 48 px, icons 44">
          <Button variant="primary" size="large">
            Navigate
          </Button>
          <Button size="large">Show driver</Button>
        </Specimen>
        <Specimen name="Only in the step that confirms deleting">
          <Button>Cancel</Button>
          <Button variant="danger">Revoke</Button>
        </Specimen>
      </Section>
      <FieldSection />
      <ChoiceSection />
    </>
  );
}

function FieldSection() {
  return (
    <Section id="inputs" title="Fields" note="Panel and a rule. The ring only shows where you type.">
      <div className={styles.grid3}>
        <TextField label="Booking reference" placeholder="Add it once it’s booked" />
        <TextField label="Name" defaultValue="Namba Lantern Inn" hint="Your own name for the place" />
        <TextField label="Search places" icon="search" placeholder="ramen near Namba" />
        <Select label="Category" icon="temple_buddhist" defaultValue="temple">
          {Object.keys(ideaCategoryIcons).map((key) => (
            <option key={key} value={key}>
              {categoryLabels[key as IdeaCategory]}
            </option>
          ))}
        </Select>
        <TextField label="Price" defaultValue="12,000" suffix="JPY" hint="≈ €74" />
        <TimeField label="Arrive" value="14:15" hint="9, 930 and 09:30 all work" />
        <TextField label="Seat" defaultValue="?" error="Enter the seat on the ticket, such as 12A" />
        <TextField label="Check-in" disabled placeholder="Set by the Leg" />
      </div>
      <TextArea
        label="Notes"
        defaultValue="Garden closes before the temple. Go in the morning."
        hint="Markdown. Saved offline as part of the Trip."
      />
    </Section>
  );
}

function ChoiceSection() {
  const [filters, setFilters] = useState<Record<string, boolean>>({ must: true });
  const toggle = (key: string) => setFilters((f) => ({ ...f, [key]: !f[key] }));
  const [mode, setMode] = useState<"walk" | "transit" | "taxi">("transit");
  const [done, setDone] = useState(true);
  const [view, setView] = useState<"route" | "ideas" | "todos" | "notes">("route");
  const [status, setStatus] = useState<BookingStatus>("planned");
  return (
    <Section id="choices" title="Choices">
      <Specimen name="Pick one of a few">
        <Segmented
          label="Way of travel"
          options={[
            { value: "walk", label: "Walk", icon: <Icon name="directions_walk" size={18} /> },
            { value: "transit", label: "Transit", icon: <Icon name="subway" size={18} /> },
            { value: "taxi", label: "Taxi", icon: <Icon name="local_taxi" size={18} /> },
          ]}
          value={mode}
          onChange={setMode}
        />
        <Segmented
          label="Booking Status"
          options={statuses
            .filter((s) => s !== "noBooking")
            .map((s) => ({ value: s, label: statusText[s], icon: <MarkShape status={s} /> }))}
          value={status}
          onChange={setStatus}
        />
      </Specimen>
      <Specimen name="Tabs">
        <Tabs
          label="Show"
          options={[
            { value: "route", label: "Route" },
            { value: "ideas", label: "Ideas" },
            { value: "todos", label: "To-dos", count: 5 },
            { value: "notes", label: "Notes" },
          ]}
          value={view}
          onChange={setView}
        />
      </Specimen>
      <Specimen name="Filters, with counts">
        <FilterChip label="All" count={42} pressed={!!filters.all} onClick={() => toggle("all")} />
        <FilterChip label="Must" count={8} pressed={!!filters.must} onClick={() => toggle("must")} />
        <FilterChip label="Food" count={12} pressed={!!filters.food} onClick={() => toggle("food")} />
      </Specimen>
      <Specimen name="Mark a Visit done">
        <DoneBox name="Umeda Sky Building" done={done} onToggle={() => setDone((d) => !d)} />
        <DoneBox name="Shinsekai kushikatsu" done={!done} onToggle={() => setDone((d) => !d)} />
        <DoneBox name="Osaka Castle, on a past day" done={done} past onToggle={() => setDone((d) => !d)} />
      </Specimen>
      <Specimen name="Tick, choose, on or off">
        <label className={styles.row}>
          <input type="checkbox" defaultChecked /> Move everything with it
        </label>
        <label className={styles.row}>
          <input type="checkbox" /> Also allow deleting
        </label>
        <label className={styles.row}>
          <input type="radio" name="kit" defaultChecked /> Shift later Stops
        </label>
        <label className={styles.row}>
          <input type="radio" name="kit" /> Shorten Kyoto
        </label>
        <label className={styles.row}>
          <input type="checkbox" role="switch" aria-checked="true" defaultChecked /> Keep offline
        </label>
        <label className={styles.row}>
          <input type="checkbox" role="switch" aria-checked="false" /> Keep offline
        </label>
      </Specimen>
    </Section>
  );
}

function OverlaySections() {
  const toast = useToast();
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  return (
    <Section
      id="overlays"
      title="Menus, dialogs, messages"
      note="Whatever opens on top gets a thin outline and no shadow. A dialog dims the page; a menu doesn’t."
    >
      <Specimen name="Open one">
        <Menu
          label="Actions for Kappabashi"
          align="start"
          items={[
            { id: "skip", label: "Skip", icon: "skip_next", onSelect: () => {} },
            {
              id: "move",
              label: "Move to another day",
              icon: "event_repeat",
              onSelect: () => toast.show({ message: "Move to another day" }),
            },
            { id: "fix", label: "Fix the time", icon: "lock", onSelect: () => {} },
            { id: "edit", label: "Edit", icon: "edit", separated: true, onSelect: () => {} },
            {
              id: "remove",
              label: "Take off this day",
              icon: "delete",
              onSelect: () => toast.undoable("Kappabashi is off Tue 21 Apr", () => {}),
            },
          ]}
        />
        <Button onClick={() => setDialog(true)}>Open a dialog</Button>
        <Button onClick={() => setSheet(true)}>Open details sheet</Button>
        <Button
          onClick={() =>
            toast.undoable("Kappabashi moved to Thu 23 Apr", () => toast.show({ message: "Move undone" }))
          }
        >
          Show a toast
        </Button>
      </Specimen>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Revoke the Share link?"
        actions={
          <>
            <Button onClick={() => setDialog(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => setDialog(false)}>
              Revoke
            </Button>
          </>
        }
      >
        <p className={`${styles.plain} ${styles.muted}`}>
          It stops working at once. A new Share link gets a new address.
        </p>
      </Dialog>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Sensō-ji">
        <div className={styles.detail}>
          <Kicker>Idea · Temple</Kicker>
          <p lang="ja" className={`${styles.plain} ${styles.muted}`}>
            浅草寺
          </p>
          <p className={styles.plain}>Go before 9 to see the Kaminarimon gate without crowds.</p>
        </div>
      </Sheet>
    </Section>
  );
}

function StateSections() {
  return (
    <>
      <Section id="sync" title="Sync, top right" note="Always in the same place. The normal case is silent.">
        <ul className={styles.list} data-under-line="">
          {(
            [
              [{ kind: "synced", at: "08:12" }, "All saved. The time is in the tooltip."],
              [{ kind: "syncing", count: 2 }, "Saving; after a while it says how many wait"],
              [{ kind: "offline", waiting: 0, at: "08:12" }, "The whole Trip still opens"],
              [{ kind: "offline", waiting: 2 }, "They go out by themselves"],
              [{ kind: "signedOut", count: 2, onSignIn: () => {} }, "A button"],
              [{ kind: "failed", count: 1, onReview: () => {} }, "A button: opens the list"],
            ] as const
          ).map(([state, note]) => (
            <li key={note} className={styles.syncRow}>
              <span>
                <SyncMark state={state} />
              </span>
              <span className={styles.muted}>{note}</span>
            </li>
          ))}
        </ul>
      </Section>
      <RowsSection />
      <ReorderSection />
      <Section id="feedback" title="Banners" note="One at a time, a Conflict first">
        <div className={styles.stack}>
          <Banner tone="problem" action={<Button variant="text">Review</Button>}>
            <b>1 Conflict.</b> A booked Stay no longer matches the route.
          </Banner>
          <Banner action={<Button variant="text">Reload</Button>}>A new version of Travelog is ready.</Banner>
        </div>
      </Section>
      <Section id="loading" title="Loading" note="Shown after 0.3 s. No shimmer.">
        <div className={styles.list} data-under-line="">
          <Loading />
        </div>
      </Section>
      <Section id="empty" title="Nothing here yet" note="What it’s for and the next step. No drawings.">
        <div className={styles.grid3}>
          <EmptyState title="Plan your first Trip" actions={<Button variant="primary">New Trip</Button>}>
            Start with the route: where you go and for how long.
          </EmptyState>
          <EmptyState title="Your Inbox is empty">
            Share a link to Travelog from your phone and it waits here.
          </EmptyState>
          <EmptyState title="Couldn’t load the Trip" actions={<Button>Try again</Button>}>
            The server didn’t answer.
          </EmptyState>
        </div>
      </Section>
    </>
  );
}

function RowsSection() {
  const [done, setDone] = useState(true);
  const [selected, setSelected] = useState("senso");
  return (
    <Section id="rows" title="Rows" note="A hairline between them. Selected is on panel.">
      <div className={styles.columns}>
        <div className={styles.list} data-under-line="">
          <h3 className={styles.caption}>A day</h3>
          <VisitRow time="09:00" category="stay" name="Leave Namba Lantern Inn" meta="Namba, Chuo-ku" />
          <HopRow mode="metro" how="By transit" text="26 min" onChange={() => {}} estimate />
          <VisitRow
            time="09:26"
            category="viewpoint"
            name="Umeda Sky Building"
            local={{ text: "梅田スカイビル", lang: "ja" }}
            meta="1 h"
            state={done ? "done" : "default"}
            onToggleDone={() => setDone((d) => !d)}
          />
          <HopRow mode="walk" how="Walk" text="6 min · 380 m" />
          <VisitRow
            time="10:57"
            category="food"
            name="Shinsekai kushikatsu"
            local={{ text: "新世界", lang: "ja" }}
            meta="1 h"
            state="nextUp"
            selected={selected === "senso"}
            onSelect={() => setSelected("senso")}
          />
          <HopRow mode="taxi" how="By taxi" text="9 min · ¥1,400" estimate />
          <VisitRow
            time="19:00"
            category="food"
            name="Teamwork okonomiyaki dinner"
            meta="1 h 30"
            anchor
            selected={selected === "lunch"}
            onSelect={() => setSelected("lunch")}
          />
          <VisitRow time="13:40" category="shopping" name="Kappabashi" state="skipped" />
          <VisitRow
            time="16:50"
            category="museum"
            name="National Museum"
            warning="Arrives 10 min before it closes"
          />
          <VisitRow time="11:35" category="shopping" name="Kappabashi" meta="45 min" waiting />
        </div>
        <div className={styles.list} data-under-line="">
          <h3 className={styles.caption}>Ideas, Stays and Legs</h3>
          <ListRow
            media={<CategoryIcon category="temple" />}
            title={<PlaceName name="Shitenno-ji" local={{ text: "四天王寺", lang: "ja" }} />}
            meta={<Separated parts={[<PriorityText key="p" priority="must" />, "1 h"]} />}
            trailing={
              <Button variant="text" icon="add">
                Tue 21
              </Button>
            }
          />
          <ListRow
            media={<CategoryIcon category="stay" />}
            title="Namba Lantern Inn"
            meta="19 Apr 15:00 → 26 Apr 11:00"
            trailing={<StatusMark status="booked" tip="Booked · DEMO-OSA-3307" />}
          />
          <ListRow
            media={<CategoryIcon category="stay" />}
            title="Gion Machiya Stay"
            meta={<span className={styles.problem}>Booked from 25 Apr, one night too early</span>}
            trailing={<StatusMark status="conflict" tip="Booked from 25 Apr, one night too early" />}
          />
          <ListRow
            media={<Icon name="train" />}
            title="11:45 → 12:14"
            meta="29 min"
            trailing={<StatusMark status="planned" tip="Planned, not booked yet" />}
          />
        </div>
        <div className={styles.list} data-under-line="">
          <h3 className={styles.caption}>Documents</h3>
          <ListRow
            media={<Icon name="description" />}
            title="Booking confirmation Lantern Inn"
            meta="PDF · 2 pages · 3 Dec"
            onSelect={() => setSelected("confirmation")}
            selected={selected === "confirmation"}
            trailing={
              <>
                <Icon name="download_done" size={18} label="Kept on this phone" />
                <IconButton icon="more_horiz" label="Actions for Booking confirmation Lantern Inn" />
              </>
            }
          />
          <ListRow
            media={<Icon name="progress_activity" />}
            title="Way in from the station"
            meta="Paperless is reading it…"
          />
          <ListRow
            media={<Icon name="image" />}
            title="Rail pass"
            meta={<span className={styles.problem}>Paperless couldn&apos;t read this file.</span>}
            trailing={<IconButton icon="close" label="Take Rail pass off the list" />}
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
    <Section
      id="reorder"
      title="Dragging"
      note="By the handle, by long-press on touch, or with the keyboard: Space lifts, arrows move, Space drops, Esc cancels."
    >
      <div className={styles.list} data-under-line="" data-testid="reorder-list">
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

function MapSections() {
  const [selected, setSelected] = useState<string | null>("kappabashi");
  const [hovered, setHovered] = useState<string | null>(null);
  const [leg, setLeg] = useState<string | null>("leg-3");
  return (
    <Section
      id="map"
      title="Map"
      note="Grey, so the trip is the darkest thing on it. Shape and fill say what a marker is."
      wide
    >
      <div className={styles.markerStates}>
        {markerStates.map((m) => (
          <div key={m.id} className={styles.markerCell}>
            <span className={styles.markerSwatch}>
              <MarkerView
                marker={{ ...m, label: m.id.endsWith("selected") ? "" : m.label }}
                selected={m.id.endsWith("selected")}
                label={undefined}
                style={{ left: "50%", top: "50%" }}
              />
            </span>
            {m.label}
          </div>
        ))}
      </div>
      <div className={styles.layers}>
        <MapLayers state="failed" />
        <p>
          The first of the map's buttons: natural colours and public transport, for who wants them. Here
          without the lines. The choice holds for every map on this device.
        </p>
      </div>
      <div className={styles.mapPair}>
        <ul className={styles.mapList} data-under-line="" aria-label="Day 21 Visits">
          {visits.map((v, i) => (
            <li key={v.id}>
              <VisitRow
                time={v.time}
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
        <ul className={styles.mapList} data-under-line="" aria-label="Legs">
          {routeLines.map((l) => (
            <li key={l.id}>
              <ListRow
                title={l.kind === "leg" ? (l.label ?? l.id) : l.id}
                meta={l.kind === "leg" && l.flight ? "Flight" : undefined}
                selected={leg === l.id}
                onSelect={() => setLeg(l.id)}
                trailing={
                  l.kind === "leg" && (
                    <span>
                      <StatusMark status={l.status} past={l.when === "past"} />
                    </span>
                  )
                }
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
    </Section>
  );
}
