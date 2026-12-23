import { useLocation, useNavigate } from "@tanstack/react-router";
import { useScriptFonts } from "../design/fonts.ts";
import { font } from "../design/tokens.ts";
import type { ReactNode } from "react";
import { useInbox } from "../data/board.ts";
import { useOverview, type Overview } from "../data/trip.ts";
import { DesktopShell } from "../layouts/DesktopShell.tsx";
import { NightBar } from "../layouts/NightBar.tsx";
import { PhoneShell, type PhoneTab } from "../layouts/PhoneShell.tsx";
import { Suggestion } from "./settings/Suggestion.tsx";
import { nightBarStops } from "./nightBar.ts";
import { stopLink } from "./stop/links.ts";
import { SyncStatus } from "./SyncStatus.tsx";
import { TripMenu } from "./TripMenu.tsx";
import { tripClock } from "./tripClock.ts";
import { useIsPhone } from "../lib/useMediaQuery.ts";

/** Today's date where the traveller is (see tripClock.ts); the device's date until the Trip loads. */
export function todayIso(overview: Overview | undefined): string {
  return tripClock(overview).date;
}

/** The Stop whose dates contain `date` (the arriving one on a Travel Day), or undefined. */
export function stopOn(overview: Overview, date: string) {
  const matches = overview.stops.filter((s) => s.arriveDate <= date && date <= s.departDate);
  return matches.at(-1);
}

/** The Stop the Trip is at: the one under way, else the next one, else the last. */
export function currentStop(overview: Overview) {
  const today = todayIso(overview);
  return stopOn(overview, today) ?? overview.stops.find((s) => today < s.arriveDate) ?? overview.stops.at(-1);
}

export function destinationOf(overview: Overview, destinationId: string) {
  return overview.destinations.find((d) => d.id === destinationId);
}

export type TripFrameProps = {
  tripId: string;
  /** Desktop: which of the top bar's tabs this page is; left out for pages beside the plan (Inbox, settings). */
  view?: "route" | "stop";
  /** The Stop this page is about: the top bar's second tab, and selected when going back to the Route. */
  stopId?: string;
  /** Desktop: what stands in the top bar instead of the night bar, such as the days of a Stop. */
  bar?: ReactNode;
  banner?: ReactNode;
  list: ReactNode;
  listLabel?: string;
  map?: ReactNode;
  detail?: ReactNode;
  wideDetail?: boolean;
  /** Phone: the active tab and what to show; falls back to `list` when omitted. */
  phone?: {
    tab: PhoneTab;
    title: ReactNode;
    back?: { label: string; onClick: () => void };
    action?: ReactNode;
    pager?: ReactNode;
    fullBleed?: boolean;
    content?: ReactNode;
    onSwipe?: (d: "next" | "previous") => void;
  };
};

/**
 * The shell for every Trip page: DesktopShell (tablet and up) or PhoneShell (phone), with the
 * top bar, its night bar and menu, and the phone's tab bar wired to the Trip's routes.
 */
export function TripFrame(props: TripFrameProps) {
  const { tripId } = props;
  const overview = useOverview(tripId).data;
  const inboxCount = useInbox(tripId).data?.filter((i) => !i.convertedIdeaId).length ?? 0;
  const navigate = useNavigate();
  const pathname = useLocation({ select: (l) => l.pathname });
  const selectedStop = useLocation({
    select: (l) => {
      const stop = (l.search as { stop?: unknown }).stop;
      return typeof stop === "string" ? stop : undefined;
    },
  });
  const isPhone = useIsPhone();
  // Offered where the route is planned, not on a page about one Leg, on settings or out and about.
  const planning =
    props.view &&
    !/\/(settings|legs\/[^/]+)$/.test(pathname) &&
    (!props.phone || props.phone.tab === "route");
  // Inside a Stop only when it is about that Stop.
  const pageStop = overview?.stops.find((s) => s.id === props.stopId);
  const suggested =
    overview?.suggestion &&
    // A Conflict is worth more attention, also on a page that has no banner for it.
    !overview.todos.some((t) => t.kind === "conflict") &&
    (!pageStop || overview.suggestion.destinations.some((d) => d.id === pageStop.destinationId));
  // One at a time: what the page has to say comes first.
  const banner =
    props.banner ??
    (planning && overview && suggested ? <Suggestion tripId={tripId} overview={overview} /> : undefined);
  const today = todayIso(overview);
  // Place names in local script need their Noto face; load the ones this Trip uses.
  useScriptFonts(
    (overview?.destinations ?? []).flatMap((d) =>
      d.lang && d.lang in font.localScript ? [d.lang as keyof typeof font.localScript] : [],
    ),
  );

  const goTab = (tab: PhoneTab) => {
    const to = {
      today: "/trips/$tripId/today",
      route: "/trips/$tripId/route",
      map: "/trips/$tripId/map",
      inbox: "/trips/$tripId/inbox",
      more: "/trips/$tripId/more",
    } as const;
    void navigate({ to: to[tab], params: { tripId } });
  };

  if (isPhone) {
    const phone = props.phone ?? { tab: "route" as const, title: overview?.trip.name ?? "" };
    return (
      <PhoneShell
        title={phone.title}
        back={phone.back}
        status={<SyncStatus tripId={tripId} />}
        action={phone.action}
        pager={phone.pager}
        banner={banner}
        activeTab={phone.tab}
        onTabChange={goTab}
        inboxCount={inboxCount}
        fullBleed={phone.fullBleed}
        onSwipe={phone.onSwipe}
      >
        {phone.content ?? props.list}
      </PhoneShell>
    );
  }

  const here = overview && currentStop(overview);
  // The Stop on screen, else where the Trip is.
  const stop = pageStop ?? here;
  return (
    <DesktopShell
      title={overview?.trip.name ?? "Trip"}
      tabs={[
        {
          label: "Route",
          link: { to: "/trips/$tripId/route", params: { tripId }, search: { stop: props.stopId } },
          current: props.view === "route",
        },
        ...(overview && stop
          ? [
              {
                label: destinationOf(overview, stop.destinationId)?.name ?? "",
                link: stopLink(tripId, overview, stop.id),
                current: !!props.stopId && props.view === "stop",
              },
            ]
          : []),
      ]}
      bar={
        props.bar ??
        (overview && (
          <NightBar
            stops={nightBarStops(tripId, overview, today)}
            selectedId={props.view === "route" ? selectedStop : undefined}
            currentId={here?.id}
          />
        ))
      }
      status={<SyncStatus tripId={tripId} />}
      menu={<TripMenu tripId={tripId} inboxCount={inboxCount} />}
      banner={banner}
      list={props.list}
      listLabel={props.listLabel}
      map={props.map}
      detail={props.detail}
      wideDetail={props.wideDetail}
    />
  );
}
