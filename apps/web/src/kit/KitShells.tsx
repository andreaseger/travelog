import { useState } from "react";
import {
  Button,
  HopRow,
  IconButton,
  LabelTab,
  PlaceName,
  Pictogram,
  PriorityChip,
  Sheet,
  StatusChip,
  StopCode,
  SyncPill,
  VisitRow,
} from "../components/index.ts";
import { DayPager } from "../layouts/DayPager.tsx";
import { DesktopShell, type ZoomLevel } from "../layouts/DesktopShell.tsx";
import { PhoneShell, type PhoneTab } from "../layouts/PhoneShell.tsx";
import { RouteStrip } from "../layouts/RouteStrip.tsx";
import { MapView } from "../map/MapView.tsx";
import { currentStop, dayLines, dayMarkers, stops, trip, visits, type KitVisit } from "./fixtures.ts";
import styles from "./kit.module.css";

const hops = ["8 min walk", "18 min by metro", "10 min walk"];

function DayPlan({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  return (
    <div className={styles.pane}>
      <LabelTab>Day plan</LabelTab>
      <h2 className={styles.paneTitle}>Tuesday 21 April</h2>
      <p className={styles.muted}>4 Visits · 2 h 10 walking · 35 min by metro · ends 18:40</p>
      <VisitRow time="09:00" stop={currentStop} category="stay" name="Ryokan, Asakusa" meta="Start of day" />
      <HopRow mode="walk" text="12 min walk" />
      {visits.map((v, i) => (
        <div key={v.id}>
          <VisitRow
            time={v.time}
            stop={currentStop}
            category={v.category}
            name={v.name}
            local={v.local}
            meta={v.meta}
            anchor={v.anchor}
            state={v.id === "senso" ? "nextUp" : "default"}
            selected={selected === v.id}
            onSelect={() => onSelect(v.id)}
          />
          {hops[i] && <HopRow mode={i === 1 ? "metro" : "walk"} text={hops[i]!} />}
        </div>
      ))}
    </div>
  );
}

function VisitDetail({ visit, onClose }: { visit: KitVisit; onClose: () => void }) {
  return (
    <div className={styles.pane}>
      <div className={styles.detailHead}>
        <LabelTab>Visit</LabelTab>
        <IconButton icon="close" label="Close details" onClick={onClose} />
      </div>
      <div className={styles.detailTitle}>
        <Pictogram category={visit.category} stop={currentStop} size={56} />
        <div>
          <h2 className={styles.paneTitle}>
            <PlaceName name={visit.name} local={visit.local} />
          </h2>
          <p className={styles.muted}>{visit.meta}</p>
        </div>
      </div>
      <div className={styles.row}>
        <PriorityChip priority="must" />
        <StatusChip status="planned" />
      </div>
      <p>Go before 9 to see the Kaminarimon gate without crowds. Nakamise snacks on the way out.</p>
      <Button variant="primary" icon="open_in_new" fullWidth>
        Open in Google Maps
      </Button>
      <Button icon="event_busy" fullWidth>
        Remove from Day 21
      </Button>
    </div>
  );
}

function DayStrip() {
  return (
    <div className={styles.dayStrip}>
      <StopCode stop={currentStop} label="Tokyo" />
      <b>Tokyo · Days 19–25</b>
      {["19 Sun", "20 Mon", "21 Tue", "22 Wed", "23 Thu", "24 Fri", "25 Sat"].map((d) => (
        <button key={d} type="button" className={styles.dayChip} aria-pressed={d === "21 Tue"}>
          {d}
        </button>
      ))}
    </div>
  );
}

function DesktopDemo({ width, height, name }: { width: number; height: number; name: string }) {
  const [view, setView] = useState<ZoomLevel>("days");
  const [selected, setSelected] = useState<string | null>("senso");
  const visit = visits.find((v) => v.id === selected);
  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>
        {name} · {width} × {height}
      </figcaption>
      <div className={styles.frameScroll}>
        <div className={styles.frame} style={{ width, height }}>
          <DesktopShell
            embedded
            breadcrumb={[{ label: trip.name, href: "#" }, { label: "Tokyo", href: "#" }, { label: "Day 21" }]}
            view={view}
            onViewChange={setView}
            routeStrip={
              <RouteStrip stops={stops.map((s) => ({ ...s, current: s.number === currentStop }))} />
            }
            status={<SyncPill state={{ kind: "synced", at: "08:12" }} />}
            actions={
              <>
                <IconButton icon="search" label="Search" />
                <IconButton icon="ios_share" label="Share" />
              </>
            }
            subBar={<DayStrip />}
            list={<DayPlan selected={selected} onSelect={setSelected} />}
            listLabel="Day plan"
            map={
              <MapView
                renderer="schematic"
                label="Map of Day 21"
                markers={dayMarkers()}
                lines={dayLines()}
                selectedId={selected}
                onMarkerClick={setSelected}
              />
            }
            detail={visit && <VisitDetail visit={visit} onClose={() => setSelected(null)} />}
            detailLabel="Visit details"
          />
        </div>
      </div>
    </figure>
  );
}

