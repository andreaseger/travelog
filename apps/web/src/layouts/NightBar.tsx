import { Link, type LinkProps } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "../components/Icon.tsx";
import { MarkShape } from "../components/StatusMark.tsx";
import type { LocalName } from "../components/Row.tsx";
import { separated } from "../components/Separated.tsx";
import { stopTone } from "../design/tokens.ts";
import { fitDays, fitNames, type Night } from "./nights.ts";
import styles from "./NightBar.module.css";

// What the top bar shows of time: every night of the Trip (NightBar), or inside a Stop its days
// (ScopeBar). Both take the free width of the bar and scroll sideways when that isn't enough.

export type BarStop = {
  id: string;
  number: number;
  name: string;
  local?: LocalName;
  /** Its first date, "19 Apr". */
  from: string;
  nights: readonly (Night & {
    /** "Wed 22 Apr". */
    day: string;
    /** "Imperial core on foot". */
    title?: string | null;
    /** Opens that day. */
    link: LinkProps;
  })[];
  conflicts: number;
  /** Opens the Stop. */
  link: LinkProps;
};

const beds = { booked: "booked", planned: "planned", none: "no Stay booked" } as const;

/** One night as a block: filled, outlined, or light without a Stay; grey when past, blue tonight. */
export function NightBlock({ bed, when }: Pick<Night, "bed" | "when">) {
  return <span className={styles.night} data-bed={bed} data-when={when} />;
}

