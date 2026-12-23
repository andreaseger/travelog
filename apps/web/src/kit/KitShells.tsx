import { useState } from "react";
import {
  Button,
  HopRow,
  IconButton,
  Kicker,
  Menu,
  PriorityText,
  Separated,
  Sheet,
  SyncMark,
  VisitRow,
} from "../components/index.ts";
import { DayPager } from "../layouts/DayPager.tsx";
import { DesktopShell } from "../layouts/DesktopShell.tsx";
import { PhoneShell, type PhoneTab } from "../layouts/PhoneShell.tsx";
import { NightBar } from "../layouts/NightBar.tsx";
import { MapView } from "../map/MapView.tsx";
import {
  barStops,
  currentStop,
  here,
  dayLines,
  dayMarkers,
  trip,
  visits,
  type KitVisit,
} from "./fixtures.ts";
import styles from "./kit.module.css";

const hops = ["8 min", "18 min", "10 min"];

function DayPlan({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  return (
    <div className={styles.pane}>
      <h1>Tuesday 21 April</h1>
      <p className={`${styles.plain} ${styles.muted}`}>Tokyo · Day 21 · 4 Visits · ends 18:40</p>
      <div className={styles.gap} />
      <VisitRow time="09:00" category="stay" name="Leave Ryokan, Asakusa" meta="Asakusa" />
      <HopRow mode="walk" how="Walk" text="12 min" />
      {visits.map((v, i) => (
        <div key={v.id}>
          <VisitRow
            time={v.time}
            category={v.category}
            name={v.name}
            local={v.local}
            meta={v.meta}
            anchor={v.anchor}
            state={v.id === "senso" ? "nextUp" : "default"}
            selected={selected === v.id}
            onSelect={() => onSelect(v.id)}
          />
          {hops[i] && (
            <HopRow mode={i === 1 ? "metro" : "walk"} how={i === 1 ? "By transit" : "Walk"} text={hops[i]!} />
          )}
        </div>
      ))}
    </div>
  );
}

function VisitDetail({ visit, onClose }: { visit: KitVisit; onClose: () => void }) {
  return (
    <div className={styles.pane}>
      <div className={styles.paneHead}>
        <Kicker>
          <Separated parts={["Visit", <PriorityText key="p" priority="must" />]} />
        </Kicker>
        <IconButton icon="close" label="Close details" onClick={onClose} />
      </div>
      <h1>{visit.name}</h1>
      {visit.local && (
        <p lang={visit.local.lang} className={`${styles.plain} ${styles.muted}`}>
          {visit.local.text}
        </p>
      )}
      <p>{visit.meta}</p>
      <p>Go before 9 to see the Kaminarimon gate without crowds. Nakamise snacks on the way out.</p>
      <div className={styles.row}>
        <Button variant="text" icon="open_in_new">
          Google Maps
        </Button>
      </div>
    </div>
  );
}

function DesktopDemo({ width, height, name }: { width: number; height: number; name: string }) {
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
            title={trip.name}
            tabs={[
              { label: "Route", link: here, current: true },
              { label: "Tokyo", link: here, current: false },
            ]}
            bar={<NightBar stops={barStops} currentId={String(currentStop)} />}
            status={<SyncMark state={{ kind: "synced", at: "08:12" }} />}
            menu={
              <Menu
                label="Menu"
                icon="menu"
                size={22}
                items={[
                  { id: "inbox", label: "Inbox", icon: "inbox", count: 3, onSelect: () => {} },
                  {
                    id: "settings",
                    label: "Settings",
                    icon: "settings",
                    separated: true,
                    onSelect: () => {},
                  },
                ]}
              />
            }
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
        <h2 className={styles.title}>Tuesday 21 April</h2>
        <p className={styles.small}>Tonight: Ryokan in Asakusa</p>
      </div>
      <article aria-label="Next up">
        <Kicker now>Next up</Kicker>
        <p className={styles.time} style={{ color: "var(--now)" }}>
          {next!.time}
        </p>
        <h1>{next!.name}</h1>
        <p className={styles.plain} lang="ja">
          浅草寺
        </p>
        <HopRow mode="walk" how="Walk" text="12 min from the ryokan" plain />
        <div className={styles.nextActions}>
          <Button variant="primary" size="large">
            Navigate
          </Button>
          <Button size="large">Show driver</Button>
        </div>
      </article>
      <div>
        {later.map((v) => (
          <VisitRow
            key={v.id}
            time={v.time}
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
            status={<SyncMark state={{ kind: "offline", waiting: 0, at: "08:12" }} />}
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
                    <VisitRow key={v.id} time={v.time} category={v.category} name={`${i + 1}. ${v.name}`} />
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
