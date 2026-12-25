// Fake data for the kit page: a Korea → Japan trip, seen on Day 21 in Tokyo.
import type { IdeaCategory } from "../components/Labels.tsx";
import type { LocalName } from "../components/Row.tsx";
import type { LinkProps } from "@tanstack/react-router";
import { addDays } from "@travelog/domain/rules";
import type { BarStop } from "../layouts/NightBar.tsx";
import type { LatLng, MapLine, MapMarker } from "../map/types.ts";

export const trip = {
  name: "Korea → Japan",
  today: "2026-04-21",
  days: Array.from({ length: 29 }, (_, i) => addDays("2026-04-01", i)),
};

export type KitStop = {
  number: number;
  name: string;
  local: LocalName;
  nights: number;
  days: string;
  position: LatLng;
};

export const stops: KitStop[] = [
  {
    number: 1,
    name: "Seoul",
    local: { text: "서울", lang: "ko" },
    nights: 11,
    days: "Days 1–12",
    position: { lat: 37.5665, lng: 126.978 },
  },
  {
    number: 2,
    name: "Busan",
    local: { text: "부산", lang: "ko" },
    nights: 3,
    days: "Days 12–15",
    position: { lat: 35.1796, lng: 129.0756 },
  },
  {
    number: 3,
    name: "Osaka",
    local: { text: "大阪", lang: "ja" },
    nights: 4,
    days: "Days 15–19",
    position: { lat: 34.6937, lng: 135.5023 },
  },
  {
    number: 4,
    name: "Tokyo",
    local: { text: "東京", lang: "ja" },
    nights: 6,
    days: "Days 19–25",
    position: { lat: 35.6762, lng: 139.6503 },
  },
  {
    number: 5,
    name: "Kyoto",
    local: { text: "京都", lang: "ja" },
    nights: 4,
    days: "Days 25–29",
    position: { lat: 35.0116, lng: 135.7681 },
  },
];

export const currentStop = 4;

export type KitVisit = {
  id: string;
  time: string;
  name: string;
  local?: LocalName;
  category: IdeaCategory;
  meta: string;
  anchor?: boolean;
  position: LatLng;
};

export const stay = { name: "Ryokan, Asakusa", position: { lat: 35.7128, lng: 139.792 } };

export const visits: KitVisit[] = [
  {
    id: "senso",
    time: "10:10",
    name: "Sensō-ji",
    local: { text: "浅草寺", lang: "ja" },
    category: "temple",
    meta: "Temple · 1 h 15",
    position: { lat: 35.7148, lng: 139.7967 },
  },
  {
    id: "kappabashi",
    time: "11:35",
    name: "Kappabashi",
    category: "shopping",
    meta: "Shopping · 45 min",
    position: { lat: 35.7143, lng: 139.7883 },
  },
  {
    id: "lunch",
    time: "12:30",
    name: "Lunch reservation",
    category: "food",
    meta: "Anchor · fixed time · Ueno",
    anchor: true,
    position: { lat: 35.7101, lng: 139.7745 },
  },
  {
    id: "museum",
    time: "14:00",
    name: "National Museum",
    category: "museum",
    meta: "Museum · 2 h 30 · closes 17:00",
    position: { lat: 35.7188, lng: 139.7765 },
  },
];

const ideas: MapMarker[] = [
  {
    id: "idea-cafe",
    kind: "idea",
    label: "Café Kayaba",
    icon: "local_cafe",
    position: { lat: 35.7192, lng: 139.7685 },
  },
  {
    id: "idea-photo",
    kind: "idea",
    label: "Shinobazu Pond",
    icon: "photo_camera",
    position: { lat: 35.7105, lng: 139.7695 },
  },
];

/** Markers for the Day 21 map: the Stay, the Visits in order (Sensō-ji is next up), Ideas, you. */
export function dayMarkers(order: readonly string[] = visits.map((v) => v.id)): MapMarker[] {
  const byId = new Map(visits.map((v) => [v.id, v]));
  return [
    { id: "stay", kind: "stay", label: stay.name, position: stay.position },
    ...order.map((id, index): MapMarker => {
      const v = byId.get(id)!;
      return {
        id: v.id,
        kind: v.id === "senso" ? "nextUp" : "visit",
        label: v.name,
        stop: currentStop,
        icon: categoryIcon[v.category],
        number: index + 1,
        position: v.position,
      };
    }),
    ...ideas,
    { id: "you", kind: "you", label: "You are here", position: { lat: 35.7132, lng: 139.7941 } },
  ];
}

const categoryIcon: Partial<Record<IdeaCategory, string>> = {
  temple: "temple_buddhist",
  shopping: "shopping_bag",
  food: "restaurant",
  museum: "museum",
};

const hopModes = ["walk", "walk", "transit", "walk", "transit"] as const;

/** Hops between the Stay and the Visits, in Tokyo. */
export function dayLines(order: readonly string[] = visits.map((v) => v.id)): MapLine[] {
  const byId = new Map(visits.map((v) => [v.id, v.position]));
  const points = [stay.position, ...order.map((id) => byId.get(id)!), stay.position];
  return points.slice(1).map((to, i) => ({
    id: `hop-${i}`,
    kind: "hop",
    mode: hopModes[i] ?? "walk",
    stop: currentStop,
    path: [points[i]!, to],
  }));
}

