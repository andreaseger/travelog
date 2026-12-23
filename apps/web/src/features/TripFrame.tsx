import { useLocation, useNavigate } from "@tanstack/react-router";
import { useScriptFonts } from "../design/fonts.ts";
import { font } from "../design/tokens.ts";
import type { ReactNode } from "react";
import { IconButton } from "../components/Button.tsx";
import { useInbox } from "../data/board.ts";
import { useOverview, type Overview } from "../data/trip.ts";
import { DesktopShell, type Crumb } from "../layouts/DesktopShell.tsx";
import { PhoneShell, type PhoneTab } from "../layouts/PhoneShell.tsx";
import { RouteStrip } from "../layouts/RouteStrip.tsx";
import { Suggestion } from "./settings/Suggestion.tsx";
import { stopLink } from "./stop/links.ts";
import { SyncStatus } from "./SyncStatus.tsx";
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

export function destinationOf(overview: Overview, destinationId: string) {
  return overview.destinations.find((d) => d.id === destinationId);
}

export type TripFrameProps = {
  tripId: string;
  /** Desktop: the zoom level this page is on; left out for pages beside the plan (Inbox, settings). */
  view?: "route" | "stop";
  /** The Stop this page is about: marked in the route strip, and selected when going back to the Route. */
  stopId?: string;
  /** Desktop: the breadcrumb after the Trip name. */
  crumbs?: Crumb[];
  subBar?: ReactNode;
  banner?: ReactNode;
  list: ReactNode;
  listLabel?: string;
  map?: ReactNode;
  detail?: ReactNode;
  /** Phone: the active tab and what to show; falls back to `list` when omitted. */
  phone?: {
    tab: PhoneTab;
    title: ReactNode;
    pager?: ReactNode;
    fullBleed?: boolean;
    content?: ReactNode;
    onSwipe?: (d: "next" | "previous") => void;
  };
};

/**
 * The shell for every Trip page: DesktopShell (tablet and up) or PhoneShell (phone), with the
 * top bar, the way back to the Route, route strip and tab bar wired to the Trip's routes.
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
  // Offered where the route is planned, not on the settings pages or out and about.
  const planning =
    props.view && !pathname.endsWith("/settings") && (!props.phone || props.phone.tab === "route");
  const banner = (
    <>
      {planning && overview?.suggestion && <Suggestion tripId={tripId} overview={overview} />}
      {props.banner}
    </>
  );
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
        status={<SyncStatus tripId={tripId} />}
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

  const current = overview ? stopOn(overview, today) : undefined;
  const active = props.view === "route" ? selectedStop : props.stopId;
  const here = (page: string) => (pathname.endsWith(`/${page}`) ? ("page" as const) : undefined);
  const actions = (
    <>
      <IconButton
        icon="inbox"
        label="Inbox"
        badge={inboxCount}
        aria-current={here("inbox")}
        onClick={() => void navigate({ to: "/trips/$tripId/inbox", params: { tripId } })}
      />
      <IconButton
        icon="settings"
        label="Trip settings"
        aria-current={here("settings")}
        onClick={() => void navigate({ to: "/trips/$tripId/settings", params: { tripId } })}
      />
    </>
  );
  return (
    <DesktopShell
      breadcrumb={[
        { label: overview?.trip.name ?? "Trip", href: `/trips/${tripId}/route` },
        ...(props.crumbs ?? []),
      ]}
      onRoute={props.view === "route"}
      goRoute={() =>
        void navigate({ to: "/trips/$tripId/route", params: { tripId }, search: { stop: props.stopId } })
      }
      routeStrip={
        overview && (
          <RouteStrip
            stops={overview.stops.map((s) => ({
              number: s.number,
              name: destinationOf(overview, s.destinationId)?.name ?? "",
              current: s.id === current?.id,
              active: s.id === active,
            }))}
            onSelect={(n) => {
              const stop = overview.stops.find((s) => s.number === n);
              if (stop) void navigate(stopLink(tripId, overview, stop.id));
            }}
          />
        )
      }
      status={<SyncStatus tripId={tripId} />}
      actions={actions}
      subBar={props.subBar}
      banner={banner}
      list={props.list}
      listLabel={props.listLabel}
      map={props.map}
      detail={props.detail}
    />
  );
}