function Today() {
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [next, ...later] = visits;
  return (
    <div className={styles.today}>
      <div>
        <h2 className={styles.paneTitle}>Tuesday 21 April</h2>
        <p className={styles.muted}>Tonight: ryokan in Asakusa</p>
      </div>
      <article className={styles.nextUp} aria-label="Next up">
        <div className={styles.nextHead}>
          <LabelTab variant="now">Next up</LabelTab>
          <span className={styles.monoLarge}>{next!.time}</span>
        </div>
        <h3 className={styles.nextName}>
          <PlaceName name={next!.name} />
        </h3>
        <p className={styles.muted} lang="ja">
          浅草寺 <span lang="en">· Temple · 1 h 15</span>
        </p>
        <HopRow mode="walk" text="12 min walk from the ryokan" plain />
        <div className={styles.nextActions}>
          <Button variant="primary" size="large" icon="near_me">
            Navigate
          </Button>
          <Button size="large" icon="fullscreen">
            Show driver
          </Button>
        </div>
      </article>
      <LabelTab>Later today</LabelTab>
      <div>
        {later.map((v) => (
          <VisitRow
            key={v.id}
            time={v.time}
            stop={currentStop}
            category={v.category}
            name={v.name}
            meta={v.meta}
            anchor={v.anchor}
            state={done[v.id] ? "done" : "default"}
            onToggleDone={() => setDone((d) => ({ ...d, [v.id]: !d[v.id] }))}
          />
        ))}
      </div>
    </div>
  );
}

function PhoneDemo({ initialTab, name }: { initialTab: PhoneTab; name: string }) {
  const [tab, setTab] = useState<PhoneTab>(initialTab);
  const [day, setDay] = useState(trip.today);
  const index = trip.days.indexOf(day);
  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>{name} · 390 × 780</figcaption>
      <div className={styles.frameScroll}>
        <div className={`${styles.frame} ${styles.phoneFrame}`} style={{ width: 390, height: 780 }}>
          <PhoneShell
            embedded
            title={`Day ${index + 1} · Tokyo`}
            status={<SyncPill state={{ kind: "offline", waiting: 0, at: "08:12" }} />}
            pager={
              tab === "map" ? undefined : (
                <DayPager
                  days={trip.days}
                  today={trip.today}
                  selected={day}
                  onSelect={setDay}
                  onAllDays={() => {}}
                />
              )
            }
            activeTab={tab}
            onTabChange={setTab}
            inboxCount={3}
            fullBleed={tab === "map"}
            onSwipe={(direction) => {
              const next = trip.days[index + (direction === "next" ? 1 : -1)];
              if (next) setDay(next);
            }}
          >
            {tab === "map" ? (
              <>
                <MapView
                  renderer="schematic"
                  label="Map of Day 21"
                  markers={dayMarkers()}
                  lines={dayLines()}
                />
                <Sheet modal={false} placement="bottom" title="Day 21 · 4 Visits" detent="half">
                  {visits.map((v, i) => (
                    <VisitRow
                      key={v.id}
                      time={v.time}
                      stop={currentStop}
                      category={v.category}
                      name={`${i + 1}. ${v.name}`}
                    />
                  ))}
                </Sheet>
              </>
            ) : (
              <Today />
            )}
          </PhoneShell>
        </div>
      </div>
    </figure>
  );
}

/** Both shells in frames of fixed size, so one screenshot shows desktop, tablet and phone. */
export function KitShells() {
  return (
    <div className={styles.shells}>
      <DesktopDemo name="Desktop" width={1280} height={720} />
      <DesktopDemo name="Tablet: details slide over the map" width={880} height={660} />
      <div className={styles.phones}>
        <PhoneDemo name="Phone · Today" initialTab="today" />
        <PhoneDemo name="Phone · Map with its sheet" initialTab="map" />
      </div>
    </div>
  );
}