const widths = new Map<string, number>();
/** How wide a word of the bar gets, in px, measured in the page: a canvas knows less about the font. */
function wordWidth(text: string, className: string | undefined) {
  const key = `${className} ${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    const probe = document.createElement("span");
    probe.className = `${styles.probe} ${className}`;
    probe.textContent = text;
    document.body.append(probe);
    width = probe.getBoundingClientRect().width;
    probe.remove();
    widths.set(key, width);
  }
  return width;
}
/** Its triangle, with the room before it. */
const TRIANGLE = 17;

/** The width of the bar's place, and again when the fonts it is measured with are there. */
function useWidth() {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [, fontsReady] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    void document.fonts.ready.then(() => {
      widths.clear();
      fontsReady(true);
    });
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** Keeps `[data-in-view]` in view, moving only the bar, and lets a mouse wheel turn it sideways. */
function useSideways(ref: React.RefObject<HTMLElement | null>, key: unknown) {
  useEffect(() => {
    const bar = ref.current;
    const shown = bar?.querySelector<HTMLElement>("[data-in-view]");
    if (!bar || !shown || bar.scrollWidth <= bar.clientWidth) return;
    const box = shown.getBoundingClientRect();
    const frame = bar.getBoundingClientRect();
    if (box.left < frame.left || box.right > frame.right)
      bar.scrollLeft += box.left - frame.left - (frame.width - box.width) / 2;
  }, [ref, key]);
  useEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const onWheel = (event: WheelEvent) => {
      if (bar.scrollWidth <= bar.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      bar.scrollLeft += event.deltaY;
    };
    // What there is beyond an edge fades out there.
    const onScroll = () => {
      bar.toggleAttribute("data-before", bar.scrollLeft > 1);
      bar.toggleAttribute("data-after", bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1);
    };
    onScroll();
    bar.addEventListener("scroll", onScroll, { passive: true });
    bar.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      bar.removeEventListener("scroll", onScroll);
      bar.removeEventListener("wheel", onWheel);
    };
  }, [ref, key]);
}

/** Tab goes from Stop to Stop; the arrow keys go through every name and night. */
function onArrows(event: KeyboardEvent<HTMLElement>) {
  const links = [...event.currentTarget.querySelectorAll<HTMLElement>("a")];
  const at = links.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: links.length - 1 }[event.key];
  if (at < 0 || to === undefined || !links[to]) return;
  event.preventDefault();
  links[to].focus();
}

/** The whole Trip, one block per night: a name opens its Stop, a block opens that day. */
export function NightBar({
  stops,
  selectedId,
  currentId,
}: {
  stops: readonly BarStop[];
  /** The Stop the page has selected, underlined. */
  selectedId?: string;
  /** Where you are, or go next: named first, and kept in view when the bar scrolls. */
  currentId?: string;
}) {
  const { ref, width } = useWidth();
  const inView = selectedId ?? currentId;
  const fit = fitNames(
    stops.map((s) => {
      const bare = wordWidth(String(s.number), styles.number) + (s.conflicts ? TRIANGLE : 0);
      return {
        nights: s.nights.length,
        named: Math.ceil(bare + wordWidth(s.name, styles.word)) + 1,
        bare: Math.ceil(bare) + 1,
        first: s.id === inView,
      };
    }),
    width,
  );
  useSideways(ref, `${inView} ${width}`);
  return (
    // The arrow keys only move the focus between its own links.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <nav ref={ref} aria-label="Stops, one block per night" className={styles.bar} onKeyDown={onArrows}>
      {stops.map((stop, i) => {
        const { named, min } = fit[i]!;
        const count = `${stop.nights.length} ${stop.nights.length === 1 ? "night" : "nights"}`;
        const conflicts = stop.conflicts
          ? `${stop.conflicts} ${stop.conflicts === 1 ? "Conflict" : "Conflicts"}`
          : null;
        const tonight = stop.nights.some((n) => n.when === "tonight");
        return (
          <div
            key={stop.id}
            className={styles.stop}
            style={{ flexGrow: Math.max(1, stop.nights.length), minWidth: min }}
            data-stop={stopTone(stop.number)}
            data-past={(stop.nights.length > 0 && stop.nights.every((n) => n.when === "past")) || undefined}
            data-in-view={stop.id === inView || undefined}
          >
            <Link
              {...stop.link}
              preload={false}
              className={styles.name}
              aria-label={separated([`${stop.number} ${stop.name}`, count, conflicts])}
              aria-current={stop.id === selectedId ? "true" : undefined}
              data-tip={separated([
                stop.local ? `${stop.name} ${stop.local.text}` : stop.name,
                stop.from,
                count,
                conflicts,
              ])}
            >
              <span className={styles.number}>{stop.number}</span>
              {named && <span className={styles.word}>{stop.name}</span>}
              {conflicts && (
                <span className={styles.conflict}>
                  <MarkShape status="conflict" size={11} />
                </span>
              )}
            </Link>
            <span className={styles.nights}>
              {stop.nights.map((night) => (
                <Link
                  key={night.date}
                  {...night.link}
                  preload={false}
                  className={styles.nightLink}
                  tabIndex={-1}
                  aria-label={`${separated([night.day, stop.name, night.title])}, ${night.when === "tonight" ? "tonight, " : ""}${beds[night.bed]}`}
                  data-tip={separated([night.day, stop.name, night.title])}
                >
                  <NightBlock {...night} />
                </Link>
              ))}
            </span>
            <span className={styles.line} aria-hidden="true">
              <span className={styles.from}>{stop.from}</span>
              {tonight ? (
                <span className={styles.extra}>
                  {" · "}
                  <b className={styles.now}>tonight</b>
                </span>
              ) : (
                stop.nights.length > 9 && <span className={styles.extra}> · {count}</span>
              )}
            </span>
          </div>
        );
      })}
    </nav>
  );
}

export type BarDay = {
  date: string;
  /** "Tue" and "21". */
  weekday: string;
  dayOfMonth: string;
  when?: "past" | "today";
  /** Something is planned: the bar is filled, else light. */
  planned: boolean;
  /** One line: "Travel Day", "2 Visits", "Nara", "Free"; for today what follows "Today". */
  line: string;
  /** The accessible name: "Day 21 · Tue 21 Apr, today, 3 Visits". */
  label: string;
  tip: string;
};

export type Neighbour = { number: number; name: string; onSelect: () => void };

/** An arrow and the room after it; the most a name of a neighbour gets (`.neighbourName`). */
const NEIGHBOUR = 22;
const NEIGHBOUR_NAME = 100;
/** The least and the most the block of the Stop itself gets. */
const WHOLE = 64;
const WHOLE_NAMED = 140;
/** Below it a weekday is cut to two letters. */
const SHORT_DAY = 60;

/** The scope of a Stop: all of it or one of its days, between the Stops before and after it. */
export function ScopeBar({
  label,
  stop,
  all,
  days,
  selected,
  onScope,
  previous,
  next,
  dragging,
  hover,
}: {
  /** Names the bar for screen readers: "Scope of Osaka". */
  label: string;
  /** The Stop's number; left out for days outside every Stop. */
  stop?: number;
  /** The whole Stop, by its name; left out for days outside every Stop. */
  all?: { name: string; nights: readonly Night[]; line: string; label: string };
  days: readonly BarDay[];
  /** The date shown; undefined is All. */
  selected: string | undefined;
  onScope: (date: string | undefined) => void;
  previous?: Neighbour;
  next?: Neighbour;
  /** A Visit is being dragged: the days take it. */
  dragging?: boolean;
  /** The date it is over. */
  hover?: string | null;
}) {
  const { ref: bar, width } = useWidth();
  const ref = useRef<HTMLElement>(null);
  useSideways(ref, `${selected} ${width}`);
  const whole = all
    ? Math.min(
        WHOLE_NAMED,
        Math.max(WHOLE, Math.ceil(wordWidth(String(stop), styles.number) + wordWidth(all.name, styles.word))),
      )
    : 0;
  const { dayWidth, named } = fitDays({
    width,
    days: days.length,
    all: whole,
    neighbours: [previous, next].flatMap((n) => {
      if (!n) return [];
      const bare = NEIGHBOUR + wordWidth(String(n.number), styles.number);
      return [{ bare, named: bare + 4 + Math.min(NEIGHBOUR_NAME, wordWidth(n.name, styles.word)) }];
    }),
  });
  const short = dayWidth < SHORT_DAY;
  const fits = (text: string) => wordWidth(text, styles.tiny) <= dayWidth;
  /** What a day holds, if there is room for it; the tooltip has it too. */
  const lineOf = (day: BarDay) => {
    if (hover === day.date) return fits("Move here") ? "Move here" : null;
    if (day.when !== "today") return fits(day.line) ? day.line : null;
    const rest = day.line && ` · ${day.line}`;
    return fits("Today") ? (
      <>
        <b className={styles.now}>Today</b>
        {fits(`Today${rest}`) && rest}
      </>
    ) : null;
  };
  const neighbour = (to: Neighbour, side: "previous" | "next") => {
    const text = side === "previous" ? "Previous Stop" : "Next Stop";
    return (
      <button
        type="button"
        className={styles.neighbour}
        aria-label={`${text}: ${to.name}`}
        data-tip={`${text}: ${to.name}`}
        onClick={to.onSelect}
      >
        {side === "previous" && <Icon name="chevron_left" size={18} />}
        <span className={styles.number}>{to.number}</span>
        {named && <span className={styles.neighbourName}>{to.name}</span>}
        {side === "next" && <Icon name="chevron_right" size={18} />}
      </button>
    );
  };
  return (
    <nav ref={bar} aria-label={label} className={styles.scopeBar} data-stop={stop && stopTone(stop)}>
      {previous && neighbour(previous, "previous")}
      <Scroller innerRef={ref}>
        {all && (
          <li className={styles.all} style={{ width: whole }}>
            <button
              type="button"
              className={styles.scope}
              aria-current={selected === undefined ? "true" : undefined}
              aria-label={all.label}
              data-tip={all.label}
              data-in-view={selected === undefined || undefined}
              onClick={() => onScope(undefined)}
            >
              <span className={styles.name}>
                <span className={styles.number}>{stop}</span>
                <span className={styles.word}>{all.name}</span>
              </span>
              <span className={styles.nights}>
                {all.nights.map((night) => (
                  <NightBlock key={night.date} {...night} />
                ))}
              </span>
              <span className={styles.line}>{all.line}</span>
            </button>
          </li>
        )}
        {days.map((day) => (
          <li key={day.date} className={styles.day}>
            <button
              type="button"
              className={styles.scope}
              aria-current={day.date === selected ? "date" : undefined}
              aria-label={day.label}
              data-tip={dayTip(day)}
              data-when={day.when}
              data-drop-date={day.date}
              data-dragging={dragging || undefined}
              data-hover={hover === day.date || undefined}
              data-in-view={day.date === selected || undefined}
              onClick={() => onScope(day.date)}
            >
              <span className={styles.name}>
                <span className={styles.number}>{short ? day.weekday.slice(0, 2) : day.weekday}</span>
                <span className={styles.word}>{day.dayOfMonth}</span>
              </span>
              <span className={styles.nights}>
                <NightBlock
                  bed={day.planned || day.when === "today" ? "booked" : "none"}
                  when={day.when === "today" ? "tonight" : day.when}
                />
              </span>
              <span className={styles.line}>{lineOf(day)}</span>
            </button>
          </li>
        ))}
      </Scroller>
      {next && neighbour(next, "next")}
    </nav>
  );
}

/** "Tue 21 Apr · Osaka", and what it holds. */
const dayTip = (day: BarDay) => separated([day.tip, day.line]);

function Scroller({
  innerRef,
  children,
}: {
  innerRef: React.RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <ol ref={innerRef as React.RefObject<HTMLOListElement | null>} className={styles.scopes}>
      {children}
    </ol>
  );
}
