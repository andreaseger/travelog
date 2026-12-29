import { useRef, type PointerEvent, type ReactNode } from "react";
import { IconButton } from "../components/Button.tsx";
import { Icon } from "../components/Icon.tsx";
import { separated } from "../components/Separated.tsx";
import styles from "./PhoneShell.module.css";

export type PhoneTab = "days" | "route" | "ideas" | "inbox" | "more";
const tabs: { id: PhoneTab; label: string; icon: string }[] = [
  { id: "days", label: "Days", icon: "calendar_view_day" },
  { id: "route", label: "Route", icon: "route" },
  { id: "ideas", label: "Ideas", icon: "lightbulb" },
  { id: "inbox", label: "Inbox", icon: "inbox" },
  { id: "more", label: "More", icon: "more_horiz" },
];

export type PhoneShellProps = {
  /** At the top left: "Day 21 · Tokyo". */
  title: ReactNode;
  /** The way back to the page above, before the title. */
  back?: { label: string; onClick: () => void };
  /** The sync mark, top right. */
  status?: ReactNode;
  /** One icon button after it, such as the switch between list and map. */
  action?: ReactNode;
  /** The days to pick from, under the top bar. */
  pager?: ReactNode;
  banner?: ReactNode;
  /** Left out outside a Trip, which has no tabs. */
  activeTab?: PhoneTab;
  onTabChange?: (tab: PhoneTab) => void;
  /** A count on the Inbox tab. */
  inboxCount?: number;
  /** Swiping sideways on the content changes the day; not over what has `data-no-swipe`, such as the map. */
  onSwipe?: (direction: "next" | "previous") => void;
  /** Content edge to edge with no scrolling, for a map and its sheet. */
  fullBleed?: boolean;
  /** Fill the parent instead of the viewport, e.g. inside a frame on the kit page. */
  embedded?: boolean;
  children: ReactNode;
};

/** The phone layout (< 600 px): one pane, its days under the top bar and a bottom tab bar. */
export function PhoneShell({
  title,
  back,
  status,
  action,
  pager,
  banner,
  activeTab,
  onTabChange,
  inboxCount,
  onSwipe,
  fullBleed,
  embedded,
  children,
}: PhoneShellProps) {
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (event: PointerEvent) => {
    // A dialog opened from the content stands outside it, but its events come by here.
    if ((event.target as Element).closest("dialog, [data-no-swipe]")) return;
    if (event.pointerType === "touch") swipe.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || !onSwipe) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    // A clear sideways flick, not a scroll.
    if (Math.abs(dx) > 64 && Math.abs(dx) > 2 * Math.abs(dy)) onSwipe(dx < 0 ? "next" : "previous");
  };

  // Inside a frame (the kit page) the content is not the page's main landmark.
  const Content = embedded ? "div" : "main";
  return (
    <div className={`${styles.shell} ${embedded ? styles.embedded : ""}`}>
      <header className={styles.topBar}>
        {back && (
          <IconButton icon="arrow_back" label={back.label} size={24} tooltip={false} onClick={back.onClick} />
        )}
        <span className={styles.title}>{title}</span>
        <span className={styles.end}>
          {status}
          {action}
        </span>
      </header>
      {banner}
      {pager}
      <Content
        className={`${styles.content} ${fullBleed ? styles.fullBleed : ""}`}
        onPointerDown={onSwipe ? onPointerDown : undefined}
        onPointerUp={onSwipe ? onPointerUp : undefined}
        onPointerCancel={() => (swipe.current = null)}
      >
        {children}
      </Content>
      {activeTab && (
        <nav aria-label="Main" className={styles.tabBar} data-phone-tabbar="">
          {tabs.map((tab) => {
            const active = tab.id === activeTab;
            const count = tab.id === "inbox" && inboxCount ? inboxCount : null;
            return (
              <button
                key={tab.id}
                type="button"
                className={styles.tab}
                aria-current={active ? "page" : undefined}
                aria-label={count ? `${tab.label}, ${count} new` : undefined}
                onClick={() => onTabChange?.(tab.id)}
              >
                <Icon name={tab.icon} filled={active} size={24} />
                <span>{count ? separated([tab.label, String(count)]) : tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
