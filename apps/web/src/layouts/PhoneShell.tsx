import { useRef, type PointerEvent, type ReactNode } from "react";
import { Icon } from "../components/Icon.tsx";
import styles from "./PhoneShell.module.css";

export type PhoneTab = "today" | "route" | "map" | "inbox" | "more";
const tabs: { id: PhoneTab; label: string; icon: string }[] = [
  { id: "today", label: "Today", icon: "today" },
  { id: "route", label: "Route", icon: "route" },
  { id: "map", label: "Out now", icon: "explore" },
  { id: "inbox", label: "Inbox", icon: "inbox" },
  { id: "more", label: "More", icon: "more_horiz" },
];

export type PhoneShellProps = {
  /** The label tab at the top left: "Day 21 · Tokyo". */
  title: ReactNode;
  /** The sync pill, top right. Top bars only hold status; actions sit in the lower half. */
  status?: ReactNode;
  /** The day pager, under the top bar. */
  pager?: ReactNode;
  banner?: ReactNode;
  activeTab: PhoneTab;
  onTabChange: (tab: PhoneTab) => void;
  /** A count on the Inbox tab. */
  inboxCount?: number;
  /** Swiping sideways on the content changes the day. */
  onSwipe?: (direction: "next" | "previous") => void;
  /** Content edge to edge with no scrolling, for the map tab and its sheet. */
  fullBleed?: boolean;
  /** Fill the parent instead of the viewport, e.g. inside a frame on the kit page. */
  embedded?: boolean;
  children: ReactNode;
};

/** The phone layout (< 600 px): one pane, a day pager under the top bar and a bottom tab bar. */
export function PhoneShell({
  title,
  status,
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
        <span className={styles.title}>{title}</span>
        {status}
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
      <nav aria-label="Main" className={styles.tabBar} data-phone-tabbar="">
        {tabs.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              className={styles.tab}
              aria-current={active ? "page" : undefined}
              onClick={() => onTabChange(tab.id)}
            >
              <Icon name={tab.icon} filled={active} size={24} />
              <span>{tab.label}</span>
              {tab.id === "inbox" && !!inboxCount && (
                <span className={styles.badge} aria-label={`${inboxCount} new`}>
                  {inboxCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