export const routeMarkers: MapMarker[] = stops.map((s) => ({
  id: `stop-${s.number}`,
  kind: "stop",
  label: s.name,
  local: s.local,
  stop: s.number,
  number: s.number,
  when: s.number < currentStop ? "past" : s.number === currentStop ? "now" : undefined,
  position: s.position,
}));

export const routeLines: MapLine[] = [
  {
    id: "leg-1",
    kind: "leg",
    status: "booked",
    when: "past",
    label: "KTX · 2 h 40",
    path: [stops[0]!.position, stops[1]!.position],
  },
  {
    id: "leg-2",
    kind: "leg",
    status: "planned",
    when: "past",
    flight: true,
    label: "Flight PUS → KIX",
    path: [stops[1]!.position, stops[2]!.position],
  },
  {
    id: "leg-3",
    kind: "leg",
    status: "booked",
    label: "Shinkansen · 2 h 30",
    path: [stops[2]!.position, stops[3]!.position],
  },
  {
    id: "leg-4",
    kind: "leg",
    status: "idea",
    label: "Shinkansen · 2 h 15",
    path: [stops[3]!.position, stops[4]!.position],
  },
];

export const markerStates: MapMarker[] = [
  { id: "m-stop", kind: "stop", label: "A Stop to come", stop: 4, number: 4, position: { lat: 0, lng: 0 } },
  {
    id: "m-stop-now",
    kind: "stop",
    label: "Where you are",
    stop: 3,
    number: 3,
    when: "now",
    position: { lat: 0, lng: 0 },
  },
  {
    id: "m-stop-past",
    kind: "stop",
    label: "A Stop behind you",
    stop: 2,
    number: 2,
    when: "past",
    position: { lat: 0, lng: 0 },
  },
  {
    id: "m-stop-selected",
    kind: "stop",
    label: "Selected",
    stop: 4,
    number: 4,
    position: { lat: 0, lng: 0 },
  },
  { id: "m-stopover", kind: "stopover", label: "Stopover", position: { lat: 0, lng: 0 } },
  { id: "m-visit", kind: "visit", label: "On a day", icon: "restaurant", position: { lat: 0, lng: 0 } },
  {
    id: "m-number",
    kind: "visit",
    label: "Later that day",
    icon: "restaurant",
    number: 3,
    position: { lat: 0, lng: 0 },
  },
  {
    id: "m-next",
    kind: "nextUp",
    label: "Next up",
    icon: "restaurant",
    number: 2,
    position: { lat: 0, lng: 0 },
  },
  { id: "m-done", kind: "done", label: "Done", number: 1, position: { lat: 0, lng: 0 } },
  { id: "m-idea", kind: "idea", label: "No day yet", icon: "local_cafe", position: { lat: 0, lng: 0 } },
  {
    id: "m-other",
    kind: "visit",
    label: "On another day",
    icon: "restaurant",
    faded: true,
    position: { lat: 0, lng: 0 },
  },
  { id: "m-selected", kind: "visit", label: "Selected", icon: "restaurant", position: { lat: 0, lng: 0 } },
  { id: "m-stay", kind: "stay", label: "Stay, booked", position: { lat: 0, lng: 0 } },
  {
    id: "m-stay-planned",
    kind: "stay",
    label: "Stay, planned",
    unbooked: true,
    position: { lat: 0, lng: 0 },
  },
  {
    id: "m-stay-past",
    kind: "stay",
    label: "Stay behind you",
    when: "past",
    position: { lat: 0, lng: 0 },
  },
  {
    id: "m-cluster",
    kind: "cluster",
    label: "12 places close together",
    number: 12,
    position: { lat: 0, lng: 0 },
  },
  { id: "m-dot", kind: "ideaDot", label: "In the background", position: { lat: 0, lng: 0 } },
  { id: "m-preview", kind: "preview", label: "Not saved yet", position: { lat: 0, lng: 0 } },
  { id: "m-you", kind: "you", label: "You", position: { lat: 0, lng: 0 } },
];

/** Links on the kit page stay on it, and aren't taken for the page shown. */
export const here = {
  to: "/kit",
  hash: "shells",
  activeOptions: { includeHash: true },
} satisfies LinkProps;

/** The same Trip in the night bar: booked up to where you are, then planned, then no Stay yet. */
export const barStops: BarStop[] = stops.map((stop, i) => {
  const from = 1 + stops.slice(0, i).reduce((sum, s) => sum + s.nights, 0);
  return {
    id: String(stop.number),
    number: stop.number,
    name: stop.name,
    local: stop.local,
    from: `${from} Apr`,
    nights: Array.from({ length: stop.nights }, (_, n) => {
      const date = addDays("2026-04-01", from - 1 + n);
      return {
        date,
        // One night in Busan without a Stay, behind you.
        bed:
          stop.number === 2 && n === 0
            ? "none"
            : stop.number < 4
              ? "booked"
              : stop.number === 4
                ? "planned"
                : "none",
        when: date < trip.today ? "past" : date === trip.today ? "tonight" : undefined,
        day: `${from + n} Apr`,
        link: here,
      } as const;
    }),
    conflicts: stop.number === 5 ? 1 : 0,
    link: here,
  };
});
